import {
  audit, auditForIncident, clicksForTicket, eventsForIncident, getQuestion, getRepo, getSetting, listRepos, pushedDirectly, runsForIncident, setSetting,
  ticketForIncident
} from './db.js'
import { createAction } from './actions.js'
import type { Verdict } from './review.js'
import { label as reproLabel, type Repro } from './repro.js'
import { attackLabel, type Attack } from './attack.js'
import { matchRepo } from './triage.js'
import { canRepush } from './orchestrator.js'
import { bus } from './bus.js'
import { commitUrl, compareUrl, forgeOf, prNoun } from './forge.js'
import { CHANNELS, configuredChannels, type Card } from './channels.js'
import { localUrl } from './config.js'
import { scanSecrets } from './util.js'
import { DIRECT_PUSH_NOTE, SELFTEST_REPO_ID } from './types.js'
import { L } from './i18n.js'
import { warn } from './term.js'
import type { AppConfig, Incident, IncidentStatus, Repo, RepoRule, TicketState } from './types.js'

// 群机器人通知（飞书、钉钉、企业微信、Slack、Discord）：事件进入需要人处理的状态时推一张卡片

let localBase = ''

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
  return url ? { url, local: false } : { url: localBase, local: true }
}

const TITLES: Partial<Record<IncidentStatus, { title: { zh: string; en: string }; color: Card['color'] }>> = {
  pending: { title: { zh: 'GitHub Issue 待审批', en: 'GitHub issue awaiting approval' }, color: 'orange' },
  waiting: { title: { zh: 'AI 需要你选择', en: 'The AI needs you to choose' }, color: 'purple' },
  escalated: { title: { zh: '待人工处理', en: 'Needs a human' }, color: 'orange' },
  failed: { title: { zh: '修复失败', en: 'Fix failed' }, color: 'red' },
  pr_opened: { title: { zh: 'PR 等待审查', en: 'PR awaiting review' }, color: 'green' },
  pushed: { title: { zh: '修复已推送', en: 'Fix pushed' }, color: 'green' },
  notified: { title: { zh: '线上报错（仅通知）', en: 'Production error (notify only)' }, color: 'blue' }
}

const TASK_TITLES: Partial<Record<IncidentStatus, { zh: string; en: string }>> = {
  failed: { zh: '需求没有做成', en: 'Requirement failed' },
  pushed: { zh: '需求的改动已推送', en: 'Requirement pushed' }
}

// 工单要人来点按钮、确认，或者回调没送达。改动可能已经合并、事件已经了结，所以不看事件状态
const TICKET_TITLES: Partial<Record<TicketState, { title: { zh: string; en: string }; color: Card['color'] }>> = {
  confirm: { title: { zh: '工单等你确认回复', en: 'Confirm the reply to a ticket' }, color: 'orange' },
  choose: { title: { zh: '工单等你选择怎么回复', en: 'Choose how to answer a ticket' }, color: 'orange' },
  undelivered: { title: { zh: '工单回调没有送达', en: 'Ticket callback not delivered' }, color: 'red' }
}
const TICKET_PENDING = { zh: '工单要改代码，等你批准', en: 'A ticket needs a code change: awaiting approval' }

// 日志和错误输出会发到外部服务，疑似带密钥的内容整段不发
const safe = (text: string, max: number) => scanSecrets(text).length
  ? L({ zh: '（内容含疑似密钥，已省略，请在 healloop 中查看）', en: '(Left out because it may contain a secret. View it in healloop.)' })
  : text.slice(0, max)

// 链接只能在本机打开时，按钮文字里提醒一下
const localOnly = (text: string, local: boolean) =>
  local ? L({ zh: `${text}（仅本机可访问）`, en: `${text} (this machine only)` }) : text

function reasonOf(inc: Incident): string {
  const row = auditForIncident(inc.id)
    .filter(a => a.kind === `triage_${inc.status}` || a.kind === `status_${inc.status}`).pop()
  if (!row) return ''
  const d = JSON.parse(row.detail) as { reason?: string; note?: string }
  // 直推主分支的说明在库里固定存中文标记，显示时翻译
  if (d.note === DIRECT_PUSH_NOTE) return L({ zh: DIRECT_PUSH_NOTE, en: 'Pushed directly to the default branch' })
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
    return L({ zh: `- ${name}（+${added} -${removed}）`, en: `- ${name} (+${added} -${removed})` })
  })
  const more = files.length - 8
  return more > 0 ? [...files.slice(0, 8), L({ zh: `- 另有 ${more} 个文件`, en: `- ${more} more file${more === 1 ? '' : 's'}` })] : files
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
  const { note: summary, commit: committed } = change ? JSON.parse(change.detail) as { note: string; commit: string } : { note: '', commit: '' }
  // 推送前变基过的，提交号以最后一次为准
  const rebased = done ? auditForIncident(inc.id).filter(a => a.kind === 'rebased').pop() : undefined
  const commit = rebased ? (JSON.parse(rebased.detail) as { commit: string }).commit : committed
  const files = done ? changedFiles(runsForIncident(inc.id)[0]?.diff ?? '') : []
  const buttons: Card['buttons'] = []
  const act = (token: string, query = '') => `${base.url}/api/act/${token}${query}`
  const ticket = ticketForIncident(inc.id)
  const todo = ticket ? TICKET_TITLES[ticket.state] : undefined
  const click = ticket?.state === 'undelivered' ? clicksForTicket(ticket.id)[0] : undefined
  const picked = ticket?.state === 'confirm' ? auditForIncident(inc.id).filter(a => a.kind === 'ticket_hold').pop() : undefined
  const q = inc.status === 'waiting' ? getQuestion(inc.id) : null
  if (q) {
    const token = createAction(inc.id, 'answer', q.round)
    q.options.forEach((o, i) => buttons.push({ text: L({ zh: `选 ${i + 1}：${safe(o, 60)}`, en: `Choose ${i + 1}: ${safe(o, 60)}` }), url: act(token, `?c=${i}`) }))
  } else if (inc.status === 'pending') {
    buttons.push({ text: ticket ? L({ zh: '批准修复', en: 'Approve the fix' }) : L({ zh: '批准处理', en: 'Approve' }), url: act(createAction(inc.id, 'approve')) })
  } else if (ticket?.state === 'confirm' || ticket?.state === 'undelivered') {
    // 要改说明、要看回调错误，都到事件页里处理
  } else if ((inc.status === 'escalated' || inc.status === 'failed') && (repo || matchRepo(inc.service, listRepos()))) {
    const text = inc.status === 'failed'
      ? canRepush(inc) ? L({ zh: '重新推送', en: 'Push again' }) : L({ zh: '重新修复', en: 'Fix again' })
      : L({ zh: '确认修复', en: 'Approve fix' })
    buttons.push({ text, url: act(createAction(inc.id, 'fix')) })
  }
  const forge = repo ? forgeOf(repo) : null
  const web = forge?.kind ? forge : null
  if (inc.issue_url) buttons.push({ text: L({ zh: '查看 Issue', en: 'View issue' }), url: inc.issue_url })
  if (ticket?.url) buttons.push({ text: L({ zh: '查看工单', en: 'View ticket' }), url: ticket.url })
  if (inc.pr_url) buttons.push({ text: viewPr(forge?.kind === 'gitlab'), url: inc.pr_url })
  if (direct && web && commit) buttons.push({ text: L({ zh: '查看提交', en: 'View commit' }), url: commitUrl(web, commit) })
  if (inc.status === 'pushed' && !direct && web && repo) {
    buttons.push({ text: L({ zh: '查看改动', en: 'View changes' }), url: compareUrl(web, repo.default_branch, inc.branch) })
  }
  buttons.push({ text: localOnly(L({ zh: '打开事件', en: 'Open incident' }), base.local), url: `${base.url}/#/incidents/${inc.id}` })
  // 标签后面接一段说明：中文用句号连（和以前一样，说明为空也带句号），英文说明为空时不留多余的标点
  const joined = (head: string, text: string) => L({ zh: `${head}。${text}`, en: text ? `${head}. ${text}` : head })
  const T = L({
    zh: { service: '服务', repo: '仓库', error: '错误', cause: '底层异常', count: '累计', times: (n: number) => `${n} 次`, branch: '分支', reason: '说明',
      files: '改动文件:', held: '注意', repro: '复现', attack: '对抗测试', review: '审查', pass: '通过', fail: '未通过', question: '问题',
      ticket: '工单', hypothesis: '根因', picked: 'AI 选了', text: '回复', why: '要你来看的原因', button: '按钮', failed: '没送达的原因',
      otherAnswer: '都不合适的话，打开事件输入你的答复。' },
    en: { service: 'Service', repo: 'repository', error: 'Error', cause: 'Root exception', count: 'Occurrences', times: (n: number) => `${n}`, branch: 'Branch', reason: 'Reason',
      files: 'Changed files:', held: 'Note', repro: 'Reproduction', attack: 'Adversarial tests', review: 'AI review', pass: 'Passed', fail: 'Failed', question: 'Question',
      ticket: 'Ticket', hypothesis: 'Root cause', picked: 'The AI chose', text: 'Reply', why: 'Why it needs you', button: 'Button', failed: 'Why it wasn’t delivered',
      otherAnswer: 'If none of these fit, open the incident and write your own answer.' }
  })
  const repoNote = repo ? L({ zh: `（仓库 ${repo.name}）`, en: ` (repository ${repo.name})` }) : ''
  const task = inc.kind === 'task'
  // 需求没有报错和次数，换成需求标题；标题里的「修复」换成「需求」
  const taskTitle = task ? TASK_TITLES[inc.status] : undefined
  const hypothesis = ticket && inc.status === 'pending' ? inc.decision?.hypothesis ?? '' : ''
  return {
    title: todo ? meta.title : rejected ? L({ zh: 'AI 审查未通过，需要你处理', en: 'AI review failed and needs you' })
      : direct ? L({ zh: `修复已直接推到 ${repo?.default_branch}`, en: `Fix pushed directly to ${repo?.default_branch}` })
        : taskTitle ? L(taskTitle) : meta.title,
    color: rejected && !todo ? 'red' : meta.color,
    lines: [
      `${T.service}: ${inc.service}${repoNote}`,
      ...(ticket ? [`${T.ticket}: ${safe(`${ticket.external_id} ${inc.title}`, 600)}`] : inc.issue_url ? [`Issue: ${safe(inc.title, 600)}`] : task ? [`${L({ zh: '需求', en: 'Requirement' })}: ${safe(inc.title, 600)}`] : [
        `${T.error}: ${safe(event?.message ?? inc.title, 600)}`,
        ...(cause ? [`${T.cause}: ${safe(cause, 400)}`] : []),
        `${T.count}: ${T.times(inc.event_count)}`
      ]),
      ...(inc.status === 'pushed' && !direct ? [`${T.branch}: ${inc.branch}`] : []),
      ...(hypothesis ? [`${T.hypothesis}: ${safe(hypothesis, 600)}`] : []),
      ...(reason && !direct ? [`${T.reason}: ${safe(reason, 600)}`] : []),
      ...(picked ? [`${T.picked}: ${(JSON.parse(picked.detail) as { name: string }).name}`, ...(ticket?.pick?.text ? [`${T.text}: ${safe(ticket.pick.text, 600)}`] : [])] : []),
      ...(todo && ticket?.pick?.why ? [`${T.why}: ${safe(ticket.pick.why, 300)}`] : []),
      ...(click ? [`${T.button}: ${click.name}`, `${T.failed}: ${safe(click.error, 400)}`] : []),
      ...(summary ? ['', safe(summary, 800)] : []),
      ...(files.length ? [T.files, ...files] : []),
      ...(held ? [`${T.held}: ${JSON.parse(held.detail).note}`] : []),
      ...(repro ? [`${T.repro}: ${joined(reproLabel(repro), safe(repro.reason, 400))}`] : []),
      ...(attack ? [`${T.attack}: ${joined(attackLabel(attack), safe(attack.reason, 400))}`] : []),
      ...(verdict ? [`${T.review}: ${joined(verdict.pass ? T.pass : T.fail, safe(verdict.summary, 600))}`] : []),
      ...(rejected ? verdict!.issues.slice(0, 5).map(i => `- ${safe(i, 300)}`) : []),
      ...(q ? ['', `${T.question}: ${safe(q.question, 600)}`, ...q.options.map((o, i) => `${i + 1}. ${safe(o, 300)}`), '', T.otherAnswer] : [])
    ],
    buttons
  }
}

// GitLab 叫合并请求，其他平台叫 PR
const viewPr = (gitlab: boolean) => gitlab
  ? L({ zh: `查看${prNoun('gitlab')}`, en: `View ${prNoun('gitlab')}` })
  : L({ zh: '查看 PR', en: 'View PR' })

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
  const ticket = ticketForIncident(inc.id)
  const todo = ticket ? TICKET_TITLES[ticket.state] : undefined
  const entry = todo ?? TITLES[inc.status]
  const channels = configuredChannels()
  if (!entry || inc.repo_id === SELFTEST_REPO_ID || !channels.length) return
  const meta = { title: L(ticket && !todo && inc.status === 'pending' ? TICKET_PENDING : entry.title), color: entry.color }
  // 同一状态只发一次（新日志合并进来也会广播事件）；重试修复后再次失败算新的一次
  // 等审批的 Issue 重新打开、再打标签时会再次等审批，按触发次数区分
  // 工单每一轮各算一次；回调重发之后又没送达，也要再提醒
  const missed = todo ? auditForIncident(inc.id).filter(a => a.kind === 'ticket_undelivered').length : 0
  const key = `${todo ? `ticket_${ticket!.state}` : inc.status}:${runsForIncident(inc.id).length}:${inc.status === 'waiting' ? getQuestion(inc.id)?.round : inc.status === 'pending' ? inc.event_count : 0}`
    + (ticket ? `:${ticket.round}:${missed}` : '')
  if (auditForIncident(inc.id).some(a => a.kind === 'notify' && JSON.parse(a.detail).key === key)) return
  // 前端时间线只显示冒号前面这段
  const note = L({
    zh: `发送通知（${channels.map(c => c.label).join('、')}）：${meta.title}`,
    en: `Notified (${channels.map(c => c.label).join(', ')}): ${meta.title}`
  })
  audit(inc.id, 'notify', { key, note })
  for (const failure of await broadcast(buildCard(inc, meta))) {
    warn(`通知失败 ${failure}`, `Notification failed: ${failure}`)
    audit(inc.id, 'notify_failed', { note: failure })
  }
}

// 从人工修改中学到新规范：提醒去仓库页确认
export async function notifyRulesLearned(repo: Repo, inc: Incident, prUrl: string, rules: RepoRule[]): Promise<void> {
  if (!configuredChannels().length) return
  const base = linkBase()
  const n = rules.length
  const card: Card = {
    title: L({ zh: `从你的修改中学到 ${n} 条修复规范，待确认`, en: `Learned ${n} convention${n === 1 ? '' : 's'} from your changes, waiting for review` }),
    color: 'blue',
    lines: [
      L({ zh: `仓库: ${repo.name}`, en: `Repository: ${repo.name}` }),
      L({ zh: `来源: ${safe(inc.title, 300)}`, en: `From: ${safe(inc.title, 300)}` }),
      '',
      ...rules.map(r => `- ${safe(r.text, 300)}`),
      '',
      L({
        zh: '确认后，以后修复这个仓库时 AI 会遵守这些规范；不对的可以改掉或删掉。',
        en: 'Once you confirm them, the AI follows these conventions when it fixes this repository. Edit or delete any that are wrong.'
      })
    ],
    buttons: [
      { text: viewPr(forgeOf(repo)?.kind === 'gitlab'), url: prUrl },
      { text: localOnly(L({ zh: '去确认', en: 'Review' }), base.local), url: `${base.url}/#/repos` }
    ]
  }
  for (const failure of await broadcast(card)) {
    warn(`通知失败 ${failure}`, `Notification failed: ${failure}`)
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
  const reason = L({ zh: `原因: ${safe(e.message, 400)}`, en: `Reason: ${safe(e.message, 400)}` })
  const card: Card = e.envCredential ? {
    title: L({ zh: 'Claude Code 凭据失效', en: 'Claude Code credentials stopped working' }), color: 'red',
    lines: [
      reason,
      L({
        zh: `凭据来自环境变量 ${e.envCredential}，请检查设置页的 API Key 或服务器上的环境变量。修好之前自动修复都会失败。`,
        en: `The credentials come from the ${e.envCredential} environment variable. Check the API key in Settings or the environment variable on the server. Automatic fixes fail until this is fixed.`
      })
    ],
    buttons: [{ text: localOnly(L({ zh: '打开设置', en: 'Open settings' }), base.local), url: `${base.url}/#/settings` }]
  } : {
    title: L({ zh: 'Claude Code 登录已失效', en: 'Claude Code is signed out' }), color: 'red',
    lines: [
      reason,
      L({
        zh: '重新登录之前自动修复都会失败。打开仪表盘，在「系统状态」的「Claude 账号」一行重新登录即可，不需要登录服务器。',
        en: 'Automatic fixes fail until you sign in again. Open the Overview page and sign in again from the Claude account row of the System card. You don’t need to log in to the server.'
      })
    ],
    buttons: [{ text: localOnly(L({ zh: '打开仪表盘', en: 'Open overview' }), base.local), url: `${base.url}/#/` }]
  }
  for (const failure of await broadcast(card)) warn(`通知失败 ${failure}`, `Notification failed: ${failure}`)
}

export function initNotify(cfg: AppConfig): void {
  localBase = localUrl(cfg)
  bus.on('incident', (inc: Incident) => {
    void onIncident(inc).catch(e => warn(`通知处理出错: ${e instanceof Error ? e.message : e}`, `Notification error: ${e instanceof Error ? e.message : e}`))
  })
  bus.on('claude-auth-lost', (e: { message: string; envCredential: string }) => {
    void onClaudeAuthLost(e).catch(err => warn(`通知处理出错: ${err instanceof Error ? err.message : err}`, `Notification error: ${err instanceof Error ? err.message : err}`))
  })
}

// 只测一个渠道：按已保存的设置发送
export async function testNotify(channel: string): Promise<{ ok: boolean; error?: string }> {
  const ch = CHANNELS.find(c => c.id === channel)
  if (!ch) return { ok: false, error: '未知的通知渠道' }
  try {
    const base = linkBase()
    await ch.send({
      title: L({ zh: '测试消息', en: 'Test message' }), color: 'blue',
      lines: [L({
        zh: `${ch.label}通知已接通。事件需要人工处理时会发到这里。`,
        en: `${ch.label} notifications are connected. Incidents that need a human are posted here.`
      })],
      buttons: [{ text: localOnly(L({ zh: '打开 healloop', en: 'Open healloop' }), base.local), url: base.url }]
    })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
