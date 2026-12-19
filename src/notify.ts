import { createHmac } from 'node:crypto'
import { audit, auditForIncident, eventsForIncident, getQuestion, getRepo, getSetting, listRepos, pushedDirectly, runsForIncident, setSetting } from './db.js'
import { createAction } from './actions.js'
import type { Verdict } from './review.js'
import { matchRepo } from './triage.js'
import { bus } from './bus.js'
import { commitUrl, compareUrl, forgeOf, prNoun } from './forge.js'
import { redact, scanSecrets, tail } from './util.js'
import { SELFTEST_REPO_ID } from './types.js'
import type { AppConfig, Incident, IncidentStatus } from './types.js'

// 飞书群自定义机器人通知：事件进入需要人处理的状态时推一张卡片

let localUrl = ''

// 记住管理员实际访问用的地址（域名、反向代理等），通知里的链接用它。只能在已登录的请求上调用
export function rememberOrigin(origin: string | undefined): void {
  if (!origin || !URL.canParse(origin)) return
  const { hostname, protocol, origin: clean } = new URL(origin)
  if (!/^https?:$/.test(protocol) || /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(hostname)) return
  setSetting('seen_url', clean)
}

// 手动填写的优先，其次是记住的访问地址，都没有才退回本机地址
function linkBase(): { url: string; local: boolean } {
  const url = (getSetting('public_url').trim() || getSetting('seen_url')).replace(/\/+$/, '')
  return url ? { url, local: false } : { url: localUrl, local: true }
}

const TITLES: Partial<Record<IncidentStatus, { title: string; color: string }>> = {
  waiting: { title: 'AI 需要你选择', color: 'purple' },
  escalated: { title: '待人工处理', color: 'orange' },
  failed: { title: '修复失败', color: 'red' },
  pr_opened: { title: 'PR 等待审查', color: 'green' },
  pushed: { title: '修复已推送', color: 'green' },
  notified: { title: '线上报错（仅通知）', color: 'blue' }
}

interface Card {
  title: string
  color: string
  lines: string[]
  buttons: { text: string; url: string }[]
}

async function post(card: Card): Promise<void> {
  const webhook = getSetting('feishu_webhook').trim()
  if (!/^https?:\/\//.test(webhook)) throw new Error('飞书 Webhook 地址未配置或格式不对')
  const secret = getSetting('feishu_secret').trim()
  const body: Record<string, unknown> = {
    msg_type: 'interactive',
    card: {
      schema: '2.0',
      // 机器人若设置了「自定义关键词」安全校验，标题里固定带 healloop 便于匹配
      header: { template: card.color, title: { tag: 'plain_text', content: `[healloop] ${card.title}` } },
      body: {
        elements: [
          // 日志内容不可信，只用纯文本，避免被当成 @所有人或链接解析
          { tag: 'div', text: { tag: 'plain_text', content: card.lines.join('\n') } },
          ...card.buttons.map(b => ({
            tag: 'button', type: 'default',
            text: { tag: 'plain_text', content: b.text },
            behaviors: [{ type: 'open_url', default_url: b.url }]
          }))
        ]
      }
    }
  }
  if (secret) {
    const timestamp = String(Math.floor(Date.now() / 1000))
    body.timestamp = timestamp
    // 飞书的签名方式：以 "时间戳\n密钥" 作为 HMAC 密钥，对空内容求摘要
    body.sign = createHmac('sha256', `${timestamp}\n${secret}`).digest('base64')
  }
  let res: Response
  try {
    res = await fetch(webhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    })
  } catch (e: any) {
    throw new Error(redact(`无法连接飞书: ${e?.cause?.message ?? e?.message ?? e}`, [webhook]))
  }
  const text = await res.text()
  let json: { code?: number; msg?: string } = {}
  try { json = JSON.parse(text) } catch { /* 非 JSON 响应按失败处理 */ }
  if (!res.ok || json.code !== 0) {
    const hint = json.code === 19021 ? '（签名密钥不对，或本机时间偏差过大）'
      : json.code === 19024 ? '（关键词校验未通过，请把关键词设为 healloop）'
        : json.code === 19022 ? '（本机 IP 不在机器人白名单内）' : ''
    throw new Error(`飞书返回错误: ${json.msg ?? `HTTP ${res.status} ${tail(text, 200)}`}${hint}`)
  }
}

// 日志和错误输出会发到外部服务，疑似带密钥的内容整段不发
const safe = (text: string, max: number) =>
  scanSecrets(text).length ? '（内容含疑似密钥，已省略，请在 healloop 中查看）' : text.slice(0, max)

function reasonOf(inc: Incident): string {
  const row = auditForIncident(inc.id)
    .filter(a => a.kind === `triage_${inc.status}` || a.kind === `status_${inc.status}`).pop()
  if (!row) return ''
  const d = JSON.parse(row.detail) as { reason?: string; note?: string }
  return d.reason ?? d.note ?? ''
}

// 日志里最后一条 Caused by 通常才是真正的原因（Java 等），日志字段名不固定，逐个字符串找
function rootCause(payload: string): string {
  const found: string[] = []
  const walk = (v: unknown): void => {
    if (typeof v === 'string') found.push(...v.split('\n').map(l => l.trim()).filter(l => l.startsWith('Caused by:')))
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  try { walk(JSON.parse(payload)) } catch { /* 非 JSON 忽略 */ }
  return found.pop()?.slice('Caused by:'.length).trim() ?? ''
}

function changedFiles(diff: string): string[] {
  const files = diff.split(/^diff --git /m).slice(1).map(part => {
    const lines = part.split('\n')
    const name = lines[0].replace(/^a\/.* b\//, '').trim()
    const added = lines.filter(l => l.startsWith('+') && !l.startsWith('+++')).length
    const removed = lines.filter(l => l.startsWith('-') && !l.startsWith('---')).length
    return `- ${name}（+${added} -${removed}）`
  })
  return files.length > 8 ? [...files.slice(0, 8), `- 另有 ${files.length - 8} 个文件`] : files
}

function buildCard(inc: Incident, meta: { title: string; color: string }): Card {
  const repo = inc.repo_id ? getRepo(inc.repo_id) : null
  const done = inc.status === 'pushed' || inc.status === 'pr_opened'
  const direct = inc.status === 'pushed' && pushedDirectly(inc.id)
  const verdict = done && runsForIncident(inc.id)[0]?.review ? JSON.parse(runsForIncident(inc.id)[0].review) as Verdict : null
  const rejected = !!verdict && !verdict.pass
  const held = done ? auditForIncident(inc.id).filter(a => a.kind === 'direct_downgraded').pop() : undefined
  const reason = inc.status === 'pr_opened' || inc.status === 'waiting' ? '' : reasonOf(inc)
  const base = linkBase()
  const event = eventsForIncident(inc.id, 1)[0]
  const cause = event ? rootCause(event.payload) : ''
  const change = done ? auditForIncident(inc.id).filter(a => a.kind === 'change_summary').pop() : undefined
  const { note: summary, commit } = change ? JSON.parse(change.detail) as { note: string; commit: string } : { note: '', commit: '' }
  const files = done ? changedFiles(runsForIncident(inc.id)[0]?.diff ?? '') : []
  const buttons: Card['buttons'] = []
  const act = (token: string, query = '') => `${base.url}/api/act/${token}${query}`
  const q = inc.status === 'waiting' ? getQuestion(inc.id) : null
  if (q) {
    const token = createAction(inc.id, 'answer', q.round)
    q.options.forEach((o, i) => buttons.push({ text: `选 ${i + 1}：${safe(o, 60)}`, url: act(token, `?c=${i}`) }))
  } else if ((inc.status === 'escalated' || inc.status === 'failed') && (repo || matchRepo(inc.service, listRepos()))) {
    buttons.push({ text: inc.status === 'failed' ? '重新修复' : '确认修复', url: act(createAction(inc.id, 'fix')) })
  }
  const forge = repo ? forgeOf(repo) : null
  const web = forge?.kind ? forge : null
  if (inc.pr_url) buttons.push({ text: forge?.kind === 'gitlab' ? `查看${prNoun('gitlab')}` : '查看 PR', url: inc.pr_url })
  if (direct && web && commit) buttons.push({ text: '查看提交', url: commitUrl(web, commit) })
  if (inc.status === 'pushed' && !direct && web && repo) {
    buttons.push({ text: '查看改动', url: compareUrl(web, repo.default_branch, inc.branch) })
  }
  buttons.push({ text: base.local ? '打开事件（仅本机可访问）' : '打开事件', url: `${base.url}/#/incidents/${inc.id}` })
  return {
    title: rejected ? 'AI 审查未通过，需要你处理' : direct ? `修复已直接推到 ${repo?.default_branch}` : meta.title,
    color: rejected ? 'red' : meta.color,
    lines: [
      `服务: ${inc.service}${repo ? `（仓库 ${repo.name}）` : ''}`,
      `错误: ${safe(event?.message ?? inc.title, 600)}`,
      ...(cause ? [`底层异常: ${safe(cause, 400)}`] : []),
      `累计: ${inc.event_count} 次`,
      ...(inc.status === 'pushed' && !direct ? [`分支: ${inc.branch}`] : []),
      ...(reason && !direct ? [`说明: ${safe(reason, 600)}`] : []),
      ...(summary ? ['', safe(summary, 800)] : []),
      ...(files.length ? ['改动文件:', ...files] : []),
      ...(held ? [`注意: ${JSON.parse(held.detail).note}`] : []),
      ...(verdict ? [`审查: ${verdict.pass ? '通过' : '未通过'}。${safe(verdict.summary, 600)}`] : []),
      ...(rejected ? verdict!.issues.slice(0, 5).map(i => `- ${safe(i, 300)}`) : []),
      ...(q ? ['', `问题: ${safe(q.question, 600)}`, ...q.options.map((o, i) => `${i + 1}. ${safe(o, 300)}`), '', '都不合适的话，打开事件输入你的答复。'] : [])
    ],
    buttons
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function onIncident(inc: Incident): Promise<void> {
  const meta = TITLES[inc.status]
  if (!meta || inc.repo_id === SELFTEST_REPO_ID || !getSetting('feishu_webhook').trim()) return
  // 同一状态只发一次（新日志合并进来也会广播事件）；重试修复后再次失败算新的一次
  const key = `${inc.status}:${runsForIncident(inc.id).length}:${inc.status === 'waiting' ? getQuestion(inc.id)?.round : 0}`
  if (auditForIncident(inc.id).some(a => a.kind === 'notify' && JSON.parse(a.detail).key === key)) return
  audit(inc.id, 'notify', { key, note: `发送飞书通知：${meta.title}` })
  const card = buildCard(inc, meta)
  try {
    await post(card).catch(async () => { await sleep(5000); await post(card) })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.warn(`[healloop] 飞书通知失败: ${message}`)
    audit(inc.id, 'notify_failed', { note: message })
  }
}

// Claude Code 登录失效：在重新登录之前所有修复都会失败，提醒去仪表盘重新登录
const AUTH_NOTICE_COOLDOWN_MS = 30 * 60_000
let lastAuthNotice = 0

async function onClaudeAuthLost(e: { message: string; envCredential: string }): Promise<void> {
  if (!getSetting('feishu_webhook').trim()) return
  // 登录状态反复横跳时不刷屏
  if (Date.now() - lastAuthNotice < AUTH_NOTICE_COOLDOWN_MS) return
  lastAuthNotice = Date.now()
  const base = linkBase()
  const card: Card = e.envCredential ? {
    title: 'Claude Code 凭据失效', color: 'red',
    lines: [
      `原因: ${safe(e.message, 400)}`,
      `凭据来自环境变量 ${e.envCredential}，请检查设置页的 API Key 或服务器上的环境变量。修好之前自动修复都会失败。`
    ],
    buttons: [{ text: base.local ? '打开设置（仅本机可访问）' : '打开设置', url: `${base.url}/#/settings` }]
  } : {
    title: 'Claude Code 登录已失效', color: 'red',
    lines: [
      `原因: ${safe(e.message, 400)}`,
      '重新登录之前自动修复都会失败。打开仪表盘，在「系统状态」的「Claude 账号」一行重新登录即可，不需要登录服务器。'
    ],
    buttons: [{ text: base.local ? '打开仪表盘（仅本机可访问）' : '打开仪表盘', url: `${base.url}/#/` }]
  }
  try {
    await post(card).catch(async () => { await sleep(5000); await post(card) })
  } catch (err) {
    console.warn(`[healloop] 飞书通知失败: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export function initNotify(cfg: AppConfig): void {
  const host = ['0.0.0.0', '::', ''].includes(cfg.host) ? '127.0.0.1' : cfg.host
  localUrl = `http://${host}:${cfg.port}`
  bus.on('incident', (inc: Incident) => {
    void onIncident(inc).catch(e => console.warn(`[healloop] 通知处理出错: ${e instanceof Error ? e.message : e}`))
  })
  bus.on('claude-auth-lost', (e: { message: string; envCredential: string }) => {
    void onClaudeAuthLost(e).catch(err => console.warn(`[healloop] 通知处理出错: ${err instanceof Error ? err.message : err}`))
  })
}

export async function testNotify(): Promise<{ ok: boolean; error?: string }> {
  try {
    const base = linkBase()
    await post({
      title: '测试消息', color: 'blue', lines: ['飞书通知已接通。事件需要人工处理时会发到这里。'],
      buttons: [{ text: base.local ? '打开 healloop（仅本机可访问）' : '打开 healloop', url: base.url }]
    })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
