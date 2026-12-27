import { auditForIncident, clicksForTicket, eventsForIncident, eventsSince, getIncident, getRepo, runsForIncident, ticketForIncident } from './db.js'
import { changedFiles, rootCause } from './notify.js'
import { attackLabel, type Attack } from './attack.js'
import { label as reproLabel, type Repro } from './repro.js'
import type { Verdict } from './review.js'
import { ticketContent } from './tickets.js'
import { DIRECT_PUSH_NOTE, type Incident } from './types.js'
import { L, lang, type Lang } from './i18n.js'

// 事故复盘：只用已经记录的处理数据拼出来，不调用 AI，不花钱。
// 输出 Markdown，不用表格和链接语法，贴到群聊、文档、工单里都能直接看。语言跟着内容语言走；
// 切换语言之前写下的记录（AI 的总结、状态说明）保持原样

const STATUS_LABEL: Record<Lang, Record<string, string>> = {
  zh: {
    pending: '待审批', received: '已接收', triaging: '分诊中', queued: '排队修复', skipped: '已跳过', escalated: '转人工', notified: '仅通知',
    preparing: '准备中', fixing: '修复中', verifying: '验证中', reviewing: '审查中', committing: '提交中', waiting: '等人工选择',
    pr_opened: 'PR 已开出', pushed: '已推送', resolved: '已解决', failed: '修复失败'
  },
  en: {
    pending: 'Awaiting approval', received: 'Received', triaging: 'Triaging', queued: 'Queued', skipped: 'Skipped', escalated: 'Escalated', notified: 'Notify only',
    preparing: 'Preparing', fixing: 'Fixing', verifying: 'Verifying', reviewing: 'Reviewing', committing: 'Committing', waiting: 'Waiting for a human choice',
    pr_opened: 'PR opened', pushed: 'Pushed', resolved: 'Resolved', failed: 'Fix failed'
  }
}

// 修复过程中反复切换的中间状态不进时间线
const TIMELINE_STATUSES = new Set(['queued', 'skipped', 'escalated', 'notified', 'fixing', 'waiting', 'pr_opened', 'pushed', 'resolved', 'failed'])

// 中文：2026-01-02 15:04:05；英文：Jan 2, 2026 15:04:05。都是 24 小时制，时区用浏览器传来的
function formatter(tz: string, l: Lang): (iso: string) => string {
  const locale = l === 'en' ? 'en-US' : 'zh-CN'
  const opts: Intl.DateTimeFormatOptions = l === 'en'
    ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }
    : { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }
  let f: Intl.DateTimeFormat
  try {
    f = new Intl.DateTimeFormat(locale, { timeZone: tz || undefined, ...opts })
  } catch {
    f = new Intl.DateTimeFormat(locale, opts)
  }
  return iso => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]))
    const time = `${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`
    return l === 'en' ? `${p.month} ${p.day}, ${p.year} ${time}` : `${p.year}-${p.month}-${p.day} ${time}`
  }
}

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function duration(fromIso: string, toIso: string, l: Lang = lang()): string {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime()
  if (!(ms >= 0)) return '-'
  const en = l === 'en'
  if (ms < 60_000) {
    const s = Math.max(1, Math.round(ms / 1000))
    return en ? unit(s, 'second') : `${s} 秒`
  }
  const m = Math.round(ms / 60000)
  if (m < 60) return en ? unit(m, 'minute') : `${m} 分钟`
  const h = Math.floor(m / 60)
  if (h < 48) return en ? `${unit(h, 'hour')}${m % 60 ? ` ${unit(m % 60, 'minute')}` : ''}` : `${h} 小时${m % 60 ? ` ${m % 60} 分钟` : ''}`
  const d = Math.floor(h / 24)
  return en ? `${unit(d, 'day')}${h % 24 ? ` ${unit(h % 24, 'hour')}` : ''}` : `${d} 天${h % 24 ? ` ${h % 24} 小时` : ''}`
}

// 修复总结按「原因：」「改动：」「预防：」分行；英文是 Cause: / Change: / Prevention:。两种都认，
// 因为切换语言前后的记录会混在一起
const ANY_LABEL = '原因|改动|预防|Cause|Changes?|Prevention'
export function parseSummary(note: string): { cause: string; change: string; prevent: string } {
  const pick = (label: string) => {
    const m = note.match(new RegExp(`(?:^|\\n)[\\s>*-]*(?:${label})\\s*[:：]\\s*([\\s\\S]*?)(?=\\n[\\s>*-]*(?:${ANY_LABEL})\\s*[:：]|$)`, 'i'))
    return m ? m[1].replace(/\*\*/g, '').trim() : ''
  }
  return { cause: pick('原因|Cause'), change: pick('改动|Changes?'), prevent: pick('预防|Prevention') }
}

// 没有预防措施时 AI 写「无」或 None
const nothing = (s: string) => /^无[。.]?$/.test(s) || /^(none|n\/a)[.。]?$/i.test(s)

const parse = <T>(s: string): T | null => { try { return s ? JSON.parse(s) as T : null } catch { return null } }
// 英文复盘里单独成段的原因、改动：AI 常接在「Cause:」后面小写开头
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const oneLine = (s: string, max = 300) => s.replace(/\s+/g, ' ').trim().slice(0, max)

function describe(kind: string, d: Record<string, any>, inc: Incident, l: Lang): string {
  const note = typeof d.note === 'string' ? oneLine(d.note) : ''
  const S = STATUS_LABEL[l]
  const en = l === 'en'
  if (kind === 'received') {
    if (d.ticket) return en ? `Ticket ${d.ticket} received (log source ${d.source})` : `收到工单 ${d.ticket}（日志源 ${d.source}）`
    return en ? `First error received${d.source ? ` (log source ${d.source})` : ''}` : `收到第一条报错${d.source ? `（日志源 ${d.source}）` : ''}`
  }
  if (kind === 'triage_start') return en ? 'Triage started' : '开始分诊'
  if (['triage_restarted', 'ticket_updated', 'ticket_round'].includes(kind)) return note
  if (kind === 'duplicate_found') return en ? `Another report of the same problem was excluded: ${oneLine(String(d.title ?? ''))}` : `又收到同一个问题的反馈，已排除：${oneLine(String(d.title ?? ''))}`
  if (kind === 'ticket_hold') {
    if (!d.name) return en ? `The AI left the reply to a human: ${note}` : `AI 没有选出按钮，等人选择：${note}`
    return en ? `The AI chose “${d.name}”, waiting for a human to confirm: ${note}` : `AI 选了「${d.name}」，等人确认：${note}`
  }
  if (kind === 'ticket_click') {
    const text = typeof d.text === 'string' && d.text ? oneLine(d.text) : ''
    return en ? `${d.by === 'ai' ? 'The AI' : 'A human'} pressed “${d.name}”${text ? `: ${text}` : ''}` : `${d.by === 'ai' ? 'AI ' : '人工'}点了「${d.name}」${text ? `：${text}` : ''}`
  }
  if (kind === 'ticket_delivered') return en ? `The business system received “${d.name}”` : `业务系统收到了「${d.name}」的回调`
  if (kind === 'ticket_undelivered') return en ? `The callback for “${d.name}” wasn’t delivered: ${note}` : `「${d.name}」的回调没有送达：${note}`
  if (kind === 'ticket_resent') return en ? `The callback for “${d.name}” was sent again by hand` : `人工重新发送「${d.name}」的回调`
  if (kind.startsWith('triage_')) {
    const status = kind.slice('triage_'.length)
    if (status === 'log') return ''
    const dec = d.decision as Incident['decision'] | undefined
    const reason = d.reason ? oneLine(String(d.reason)) : ''
    return en
      ? `Triage result: ${S[status] ?? status}${dec ? ` (${dec.action}, confidence ${dec.confidence}, ${dec.severity})` : ''}${reason ? `. ${reason}` : ''}`
      : `分诊结论：${S[status] ?? status}${dec ? `（${dec.action}，置信度 ${dec.confidence}，${dec.severity}）` : ''}${reason ? `。${reason}` : ''}`
  }
  if (kind.startsWith('status_')) {
    const status = kind.slice('status_'.length)
    if (!TIMELINE_STATUSES.has(status)) return ''
    if (status === 'fixing') return en ? 'Fix started' : '开始修复'
    if (status === 'pr_opened') return en ? `PR opened: ${inc.pr_url || note}` : `开出 PR：${inc.pr_url || note}`
    // 直推主分支的说明在库里固定存中文标记
    if (en && status === 'pushed' && note === DIRECT_PUSH_NOTE) return 'Pushed directly to the default branch'
    return en ? `${S[status] ?? status}${note ? `: ${note}` : ''}` : `${S[status] ?? status}${note ? `：${note}` : ''}`
  }
  if (kind === 'pr_merged') return en ? `PR merged${d.url ? `: ${d.url}` : ''}` : `PR 已合并${d.url ? `：${d.url}` : ''}`
  if (kind === 'manual_fix') return en ? 'Fix started again by hand' : '人工触发重新修复'
  if (kind === 'direct_downgraded') return note
  if (kind === 'recovered') return en ? 'Server restarted; triaging again' : '服务重启，重新分诊'
  if (kind === 'learn') return en ? `Learned from the maintainer’s changes: ${note}` : `从维护者的修改中学习：${note}`
  return ''
}

export function buildPostmortem(id: string, tz = ''): string | null {
  const inc = getIncident(id)
  // 复盘是写给线上故障的，需求没有
  if (!inc || inc.kind === 'task') return null
  const l = lang()
  const en = l === 'en'
  const S = STATUS_LABEL[l]
  const fmt = formatter(tz, l)
  const dur = (from: string, to: string) => duration(from, to, l)
  const list = (items: string[]) => items.join(en ? ', ' : '、')
  const repo = inc.repo_id ? getRepo(inc.repo_id) : null
  const audits = auditForIncident(id)
  const runs = runsForIncident(id)
  const run = runs.find(r => r.status === 'success') ?? runs[0]
  const latest = eventsForIncident(id, 1)[0]
  const first = audits.find(a => a.kind === 'received')?.created_at ?? inc.created_at
  const lastSeen = latest?.received_at ?? inc.updated_at
  const change = audits.filter(a => a.kind === 'change_summary').pop()
  const summary = parseSummary(change ? parse<{ note: string }>(change.detail)?.note ?? '' : '')
  const commit = change ? parse<{ commit: string }>(change.detail)?.commit ?? '' : ''
  const fixedAt = audits.find(a => a.kind === 'status_pr_opened' || a.kind === 'status_pushed')?.created_at
  const mergedAt = audits.find(a => a.kind === 'pr_merged')?.created_at
  const resolvedAt = mergedAt ?? audits.filter(a => a.kind === 'status_resolved').pop()?.created_at
  const repro = parse<Repro>(run?.repro ?? '')
  const attack = parse<Attack>(run?.attack ?? '')
  const verdict = parse<Verdict>(run?.review ?? '')
  const learned = (repo?.rules ?? []).filter(r => r.incident_id === id)
  // 工单：把「报错」「线上错误」换成工单的说法，另外写上怎么回复的
  const ticket = ticketForIncident(id)
  const content = ticket ? ticketContent(inc) : null
  const click = ticket ? clicksForTicket(ticket.id).find(c => c.status !== 'canceled' && c.created_at >= ticket.round_at) : undefined

  const cost = (kind: string) => audits.filter(a => a.kind === kind).reduce((s, a) => s + (Number(parse<{ cost: number }>(a.detail)?.cost) || 0), 0)
  const costs = { triage: cost('triage_log'), fix: runs.reduce((s, r) => s + r.cost, 0), learn: cost('learn'), reply: cost('ticket_ask') }
  const total = costs.triage + costs.fix + costs.learn + costs.reply
  const money = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`

  // 时间和说明之间：中文用全角空格，英文用破折号
  const sep = en ? ' — ' : '　'
  const timeline: string[] = []
  for (const a of audits) {
    const line = describe(a.kind, parse<Record<string, any>>(a.detail) ?? {}, inc, l)
    if (!line) continue
    const entry = `- ${fmt(a.created_at)}${sep}${line}`
    if (timeline[timeline.length - 1]?.endsWith(`${sep}${line}`)) continue
    timeline.push(entry)
  }

  const code = (files: string[]) => list(files.map(f => `\`${f}\``))
  const prevention: string[] = []
  if (summary.prevent && !nothing(summary.prevent)) prevention.push(`- ${summary.prevent}`)
  if (repro?.status === 'reproduced' && repro.files?.length) {
    prevention.push(en
      ? `- The reproduction test is committed with the fix, so the same error is caught if it comes back: ${code(repro.files)}`
      : `- 复现测试已随修复提交，防止同样的错误再次出现：${code(repro.files)}`)
  }
  if (attack?.files?.length) {
    prevention.push(en
      ? `- Adversarial tests are committed with the fix, covering cases the fix didn’t anticipate: ${code(attack.files)}`
      : `- 对抗测试已随修复提交，覆盖修复没想到的情况：${code(attack.files)}`)
  }
  for (const r of learned) {
    prevention.push(en
      ? `- Convention learned from the human changes on this incident (${r.status === 'active' ? 'active' : 'to review'}): ${r.text}`
      : `- 从这次的人工修改中总结出修复规范（${r.status === 'active' ? '已生效' : '待确认'}）：${r.text}`)
  }

  const followUps: string[] = []
  if (inc.status === 'pr_opened') followUps.push(en ? '- The PR isn’t merged yet' : '- PR 还没有合并')
  // 直推主分支的状态说明在库里固定存中文标记「直接推送主分支」，两种语言都按它判断
  if (inc.status === 'pushed' && inc.branch && !audits.some(a => a.kind === 'status_pushed' && /主分支|直接推送/.test(a.detail))) {
    followUps.push(en ? `- Branch ${inc.branch} is pushed and waiting to be merged` : `- 分支 ${inc.branch} 已推送，等待合并`)
  }
  if (['failed', 'escalated', 'waiting'].includes(inc.status)) {
    followUps.push(en ? `- The incident is “${S[inc.status]}” and needs a human` : `- 事件当前状态是「${S[inc.status]}」，需要人工处理`)
  }
  if (ticket?.state === 'choose' || ticket?.state === 'confirm') {
    followUps.push(en ? `- The ticket hasn’t been answered yet and needs a human: ${oneLine(ticket.pick?.why ?? '')}` : `- 工单还没有回复，需要人工处理：${oneLine(ticket.pick?.why ?? '')}`)
  }
  if (click?.status === 'failed') {
    followUps.push(en ? `- The callback for “${click.name}” wasn’t delivered: ${oneLine(click.error)}` : `- 「${click.name}」的回调没有送达：${oneLine(click.error)}`)
  }
  if (repro && repro.status !== 'reproduced') {
    followUps.push(ticket ? en
      ? '- The problem in the ticket wasn’t reproduced, so the fix is based on reading the code. Ask the user to check after release.'
      : '- 没有复现出工单里的问题，修复基于代码分析，上线后请找用户确认'
      : en
        ? '- The production error wasn’t reproduced, so the fix is based on reading the code. Watch for it to come back after release.'
        : '- 没有复现出线上错误，修复基于代码分析，上线后请观察是否复发')
  }
  if (attack?.status === 'disputed') {
    followUps.push(en ? `- The adversarial tests are disputed and need a human call: ${oneLine(attack.reason)}` : `- 对抗测试有争议，需要人判断：${oneLine(attack.reason)}`)
  }
  if (verdict && !verdict.pass) followUps.push(en ? `- AI review failed: ${oneLine(verdict.summary)}` : `- AI 审查未通过：${oneLine(verdict.summary)}`)
  const recurAfter = mergedAt ?? (inc.status === 'pushed' ? fixedAt : undefined)
  const recurred = recurAfter ? eventsSince(inc.fingerprint, recurAfter).count : 0
  if (recurred && ticket) {
    followUps.push(en
      ? `- The ticket came in again ${recurred === 1 ? 'once' : `${recurred} times`} after the ${mergedAt ? 'merge' : 'push'}: the fix may not be deployed yet, or it may not work`
      : `- ${mergedAt ? '合并' : '推送'}之后工单又发来 ${recurred} 次：可能还没部署，也可能修复无效`)
  } else if (recurred) {
    followUps.push(en
      ? `- The same error came in ${recurred === 1 ? 'once' : `${recurred} times`} after the ${mergedAt ? 'merge' : 'push'}: the fix may not be deployed yet, or it may not work`
      : `- ${mergedAt ? '合并' : '推送'}之后又收到 ${recurred} 次同样的报错：可能还没部署，也可能修复无效`)
  }
  if (learned.some(r => r.status === 'pending')) {
    followUps.push(en
      ? '- Conventions learned from this change are waiting for review (Repositories → Conventions)'
      : '- 有从这次修改中总结出的修复规范待确认（仓库 → 规范）')
  }

  const fence = (s: string) => '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map(m => m[0].length + 1)))
  const message = content ? [content.title, content.content].filter(Boolean).join('\n\n') : latest?.message ?? inc.title
  const cause = latest && !ticket ? rootCause(latest.payload) : ''
  const files = run?.diff ? changedFiles(run.diff) : []
  const checks = [repo?.build_cmd, repo?.lint_cmd, repo?.test_cmd].filter(Boolean).map(c => `\`${c}\``)
  const passed = run?.status === 'success'
  const start = ticket ? L({ zh: '收到工单', en: 'ticket received' }) : L({ zh: '首次报错', en: 'first error' })

  const lines = en ? [
    `# ${ticket ? 'Ticket review' : 'Postmortem'}: ${oneLine(inc.title, 120)}`,
    '',
    `> Generated by healloop from its records (${fmt(new Date().toISOString())}), incident ${inc.id}`,
    '',
    '## Summary',
    `- **Service**: ${inc.service}${repo ? ` (repository ${repo.name})` : ''}`,
    inc.severity ? `- **Severity**: ${inc.severity}` : null,
    `- **Status**: ${S[inc.status] ?? inc.status}`,
    ticket ? `- **Ticket**: ${ticket.external_id}${ticket.url ? ` (${ticket.url})` : ''}, received ${fmt(first)}${ticket.round > 1 ? `, handled ${ticket.round} times, latest ${fmt(ticket.round_at)}` : ''}`
      : `- **Impact**: ${unit(inc.event_count, 'error')} in total, first at ${fmt(first)}, latest at ${fmt(lastSeen)}`,
    fixedAt ? `- **Time to fix**: ${dur(first, fixedAt)} (${start} to ${inc.pr_url ? 'PR opened' : 'change pushed'})` : null,
    resolvedAt ? `- **Time to resolve**: ${dur(first, resolvedAt)} (${start} to ${mergedAt ? 'PR merged' : 'incident closed'})` : null,
    total > 0 ? `- **AI cost**: ${money(total)} (triage ${money(costs.triage)}, fix ${money(costs.fix)}${costs.learn ? `, learning ${money(costs.learn)}` : ''}${costs.reply ? `, replying ${money(costs.reply)}` : ''})` : null,
    runs.length > 1 ? `- **Fix attempts**: ${runs.length} (${runs.filter(r => r.status === 'failed').length} failed)` : null,
    '',
    ticket ? '## Ticket' : '## Error',
    fence(message),
    message,
    fence(message),
    cause ? `Root exception: ${oneLine(cause, 400)}` : null,
    '',
    '## Root cause',
    upperFirst(summary.cause || inc.decision?.hypothesis || '') || '(Not recorded. The fix didn’t finish, or the AI’s summary gave no cause.)',
    '',
    '## Timeline',
    ...(timeline.length ? timeline : ['(Not recorded)']),
    '',
    '## Fix',
    summary.change ? upperFirst(summary.change) : run ? '(The AI’s summary doesn’t describe the change.)' : '(Not fixed yet)',
    files.length ? ['', 'Changed files:', ...files].join('\n') : null,
    inc.pr_url ? `\nPR: ${inc.pr_url}` : commit ? `\nCommit: ${commit}` : null,
    '',
    '## Verification',
    run ? `- Check commands: ${list(checks) || 'none configured for the repository, so the change is untested'}${passed ? ', passed' : ''}` : '- Not fixed yet, so nothing was checked',
    repro ? `- Reproduction: ${reproLabel(repro)}. ${oneLine(repro.reason)}` : null,
    attack ? `- Adversarial tests: ${attackLabel(attack)}. ${oneLine(attack.reason)}${(attack.findings ?? []).map(f => `\n  - ${oneLine(f)}`).join('')}` : null,
    verdict ? `- AI review: ${verdict.pass ? 'Passed' : 'Failed'}. ${oneLine(verdict.summary)}${verdict.issues.map(i => `\n  - ${oneLine(i)}`).join('')}` : null,
    '',
    ...(ticket ? [
      '## Reply',
      ...(click ? [
        `- Button: ${click.name} (pressed by ${click.actor === 'ai' ? 'the AI' : 'a human'})`,
        click.text ? `- Explanation: ${oneLine(click.text, 2000)}` : null,
        `- Callback: ${click.status === 'delivered' ? `delivered ${fmt(click.delivered_at ?? click.created_at)}` : click.status === 'failed' ? 'not delivered' : 'being sent'}`
      ] : ['(Not answered yet)']),
      ''
    ] : []),
    '## Prevention',
    ...(prevention.length ? prevention : ['- (Not recorded)']),
    '',
    '## Follow-ups',
    ...(followUps.length ? followUps : ['- None'])
  ] : [
    `# ${ticket ? '工单复盘' : '事故复盘'}：${oneLine(inc.title, 120)}`,
    '',
    `> 由 healloop 根据处理记录自动生成（${fmt(new Date().toISOString())}），事件 ${inc.id}`,
    '',
    '## 概要',
    `- **服务**：${inc.service}${repo ? `（仓库 ${repo.name}）` : ''}`,
    inc.severity ? `- **严重程度**：${inc.severity}` : null,
    `- **当前状态**：${S[inc.status] ?? inc.status}`,
    ticket ? `- **工单**：${ticket.external_id}${ticket.url ? `（${ticket.url}）` : ''}，收到于 ${fmt(first)}${ticket.round > 1 ? `，处理了 ${ticket.round} 轮，最近一轮 ${fmt(ticket.round_at)}` : ''}`
      : `- **影响**：累计 ${inc.event_count} 次报错，首次 ${fmt(first)}，最近 ${fmt(lastSeen)}`,
    fixedAt ? `- **发现到修复**：${dur(first, fixedAt)}（${start}到${inc.pr_url ? '开出 PR' : '推送改动'}）` : null,
    resolvedAt ? `- **发现到解决**：${dur(first, resolvedAt)}（${start}到${mergedAt ? ' PR 合并' : '关闭事件'}）` : null,
    total > 0 ? `- **AI 花费**：${money(total)}（分诊 ${money(costs.triage)}，修复 ${money(costs.fix)}${costs.learn ? `，学习 ${money(costs.learn)}` : ''}${costs.reply ? `，回复工单 ${money(costs.reply)}` : ''}）` : null,
    runs.length > 1 ? `- **修复次数**：${runs.length} 次（${runs.filter(r => r.status === 'failed').length} 次失败）` : null,
    '',
    ticket ? '## 工单内容' : '## 错误',
    fence(message),
    message,
    fence(message),
    cause ? `底层异常：${oneLine(cause, 400)}` : null,
    '',
    '## 根因',
    summary.cause || inc.decision?.hypothesis || '（没有记录。修复没有完成，或 AI 的总结里没有写原因）',
    '',
    '## 处理过程',
    ...(timeline.length ? timeline : ['（没有记录）']),
    '',
    '## 修复',
    summary.change ? summary.change : run ? '（AI 的总结里没有写改动说明）' : '（还没有修复）',
    files.length ? ['', '改动文件：', ...files].join('\n') : null,
    inc.pr_url ? `\nPR：${inc.pr_url}` : commit ? `\n提交：${commit}` : null,
    '',
    '## 验证',
    run ? `- 验证命令：${list(checks) || '仓库没有配置，改动未经测试'}${passed ? '，已通过' : ''}` : '- 还没有修复，没有验证',
    repro ? `- 复现：${reproLabel(repro)}。${oneLine(repro.reason)}` : null,
    attack ? `- 对抗测试：${attackLabel(attack)}。${oneLine(attack.reason)}${(attack.findings ?? []).map(f => `\n  - ${oneLine(f)}`).join('')}` : null,
    verdict ? `- AI 审查：${verdict.pass ? '通过' : '未通过'}。${oneLine(verdict.summary)}${verdict.issues.map(i => `\n  - ${oneLine(i)}`).join('')}` : null,
    '',
    ...(ticket ? [
      '## 回复',
      ...(click ? [
        `- 按钮：${click.name}（${click.actor === 'ai' ? 'AI ' : '人工'}点的）`,
        click.text ? `- 说明：${oneLine(click.text, 2000)}` : null,
        `- 回调：${click.status === 'delivered' ? `${fmt(click.delivered_at ?? click.created_at)} 送达` : click.status === 'failed' ? '没有送达' : '正在发送'}`
      ] : ['（还没有回复）']),
      ''
    ] : []),
    '## 预防措施',
    ...(prevention.length ? prevention : ['- （没有记录）']),
    '',
    '## 待跟进',
    ...(followUps.length ? followUps : ['- 无'])
  ]
  return lines.filter(x => x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
