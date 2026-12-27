import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  audit, auditForIncident, cancelClicks, clicksForTicket, costToday, eventsForIncident, findTicket, getIncident, getRepo, getSetting,
  getSource, getTicket, insertClick, insertEvent, insertIncident, isOpen, originalOf, pushedDirectly, saveTicket, setTicketState, ticketForIncident,
  ticketsByState, updateClick, updateIncident
} from './db.js'
import { clearRunLog, emitIncident } from './bus.js'
import { dataDir } from './config.js'
import { currentEngine, runFix } from './engine.js'
import { sendDueClicks, startCallbacks } from './callback.js'
import { storedTicket, ticketOptions, ticketText, type LogItem, type StoredTicket } from './sources.js'
import type { IngestResult } from './issues.js'
import { now, redact, scanSecrets, uid } from './util.js'
import { L } from './i18n.js'
import { warn } from './term.js'
import { ACTIVE_STATUSES } from './types.js'
import type { Decision, Incident, IncidentStatus, Source, Ticket, TicketButton, TicketClick } from './types.js'

// 工单日志源：业务系统把工单（或别的要处理的事项）发来，处理到头时由 AI 从配置好的按钮里选一个，
// 连同一段说明回调给业务系统，由对方去改工单状态。
// 到头只有三种情况：分诊认为不用改代码或信息不足；修复时核实后发现不用改；改动已经合并。
// 开了 PR 不算到头，修复失败、额度用完等系统原因只是停下来等人，AI 不点按钮。
// AI 只管选，能不能点由这里核实；拿不准的先记下来等人确认

const CONFIDENT = 0.6
const REPLY_MAX = 2000
const ASK_TIMEOUT_SEC = 300

function emit(id: string): void {
  const inc = getIncident(id)
  if (inc) emitIncident(inc)
}

// ---------- 收工单 ----------

// 正在处理或等 PR 合并的：内容有更新只记下来，不打断
const RUNNING: IncidentStatus[] = ['received', 'triaging', 'queued', ...ACTIVE_STATUSES, 'waiting', 'pr_opened']
const running = (inc: Incident, t: Ticket) =>
  RUNNING.includes(inc.status) || t.state === 'picking' || (inc.status === 'pushed' && !pushedDirectly(inc.id))

// 一张工单对应一个事件，不和相似的合并：合并了就会有人永远等不到回复。
// 分诊的 AI 认出和之前的事件重复时，不再修一遍，但还是等那边有结果之后单独回复（见 resumeLinked）
export function ingestTicket(source: Source, item: LogItem): IngestResult {
  const it = item.ticket!
  const at = now()
  const addEvent = (inc: Pick<Incident, 'id' | 'fingerprint' | 'service'>) => insertEvent({
    id: uid('evt'), source_id: source.id, incident_id: inc.id, fingerprint: inc.fingerprint, service: inc.service,
    level: item.level, message: item.message, payload: JSON.stringify(item.payload), received_at: at
  })
  const found = findTicket(source.id, it.id)
  const inc = found ? getIncident(found.incident_id) : null
  if (found && inc) {
    const last = eventsForIncident(inc.id, 1)[0]
    const old = last ? storedTicket(last.payload) : null
    if (old && old.title === it.title && old.content === it.content) {
      // 对方没收到响应时会重发，也可能定时把没关的工单全推一遍，内容没变就不重新处理。
      // 收到过结果、隔了一阵又发来的，是工单重新打开了
      const told = clicksForTicket(found.id).find(c => c.status === 'delivered' && c.created_at >= found.round_at)
      const windowMs = (Number(getSetting('dedup_window_sec')) || 300) * 1000
      if (running(inc, found) || !told?.delivered_at || Date.now() - Date.parse(told.delivered_at) < windowMs) {
        return { ignored: `工单 ${it.id} 已经收过，内容没有变化` }
      }
    }
    addEvent(inc)
    const title = item.message.slice(0, 120)
    if (running(inc, found)) {
      saveTicket({ ...found, url: it.url, actions: it.actions, updated_at: at })
      updateIncident(inc.id, { title, event_count: inc.event_count + 1, updated_at: at })
      audit(inc.id, 'ticket_updated', { note: L({ zh: '处理过程中工单内容有更新', en: 'The ticket was updated while it was being handled' }) })
      emit(inc.id)
      return { incidentId: inc.id, deduped: true }
    }
    cancelClicks(found.id)
    const round = found.round + 1
    saveTicket({ ...found, url: it.url, actions: it.actions, round, round_at: at, state: '', pick: null, updated_at: at })
    // 上一轮的结论、PR 都不算数了
    updateIncident(inc.id, { title, status: 'received', decision: null, severity: '', pr_url: '', branch: '', event_count: inc.event_count + 1, updated_at: at })
    audit(inc.id, 'ticket_round', { round, note: L({ zh: `工单再次发来，重新处理（第 ${round} 轮）`, en: `The ticket came in again; handling it again (round ${round})` }) })
    emit(inc.id)
    return { incidentId: inc.id, deduped: true }
  }

  const repo = source.repo_id ? getRepo(source.repo_id) : null
  const created: Incident = {
    id: uid('inc'), fingerprint: `ticket:${source.id}:${it.id}`,
    service: it.service || (repo ? repo.services.find(s => s !== '*') || repo.name : source.name),
    repo_id: source.repo_id || null, title: item.message.slice(0, 120), kind: 'error', description: '',
    status: 'received', severity: '', decision: null, event_count: 1, pr_url: '', branch: '', issue_url: '',
    created_at: at, updated_at: at
  }
  insertIncident(created)
  addEvent(created)
  saveTicket({
    id: found?.id ?? uid('tkt'), source_id: source.id, external_id: it.id, incident_id: created.id, url: it.url, actions: it.actions,
    round: 1, round_at: at, state: '', pick: null, created_at: at, updated_at: at
  })
  audit(created.id, 'received', { source: source.name, ticket: it.id })
  emitIncident(created)
  return { incidentId: created.id, deduped: false }
}

// 事件最新一次收到的工单内容；不是工单返回 null
export function ticketContent(inc: Incident): StoredTicket | null {
  const e = eventsForIncident(inc.id, 1)[0]
  return e ? storedTicket(e.payload) : null
}

// 这张工单能点的按钮：日志源现在配置的，再按业务系统的限定筛一遍
export function ticketButtons(t: Ticket): TicketButton[] {
  const source = getSource(t.source_id)
  if (!source) return []
  return ticketOptions(source).buttons.filter(b => !t.actions.length || t.actions.includes(b.id))
}

export function needsApproval(t: Ticket): boolean {
  const source = getSource(t.source_id)
  return source ? ticketOptions(source).approval : true
}

// 这一轮的改动有没有进主分支
export function ticketMerged(inc: Incident, t: Ticket): boolean {
  const has = (kind: string) => auditForIncident(inc.id).some(a => a.kind === kind && a.created_at >= t.round_at)
  return has('pr_merged') || (has('status_pushed') && pushedDirectly(inc.id))
}

// 工单事件：记下 AI 读代码时主分支在哪个提交，「代码已经修好、等发布」这类结论要靠它对上发布
export function noteCodeChecked(incidentId: string, commit: string): void {
  if (ticketForIncident(incidentId)) audit(incidentId, 'code_checked', { commit })
}

// 随回调发出去的依据。commit：这一轮的改动在主分支上的提交；
// checked_commit：没有合并改动时，AI 下结论前读的主分支提交。人自己点的按钮不一定和 AI 看的是同一份代码，不带
function evidenceFor(inc: Incident, t: Ticket, byAi: boolean) {
  const rows = auditForIncident(inc.id).filter(a => a.created_at >= t.round_at)
  const commitOf = (...kinds: string[]) => {
    const row = rows.filter(a => kinds.includes(a.kind)).pop()
    return row ? String((JSON.parse(row.detail) as { commit?: string }).commit ?? '') : ''
  }
  const merged = ticketMerged(inc, t)
  // 开了 PR 的以平台给的合并提交为准：压缩、变基合并后，AI 原来的提交不在主分支上
  const commit = !merged ? '' : inc.pr_url ? commitOf('pr_merged') : commitOf('rebased', 'change_summary')
  const checked = !merged && byAi ? commitOf('code_checked') : ''
  return {
    merged, ...(inc.pr_url ? { pr_url: inc.pr_url } : {}), ...(commit ? { commit } : {}),
    ...(checked ? { checked_commit: checked } : {})
  }
}

// ---------- 处理到头，AI 选按钮 ----------

export type Exit =
  | { kind: 'triage'; decision: Decision }
  | { kind: 'no_change'; why: string }
  | { kind: 'merged' }

// auto：可以直接点；否则等人来，button 是 AI 选好的（空串表示没选出来），why 是为什么要人来
export interface Choice { auto: boolean; button: string; text: string; why: string }

const human = (why: string): Choice => ({ auto: false, button: '', text: '', why })

// 停机或预算用完时不自动点，和分诊、修复一样停下来等人
function blocked(): string {
  if (getSetting('kill_switch') === '1') return L({ zh: '全局停机开关已开启，AI 没有选按钮', en: 'The global kill switch is on, so the AI didn’t choose a button' })
  const budget = Number(getSetting('daily_cost_budget'))
  if (budget > 0 && costToday() >= budget) return L({ zh: `今日成本已达预算上限 $${budget}，AI 没有选按钮`, en: `Today’s spend has reached the $${budget} budget, so the AI didn’t choose a button` })
  return ''
}

// 提示词里的按钮列表，分诊和单独选按钮时共用
export const buttonList = (buttons: TicketButton[]) => buttons.map(b => L({
  zh: `- ${b.id}：「${b.name}」${b.hint ? `。${b.hint}` : ''}`,
  en: `- ${b.id}: “${b.name}”${b.hint ? `. ${b.hint}` : ''}`
})).join('\n')

// 写给提单人的说明怎么写，分诊和单独选按钮时共用
export const REPLY_RULES = () => L({
  zh: '写给提单的人看，他不懂代码：用一两段话说清结论，以及他接下来要不要做什么。不要写文件路径、代码细节、服务器和内部系统的信息、账号或密钥，不要提到别人反馈过的内容，也不要承诺上线时间',
  en: 'Write it for the person who filed the ticket, who doesn’t read code: in a paragraph or two, say what the conclusion is and whether they need to do anything next. Leave out file paths, code details, information about servers or internal systems, accounts and secrets, and anything other people reported, and don’t promise a release date'
})

interface Answer { button: string; confidence: number; reply: string; why: string }

function askPrompt(inc: Incident, ticket: StoredTicket, exit: Exit, buttons: TicketButton[]): string {
  const row = auditForIncident(inc.id).filter(a => a.kind === 'change_summary').pop()
  const change = row ? String((JSON.parse(row.detail) as { note?: string }).note ?? '') : ''
  const result = exit.kind === 'merged' ? L({
    zh: `问题已经通过改代码解决，改动已合并到主分支。还没有确认是否发布上线，不要说已经上线。\n改动说明：\n${change || '（没有记录）'}`,
    en: `The problem was solved with a code change, and the change is merged into the default branch. It isn’t known whether it has been released yet, so don’t say it’s live.\nWhat changed:\n${change || '(not recorded)'}`
  }) : exit.kind === 'no_change' ? L({
    zh: `AI 读代码并动手核实后，认为不需要改代码。依据：\n${exit.why}`,
    en: `After reading the code and checking, an AI decided no code change is needed. Evidence:\n${exit.why}`
  }) : L({
    zh: `AI 读代码后的结论：${exit.decision.action === 'skip' ? '不需要改代码' : '信息不足，或者需要人来判断'}。理由：\n${exit.decision.reason}`,
    en: `Conclusion after an AI read the code: ${exit.decision.action === 'skip' ? 'no code change is needed' : 'there isn’t enough information, or a human needs to decide'}. Reason:\n${exit.decision.reason}`
  })
  return L({
    zh: [
      '一张工单已经处理到头，请替运维团队选一个按钮来回复提单的业务系统，并写一段说明。所需信息都在下面，不要读取文件，也不要执行命令。',
      ticketText(ticket),
      '',
      '## 处理结果',
      result,
      '',
      '## 可以选的按钮',
      buttonList(buttons),
      '',
      '## 要求',
      '1. 按处理结果选最合适的一个。都不合适，或者你没有把握，就填 none，会转给人来选',
      `2. reply 是随按钮发出去的说明。${REPLY_RULES()}`,
      '',
      '按以下格式输出（confidence 是你有多大把握选对了按钮，0 到 1，低于 0.6 会先让人确认；why 写给维护者看，说明为什么选它）：',
      '<pick>{"button": "按钮标识或 none", "confidence": 0.0, "why": "一句话"}</pick>',
      '<reply>给提单人的说明</reply>'
    ],
    en: [
      'A ticket has reached the end of its handling. On behalf of the operations team, choose one button to answer the system that filed it, and write a short explanation. Everything you need is below; don’t read files or run commands.',
      ticketText(ticket),
      '',
      '## Outcome',
      result,
      '',
      '## Buttons you can choose',
      buttonList(buttons),
      '',
      '## Rules',
      '1. Choose the one that best matches the outcome. If none fits or you aren’t sure, put none and a human will choose',
      `2. reply is the explanation sent along with the button. ${REPLY_RULES()}`,
      '3. Write reply and why in English',
      '',
      'Output in this format (confidence is how sure you are that you chose the right button, from 0 to 1; below 0.6 a human confirms first; why is for the maintainers and says why you chose it):',
      '<pick>{"button": "button id or none", "confidence": 0.0, "why": "one sentence"}</pick>',
      '<reply>the explanation for the person who filed the ticket</reply>'
    ]
  }).join('\n')
}

const lastTag = (text: string, tag: string) => [...text.matchAll(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`, 'g'))].pop()?.[1]

// 引擎回复里写给提单人的那段；放在 JSON 外面，长文本不会因为引号、换行解析失败
export const replyOf = (text: string) => lastTag(text, 'reply') ?? ''

async function ask(inc: Incident, exit: Exit, buttons: TicketButton[]): Promise<Answer> {
  const ticket = ticketContent(inc)
  if (!ticket) throw new Error(L({ zh: '找不到工单内容', en: 'The ticket content is missing' }))
  const engine = currentEngine()
  const logId = `ticket_${inc.id}`
  // 需要的信息都在提示词里，放在空目录里跑，不让它接触代码和其他文件
  const dir = join(dataDir(), 'ticket-replies')
  mkdirSync(dir, { recursive: true })
  let cost = 0
  try {
    const r = await runFix(engine, {
      repo: null, worktree: dir, runId: logId, incidentId: inc.id, readOnly: true, prompt: askPrompt(inc, ticket, exit, buttons),
      model: getSetting('triage_model').trim() || undefined,
      effort: getSetting('triage_effort').trim() || undefined,
      timeoutSec: ASK_TIMEOUT_SEC,
      title: `ticket ${inc.service} ${inc.id.slice(-8)}`
    })
    cost = r.cost
    const m = lastTag(r.text, 'pick')
    if (!m) throw new Error(L({ zh: 'AI 没有按格式给出选择', en: 'The AI didn’t give its choice in the expected format' }))
    const raw = JSON.parse(m) as { button?: unknown; confidence?: unknown; why?: unknown }
    return {
      button: String(raw.button ?? ''), confidence: typeof raw.confidence === 'number' ? raw.confidence : 0,
      reply: replyOf(r.text), why: String(raw.why ?? '')
    }
  } finally {
    audit(inc.id, 'ticket_ask', { engine, cost })
    clearRunLog(logId)
  }
}

// 处理到头时让 AI 选按钮、写说明，并核实能不能直接点。不改任何状态
export async function chooseButton(inc: Incident, exit: Exit): Promise<Choice> {
  const t = ticketForIncident(inc.id)
  const all = t ? ticketButtons(t) : []
  if (!all.length) return human(L({ zh: '没有可以点的按钮：日志源已经删除，或者按钮改过了', en: 'There’s no button to press: the log source was deleted, or its buttons changed' }))
  const usable = all.filter(b => exit.kind === 'merged' || !b.merged)
  if (!usable.length) return human(L({ zh: '现在没有能点的按钮，都要等改动合并之后才能点', en: 'No button can be pressed yet; they all wait for a merged change' }))
  const stop = blocked()
  if (stop) return human(stop)
  let a: Answer
  try {
    const d = exit.kind === 'triage' ? exit.decision : null
    // 编码引擎和 LLM 分诊时已经顺手选好；只会做选择题的模型写不了说明，单独问一次
    a = d?.button !== undefined ? { button: d.button, confidence: d.confidence, reply: d.reply ?? '', why: d.reason } : await ask(inc, exit, usable)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return human(L({ zh: `AI 选按钮时出错：${msg}`, en: `The AI failed to choose a button: ${msg}` }).slice(0, 500))
  }
  const b = usable.find(x => x.id === a.button)
  if (!b) {
    const early = all.find(x => x.id === a.button)
    return human(early
      ? L({ zh: `AI 想点「${early.name}」，但改动还没有合并，已拦下`, en: `The AI wanted to press “${early.name}”, but no change has been merged, so it was stopped` })
      : L({ zh: 'AI 认为没有合适的按钮', en: 'The AI thinks no button fits' }))
  }
  const leaked = scanSecrets(a.reply).length > 0
  const text = leaked ? '' : redact(a.reply, [dataDir()]).trim().slice(0, REPLY_MAX)
  const why = leaked ? L({ zh: 'AI 写的说明里疑似带有密钥，已经去掉，请重新填写', en: 'The AI’s explanation looked like it contained a secret, so it was removed. Write it again.' })
    : exit.kind === 'no_change' ? L({ zh: 'AI 动手修复时发现不用改代码，和分诊的判断不一致', en: 'While fixing, the AI found that no code change is needed, which contradicts triage' })
      : !(a.confidence >= CONFIDENT) ? L({ zh: `AI 的把握不够（${a.confidence}）`, en: `The AI isn’t confident enough (${a.confidence})` })
        : !text ? L({ zh: 'AI 没有写说明', en: 'The AI didn’t write an explanation' })
          : b.confirm ? L({ zh: `「${b.name}」设置了要人确认`, en: `“${b.name}” is set to need confirmation` }) : ''
  return { auto: !why, button: b.id, text, why }
}

// AI 没选出来，或者选好了要人确认：记下来等人。通知由调用方随后广播事件时发出
export function holdTicket(incidentId: string, c: Choice): void {
  const t = ticketForIncident(incidentId)
  if (!t) return
  const name = ticketButtons(t).find(b => b.id === c.button)?.name ?? ''
  setTicketState(t.id, c.button ? 'confirm' : 'choose', { button: c.button, text: c.text, why: c.why })
  audit(incidentId, 'ticket_hold', { button: c.button, name, note: c.why })
}

// 点下按钮：记下来，马上回调。能不能点由调用方判断
export function pressTicket(incidentId: string, buttonId: string, text: string, actor: TicketClick['actor']): void {
  const t = ticketForIncident(incidentId)
  const inc = getIncident(incidentId)
  const b = t && ticketButtons(t).find(x => x.id === buttonId)
  if (!t || !inc || !b) return
  cancelClicks(t.id)
  const id = uid('cb')
  const at = now()
  // 人照着 AI 选的确认，结论还是 AI 看代码得出的
  const byAi = actor === 'ai' || (t.state === 'confirm' && t.pick?.button === b.id)
  text = text.slice(0, REPLY_MAX)
  insertClick({
    id, ticket_id: t.id, button: b.id, name: b.name, text, actor, status: 'sending', attempts: 0, next_at: at, error: '', created_at: at, delivered_at: null,
    body: JSON.stringify({
      delivery_id: id, event_id: t.external_id, action: b.id, by: actor, text, incident_id: inc.id, at,
      evidence: evidenceFor(inc, t, byAi)
    })
  })
  setTicketState(t.id, '')
  audit(inc.id, 'ticket_click', { id, button: b.id, name: b.name, by: actor, text })
  sendDueClicks()
}

// 人自己处理了：AI 选好等确认的作废，没送达的不再提醒。
// redo：要重新修复，之前的结果不算数了，还在重试的也不再发
export function releaseTicket(incidentId: string, redo = false): void {
  const t = ticketForIncident(incidentId)
  if (!t) return
  if (redo) cancelClicks(t.id)
  if (t.state) setTicketState(t.id, '')
}

export function resendClick(incidentId: string): boolean {
  const t = ticketForIncident(incidentId)
  const last = t && clicksForTicket(t.id)[0]
  if (!t || last?.status !== 'failed') return false
  updateClick(last.id, { status: 'sending', attempts: 0, next_at: now(), error: '' })
  setTicketState(t.id, '')
  audit(incidentId, 'ticket_resent', { id: last.id, button: last.button, name: last.name })
  emit(incidentId)
  sendDueClicks()
  return true
}

// ---------- 和之前的事件重复的 ----------

// 原来的事件有结果了（修好、不用改、没修成），或者被删掉了：重新分诊。
// AI 会对着最新代码核实：已经修好的选按钮回复，没修成的接着处理
export function resumeLinked(): void {
  for (const t of ticketsByState('linked')) {
    const inc = getIncident(t.incident_id)
    const root = inc && originalOf(inc)
    if (inc && root && root.id !== inc.id && isOpen(root)) continue
    setTicketState(t.id, '')
    if (inc?.status !== 'skipped') continue
    updateIncident(inc.id, { status: 'received', updated_at: now() })
    audit(inc.id, 'triage_restarted', { note: L({ zh: '和它重复的事件有结果了，重新分诊', en: 'The event it duplicates has a result; triaging again' }) })
    emit(inc.id)
  }
}

// ---------- 改动合并之后 ----------

// 一个接一个问，免得重启后同时起一堆引擎进程
let queue: Promise<void> = Promise.resolve()

// PR 合并或直推主分支之后调用；不是工单的事件什么都不做
export function onTicketMerged(incidentId: string): void {
  const t = ticketForIncident(incidentId)
  if (!t) return
  setTicketState(t.id, 'picking')
  emit(incidentId)
  queue = queue.then(() => replyMerged(incidentId)).catch(e => warn(`工单选按钮出错: ${e instanceof Error ? e.message : e}`, `Choosing a ticket button failed: ${e instanceof Error ? e.message : e}`))
}

async function replyMerged(incidentId: string): Promise<void> {
  const t = ticketForIncident(incidentId)
  const inc = getIncident(incidentId)
  if (!t || !inc || t.state !== 'picking') return
  const c = await chooseButton(inc, { kind: 'merged' })
  // 等 AI 的时候人已经点了、或者工单又开始了新的一轮，AI 选的作废
  const cur = getTicket(t.id)
  if (cur?.state !== 'picking' || cur.round !== t.round) return
  if (c.auto) pressTicket(incidentId, c.button, c.text, 'ai')
  else holdTicket(incidentId, c)
  emit(incidentId)
}

export function initTickets(): void {
  // 上次退出时还没选完的接着选；没发完的回调由定时器接着发
  for (const t of ticketsByState('picking')) onTicketMerged(t.incident_id)
  startCallbacks()
}

// ---------- 事件页 ----------

export function ticketView(inc: Incident) {
  const t = ticketForIncident(inc.id)
  if (!t) return null
  const source = getSource(t.source_id)
  const c = ticketContent(inc)
  return {
    external_id: t.external_id, url: t.url, title: c?.title ?? inc.title, content: c?.content ?? '', extra: c?.extra ?? '',
    round: t.round, state: t.state, pick: t.pick, buttons: ticketButtons(t), merged: ticketMerged(inc, t),
    source: source ? { id: source.id, name: source.name, callback: !!ticketOptions(source).callbackUrl } : null,
    // 请求体和内容重复，不往页面发
    clicks: clicksForTicket(t.id).slice(0, 20).map(({ body: _, ...rest }) => ({ ...rest, current: rest.created_at >= t.round_at }))
  }
}
