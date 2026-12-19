import { auditForIncident, countEventsSince, eventsForIncident, getIncident, getRepo, runsForIncident } from './db.js'
import { changedFiles, rootCause } from './notify.js'
import { attackLabel, type Attack } from './attack.js'
import { label as reproLabel, type Repro } from './repro.js'
import type { Verdict } from './review.js'
import type { Incident } from './types.js'

// 事故复盘：只用已经记录的处理数据拼出来，不调用 AI，不花钱。
// 输出 Markdown，不用表格和链接语法，贴到群聊、文档、工单里都能直接看

const STATUS_LABEL: Record<string, string> = {
  received: '已接收', triaging: '分诊中', queued: '排队修复', skipped: '已跳过', escalated: '转人工', notified: '仅通知',
  preparing: '准备中', fixing: '修复中', verifying: '验证中', reviewing: '审查中', committing: '提交中', waiting: '等人工选择',
  pr_opened: 'PR 已开出', pushed: '已推送', resolved: '已解决', failed: '修复失败'
}

// 修复过程中反复切换的中间状态不进时间线
const TIMELINE_STATUSES = new Set(['queued', 'skipped', 'escalated', 'notified', 'fixing', 'waiting', 'pr_opened', 'pushed', 'resolved', 'failed'])

function formatter(tz: string): (iso: string) => string {
  let f: Intl.DateTimeFormat
  try {
    f = new Intl.DateTimeFormat('zh-CN', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  } catch {
    f = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  }
  return iso => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]))
    return `${p.year}-${p.month}-${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`
  }
}

export function duration(fromIso: string, toIso: string): string {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime()
  if (!(ms >= 0)) return '-'
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} 秒`
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m} 分钟`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h} 小时${m % 60 ? ` ${m % 60} 分钟` : ''}`
  return `${Math.floor(h / 24)} 天${h % 24 ? ` ${h % 24} 小时` : ''}`
}

// 修复总结按「原因：」「改动：」「预防：」分行
export function parseSummary(note: string): { cause: string; change: string; prevent: string } {
  const pick = (label: string) => {
    const m = note.match(new RegExp(`(?:^|\\n)[\\s>*-]*${label}\\s*[:：]\\s*([\\s\\S]*?)(?=\\n[\\s>*-]*(?:原因|改动|预防)\\s*[:：]|$)`))
    return m ? m[1].replace(/\*\*/g, '').trim() : ''
  }
  return { cause: pick('原因'), change: pick('改动'), prevent: pick('预防') }
}

const parse = <T>(s: string): T | null => { try { return s ? JSON.parse(s) as T : null } catch { return null } }
const oneLine = (s: string, max = 300) => s.replace(/\s+/g, ' ').trim().slice(0, max)

function describe(kind: string, d: Record<string, any>, inc: Incident): string {
  const note = typeof d.note === 'string' ? oneLine(d.note) : ''
  if (kind === 'received') return `收到第一条报错${d.source ? `（日志源 ${d.source}）` : ''}`
  if (kind === 'triage_start') return '开始分诊'
  if (kind.startsWith('triage_')) {
    const status = kind.slice('triage_'.length)
    if (status === 'log') return ''
    const dec = d.decision as Incident['decision'] | undefined
    return `分诊结论：${STATUS_LABEL[status] ?? status}${dec ? `（${dec.action}，置信度 ${dec.confidence}，${dec.severity}）` : ''}${d.reason ? `。${oneLine(String(d.reason))}` : ''}`
  }
  if (kind.startsWith('status_')) {
    const status = kind.slice('status_'.length)
    if (!TIMELINE_STATUSES.has(status)) return ''
    if (status === 'fixing') return '开始修复'
    if (status === 'pr_opened') return `开出 PR：${inc.pr_url || note}`
    return `${STATUS_LABEL[status] ?? status}${note ? `：${note}` : ''}`
  }
  if (kind === 'pr_merged') return `PR 已合并${d.url ? `：${d.url}` : ''}`
  if (kind === 'manual_fix') return '人工触发重新修复'
  if (kind === 'direct_downgraded') return note
  if (kind === 'recovered') return '服务重启，重新分诊'
  if (kind === 'learn') return `从维护者的修改中学习：${note}`
  return ''
}

export function buildPostmortem(id: string, tz = ''): string | null {
  const inc = getIncident(id)
  if (!inc) return null
  const fmt = formatter(tz)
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

  const cost = (kind: string) => audits.filter(a => a.kind === kind).reduce((s, a) => s + (Number(parse<{ cost: number }>(a.detail)?.cost) || 0), 0)
  const costs = { triage: cost('triage_log'), fix: runs.reduce((s, r) => s + r.cost, 0), learn: cost('learn') }
  const total = costs.triage + costs.fix + costs.learn
  const money = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`

  const timeline: string[] = []
  for (const a of audits) {
    const line = describe(a.kind, parse<Record<string, any>>(a.detail) ?? {}, inc)
    if (!line) continue
    const entry = `- ${fmt(a.created_at)}　${line}`
    if (timeline[timeline.length - 1]?.endsWith(`　${line}`)) continue
    timeline.push(entry)
  }

  const prevention: string[] = []
  if (summary.prevent && !/^无[。.]?$/.test(summary.prevent)) prevention.push(`- ${summary.prevent}`)
  if (repro?.status === 'reproduced' && repro.files?.length) prevention.push(`- 复现测试已随修复提交，防止同样的错误再次出现：${repro.files.map(f => `\`${f}\``).join('、')}`)
  if (attack?.files?.length) prevention.push(`- 对抗测试已随修复提交，覆盖修复没想到的情况：${attack.files.map(f => `\`${f}\``).join('、')}`)
  for (const r of learned) prevention.push(`- 从这次的人工修改中总结出修复规范（${r.status === 'active' ? '已生效' : '待确认'}）：${r.text}`)

  const followUps: string[] = []
  if (inc.status === 'pr_opened') followUps.push('- PR 还没有合并')
  if (inc.status === 'pushed' && inc.branch && !audits.some(a => a.kind === 'status_pushed' && /主分支|直接推送/.test(a.detail))) followUps.push(`- 分支 ${inc.branch} 已推送，等待合并`)
  if (['failed', 'escalated', 'waiting'].includes(inc.status)) followUps.push(`- 事件当前状态是「${STATUS_LABEL[inc.status]}」，需要人工处理`)
  if (repro && repro.status !== 'reproduced') followUps.push('- 没有复现出线上错误，修复基于代码分析，上线后请观察是否复发')
  if (attack?.status === 'disputed') followUps.push(`- 对抗测试有争议，需要人判断：${oneLine(attack.reason)}`)
  if (verdict && !verdict.pass) followUps.push(`- AI 审查未通过：${oneLine(verdict.summary)}`)
  const recurAfter = mergedAt ?? (inc.status === 'pushed' ? fixedAt : undefined)
  const recurred = recurAfter ? countEventsSince(id, recurAfter) : 0
  if (recurred) followUps.push(`- ${mergedAt ? '合并' : '推送'}之后又收到 ${recurred} 次同样的报错：可能还没部署，也可能修复无效`)
  if (learned.some(r => r.status === 'pending')) followUps.push('- 有从这次修改中总结出的修复规范待确认（仓库 → 规范）')

  const fence = (s: string) => '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map(m => m[0].length + 1)))
  const message = latest?.message ?? inc.title
  const cause = latest ? rootCause(latest.payload) : ''
  const files = run?.diff ? changedFiles(run.diff) : []

  return [
    `# 事故复盘：${oneLine(inc.title, 120)}`,
    '',
    `> 由 healloop 根据处理记录自动生成（${fmt(new Date().toISOString())}），事件 ${inc.id}`,
    '',
    '## 概要',
    `- **服务**：${inc.service}${repo ? `（仓库 ${repo.name}）` : ''}`,
    inc.severity ? `- **严重程度**：${inc.severity}` : null,
    `- **当前状态**：${STATUS_LABEL[inc.status] ?? inc.status}`,
    `- **影响**：累计 ${inc.event_count} 次报错，首次 ${fmt(first)}，最近 ${fmt(lastSeen)}`,
    fixedAt ? `- **发现到修复**：${duration(first, fixedAt)}（首次报错到${inc.pr_url ? '开出 PR' : '推送改动'}）` : null,
    resolvedAt ? `- **发现到解决**：${duration(first, resolvedAt)}（首次报错到${mergedAt ? ' PR 合并' : '关闭事件'}）` : null,
    total > 0 ? `- **AI 花费**：${money(total)}（分诊 ${money(costs.triage)}，修复 ${money(costs.fix)}${costs.learn ? `，学习 ${money(costs.learn)}` : ''}）` : null,
    runs.length > 1 ? `- **修复次数**：${runs.length} 次（${runs.filter(r => r.status === 'failed').length} 次失败）` : null,
    '',
    '## 错误',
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
    run ? `- 验证命令：${[repo?.build_cmd, repo?.lint_cmd, repo?.test_cmd].filter(Boolean).map(c => `\`${c}\``).join('、') || '仓库没有配置，改动未经测试'}${run.status === 'success' ? '，已通过' : ''}` : '- 还没有修复，没有验证',
    repro ? `- 复现：${reproLabel(repro)}。${oneLine(repro.reason)}` : null,
    attack ? `- 对抗测试：${attackLabel(attack)}。${oneLine(attack.reason)}${(attack.findings ?? []).map(f => `\n  - ${oneLine(f)}`).join('')}` : null,
    verdict ? `- AI 审查：${verdict.pass ? '通过' : '未通过'}。${oneLine(verdict.summary)}${verdict.issues.map(i => `\n  - ${oneLine(i)}`).join('')}` : null,
    '',
    '## 预防措施',
    ...(prevention.length ? prevention : ['- （没有记录）']),
    '',
    '## 待跟进',
    ...(followUps.length ? followUps : ['- 无'])
  ].filter(l => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
