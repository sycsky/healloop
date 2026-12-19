import { audit, auditForIncident, eventsForIncident, getQuestion, getRepo, getSetting, listRepos, pushedDirectly, runsForIncident, setSetting } from './db.js'
import { createAction } from './actions.js'
import type { Verdict } from './review.js'
import { label as reproLabel, type Repro } from './repro.js'
import { attackLabel, type Attack } from './attack.js'
import { matchRepo } from './triage.js'
import { bus } from './bus.js'
import { commitUrl, compareUrl, forgeOf, prNoun } from './forge.js'
import { CHANNELS, configuredChannels, type Card } from './channels.js'
import { scanSecrets } from './util.js'
import { SELFTEST_REPO_ID } from './types.js'
import type { AppConfig, Incident, IncidentStatus, Repo, RepoRule } from './types.js'

// 群机器人通知（飞书、钉钉、企业微信、Slack、Discord）：事件进入需要人处理的状态时推一张卡片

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

const TITLES: Partial<Record<IncidentStatus, { title: string; color: Card['color'] }>> = {
  waiting: { title: 'AI 需要你选择', color: 'purple' },
  escalated: { title: '待人工处理', color: 'orange' },
  failed: { title: '修复失败', color: 'red' },
  pr_opened: { title: 'PR 等待审查', color: 'green' },
  pushed: { title: '修复已推送', color: 'green' },
  notified: { title: '线上报错（仅通知）', color: 'blue' }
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
export function rootCause(payload: string): string {
  const found: string[] = []
  const walk = (v: unknown): void => {
    if (typeof v === 'string') found.push(...v.split('\n').map(l => l.trim()).filter(l => l.startsWith('Caused by:')))
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  try { walk(JSON.parse(payload)) } catch { /* 非 JSON 忽略 */ }
  return found.pop()?.slice('Caused by:'.length).trim() ?? ''
}

export function changedFiles(diff: string): string[] {
  const files = diff.split(/^diff --git /m).slice(1).map(part => {
    const lines = part.split('\n')
    const name = lines[0].replace(/^a\/.* b\//, '').trim()
    const added = lines.filter(l => l.startsWith('+') && !l.startsWith('+++')).length
    const removed = lines.filter(l => l.startsWith('-') && !l.startsWith('---')).length
    return `- ${name}（+${added} -${removed}）`
  })
  return files.length > 8 ? [...files.slice(0, 8), `- 另有 ${files.length - 8} 个文件`] : files
}

function buildCard(inc: Incident, meta: { title: string; color: Card['color'] }): Card {
  const repo = inc.repo_id ? getRepo(inc.repo_id) : null
  const done = inc.status === 'pushed' || inc.status === 'pr_opened'
  const direct = inc.status === 'pushed' && pushedDirectly(inc.id)
  const verdict = done && runsForIncident(inc.id)[0]?.review ? JSON.parse(runsForIncident(inc.id)[0].review) as Verdict : null
  const repro = done && runsForIncident(inc.id)[0]?.repro ? JSON.parse(runsForIncident(inc.id)[0].repro) as Repro : null
  const attack = done && runsForIncident(inc.id)[0]?.attack ? JSON.parse(runsForIncident(inc.id)[0].attack) as Attack : null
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
      ...(repro ? [`复现: ${reproLabel(repro)}。${safe(repro.reason, 400)}`] : []),
      ...(attack ? [`对抗测试: ${attackLabel(attack)}。${safe(attack.reason, 400)}`] : []),
      ...(verdict ? [`审查: ${verdict.pass ? '通过' : '未通过'}。${safe(verdict.summary, 600)}`] : []),
      ...(rejected ? verdict!.issues.slice(0, 5).map(i => `- ${safe(i, 300)}`) : []),
      ...(q ? ['', `问题: ${safe(q.question, 600)}`, ...q.options.map((o, i) => `${i + 1}. ${safe(o, 300)}`), '', '都不合适的话，打开事件输入你的答复。'] : [])
    ],
    buttons
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 发到所有已配置的渠道，每个渠道失败后隔 5 秒重试一次；返回失败的渠道和原因
async function broadcast(card: Card): Promise<string[]> {
  const results = await Promise.all(configuredChannels().map(async ch => {
    try {
      await ch.send(card).catch(async () => { await sleep(5000); await ch.send(card) })
      return ''
    } catch (e) {
      return `${ch.label}: ${e instanceof Error ? e.message : String(e)}`
    }
  }))
  return results.filter(Boolean)
}

async function onIncident(inc: Incident): Promise<void> {
  const meta = TITLES[inc.status]
  const channels = configuredChannels()
  if (!meta || inc.repo_id === SELFTEST_REPO_ID || !channels.length) return
  // 同一状态只发一次（新日志合并进来也会广播事件）；重试修复后再次失败算新的一次
  const key = `${inc.status}:${runsForIncident(inc.id).length}:${inc.status === 'waiting' ? getQuestion(inc.id)?.round : 0}`
  if (auditForIncident(inc.id).some(a => a.kind === 'notify' && JSON.parse(a.detail).key === key)) return
  audit(inc.id, 'notify', { key, note: `发送通知（${channels.map(c => c.label).join('、')}）：${meta.title}` })
  for (const failure of await broadcast(buildCard(inc, meta))) {
    console.warn(`[healloop] 通知失败 ${failure}`)
    audit(inc.id, 'notify_failed', { note: failure })
  }
}

// 从人工修改中学到新规范：提醒去仓库页确认
export async function notifyRulesLearned(repo: Repo, inc: Incident, prUrl: string, rules: RepoRule[]): Promise<void> {
  if (!configuredChannels().length) return
  const base = linkBase()
  const card: Card = {
    title: `从你的修改中学到 ${rules.length} 条修复规范，待确认`, color: 'blue',
    lines: [
      `仓库: ${repo.name}`,
      `来源: ${safe(inc.title, 300)}`,
      '',
      ...rules.map(r => `- ${safe(r.text, 300)}`),
      '',
      '确认后，以后修复这个仓库时 AI 会遵守这些规范；不对的可以改掉或删掉。'
    ],
    buttons: [
      { text: forgeOf(repo)?.kind === 'gitlab' ? `查看${prNoun('gitlab')}` : '查看 PR', url: prUrl },
      { text: base.local ? '去确认（仅本机可访问）' : '去确认', url: `${base.url}/#/repos` }
    ]
  }
  for (const failure of await broadcast(card)) {
    console.warn(`[healloop] 通知失败 ${failure}`)
    audit(inc.id, 'notify_failed', { note: failure })
  }
}

// Claude Code 登录失效：在重新登录之前所有修复都会失败，提醒去仪表盘重新登录
const AUTH_NOTICE_COOLDOWN_MS = 30 * 60_000
let lastAuthNotice = 0

async function onClaudeAuthLost(e: { message: string; envCredential: string }): Promise<void> {
  if (!configuredChannels().length) return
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
  for (const failure of await broadcast(card)) console.warn(`[healloop] 通知失败 ${failure}`)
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

// 只测一个渠道：按已保存的设置发送
export async function testNotify(channel: string): Promise<{ ok: boolean; error?: string }> {
  const ch = CHANNELS.find(c => c.id === channel)
  if (!ch) return { ok: false, error: '未知的通知渠道' }
  try {
    const base = linkBase()
    await ch.send({
      title: '测试消息', color: 'blue', lines: [`${ch.label}通知已接通。事件需要人工处理时会发到这里。`],
      buttons: [{ text: base.local ? '打开 healloop（仅本机可访问）' : '打开 healloop', url: base.url }]
    })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
