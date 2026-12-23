import type { AuditRow, Incident, Run } from '../api.js'
import { t } from '@/i18n'
import { clock } from './time.js'
import { parseJson, prNumber } from './utils.js'

// 把审计记录里的状态切换（status_*、triage_*）还原成六个阶段的耗时和状态。
// 复现和对抗测试发生在修复、验证、审查阶段内部，结论在结果卡片里展示，不单独成为阶段。

export type StageKey = 'receive' | 'triage' | 'fix' | 'verify' | 'review' | 'commit'
export type StageState = 'done' | 'active' | 'queued' | 'paused' | 'stopped' | 'failed' | 'pending' | 'skipped'

export interface Stage {
  key: StageKey
  label: string
  state: StageState
  // 已经结束的那部分耗时；进行中的阶段再加上 now - since
  ms: number
  since?: number
  note: string
}

export interface Pipeline { stages: Stage[]; running: boolean }

const LABEL: Record<StageKey, string> = {
  receive: t('接收@@step'), triage: t('分诊@@step'), fix: t('修复@@step'), verify: t('验证@@step'), review: t('审查@@step'), commit: t('提交@@step')
}
const RUN_STAGES = ['fix', 'verify', 'review', 'commit'] as const
type RunStage = typeof RUN_STAGES[number]
const STAGE_OF: Record<string, RunStage> = {
  status_fixing: 'fix', status_verifying: 'verify', status_reviewing: 'review', status_committing: 'commit'
}
const PAUSES = new Set(['status_waiting', 'status_queued'])
const ENDS = new Set(['status_pr_opened', 'status_pushed', 'status_failed', 'status_escalated', 'status_resolved', 'status_skipped'])
const TRIAGE_OUTCOME: Record<string, string> = {
  triage_queued: t('建议修复'), triage_pending: t('建议修复'), triage_escalated: t('转人工@@outcome'), triage_skipped: t('跳过@@outcome'), triage_notified: t('仅通知')
}
const BUSY = new Set(['preparing', 'fixing', 'verifying', 'reviewing', 'committing'])

const at = (iso: string) => Date.parse(iso)

function commitNote(inc: Incident, audit: AuditRow[]): string {
  if (inc.pr_url) {
    const num = prNumber(inc.pr_url)
    return num ? `PR #${num}` : t('已开 PR')
  }
  if (isDirectPush(audit)) return t('已推主分支')
  return audit.some(a => a.kind === 'status_pushed') ? t('已推分支') : ''
}

// 直推主分支和推到修复分支都记成 pushed，靠状态说明区分（后端写的是「直接推送主分支」）
export function isDirectPush(audit: AuditRow[]): boolean {
  const pushed = [...audit].reverse().find(a => a.kind === 'status_pushed')
  return /主分支|直接推送/.test(parseJson<{ note?: string }>(pushed?.detail)?.note ?? '')
}

// 同一张工单再次发来算新的一轮，之前的结论、改动都不算数了，只看这一轮的记录和运行
export function currentRound(audit: AuditRow[], runs: Run[]): { audit: AuditRow[]; runs: Run[] } {
  const from = audit.map(a => a.kind).lastIndexOf('ticket_round')
  if (from < 0) return { audit, runs }
  const since = at(audit[from].created_at)
  return { audit: audit.slice(from), runs: runs.filter(r => at(r.started_at) >= since) }
}

export function buildPipeline(inc: Incident, fullAudit: AuditRow[], allRuns: Run[]): Pipeline {
  const make = (key: StageKey, state: StageState, ms = 0, note = '', since?: number): Stage =>
    ({ key, label: LABEL[key], state, ms, note, since })
  const stages: Stage[] = []

  const received = fullAudit.find(a => a.kind === 'received')
  const { audit, runs } = currentRound(fullAudit, allRuns)
  const source = parseJson<{ source?: string }>(received?.detail)?.source
  stages.push(make('receive', 'done', 0, source ? t('来自 {source}', { source }) : inc.kind === 'task' ? t('新建需求') : clock(inc.created_at)))

  const outcomeAt = audit.findIndex(a => a.kind in TRIAGE_OUTCOME)
  const outcome = outcomeAt >= 0 ? audit[outcomeAt] : undefined
  const triageStart = audit.slice(0, outcomeAt >= 0 ? outcomeAt : audit.length).reverse().find(a => a.kind === 'triage_start')
  let triage: Stage
  if (outcome) {
    triage = make('triage', 'done', triageStart ? at(outcome.created_at) - at(triageStart.created_at) : 0, TRIAGE_OUTCOME[outcome.kind])
  } else if (inc.status === 'triaging') {
    triage = make('triage', 'active', 0, '', at(triageStart?.created_at ?? inc.updated_at))
  } else if (inc.status === 'received') {
    triage = make('triage', 'queued', 0, t('排队中'))
  } else if (inc.status === 'pending') {
    triage = make('triage', 'paused', 0, t('等你审批'))
  } else {
    triage = make('triage', 'skipped', 0, inc.kind === 'task' ? t('需求不分诊') : t('手动触发'))
  }
  stages.push(triage)

  const run = runs[0]
  if (!run) {
    if (inc.status === 'escalated' && triage.state === 'done') triage.state = 'stopped'
    // 工单分诊完、要改代码的，停在修复前等审批
    const approval = inc.status === 'pending' && outcome?.kind === 'triage_pending'
    for (const k of RUN_STAGES) {
      stages.push(k === 'fix' && approval ? make(k, 'paused', 0, t('等你审批@@stage')) : k === 'fix' && inc.status === 'queued' ? make(k, 'queued', 0, t('排队中')) : make(k, inc.status === 'queued' || inc.status === 'pending' ? 'pending' : 'skipped'))
    }
    return { stages, running: stages.some(s => s.state === 'active') }
  }

  // 最近一次运行：从开始到结束按状态切换切成段，每段的时长记到对应阶段；等人回答、排队的时间不计
  const runStart = at(run.started_at)
  const points = [{ at: runStart, kind: 'status_fixing' }]
  for (const a of audit) {
    const ts = at(a.created_at)
    if (ts >= runStart && (a.kind in STAGE_OF || PAUSES.has(a.kind) || ENDS.has(a.kind))) points.push({ at: ts, kind: a.kind })
  }
  points.sort((a, b) => a.at - b.at)

  const ms: Record<RunStage, number> = { fix: 0, verify: 0, review: 0, commit: 0 }
  const entered = new Set<RunStage>()
  let verifyRounds = 0
  let last: RunStage = 'fix'
  let lastAt = runStart
  let paused = ''
  let end = ''
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (ENDS.has(p.kind)) { end = p.kind; break }
    lastAt = p.at
    const s = STAGE_OF[p.kind]
    if (!s) { paused = p.kind; continue }
    paused = ''
    entered.add(s)
    last = s
    if (s === 'verify' && i > 0) verifyRounds++
    const next = points[i + 1]
    if (next) ms[s] += next.at - p.at
  }

  const success = end === 'status_pr_opened' || end === 'status_pushed' || run.status === 'success'
  let stop: { k: RunStage; state: StageState; note: string; since?: number } | null = null
  if (!success) {
    if (end === 'status_failed') stop = { k: last, state: 'failed', note: t('失败') }
    else if (end === 'status_escalated') stop = { k: last, state: 'stopped', note: t('转人工@@outcome') }
    else if (end) stop = { k: last, state: 'stopped', note: end === 'status_resolved' ? t('已关闭') : t('已跳过') }
    else if (BUSY.has(inc.status)) stop = { k: last, state: 'active', note: '', since: lastAt }
    else if (inc.status === 'waiting' || paused === 'status_waiting') stop = { k: last, state: 'paused', note: t('等你选择') }
    else if (inc.status === 'queued' || paused === 'status_queued') stop = { k: last, state: 'queued', note: t('排队继续') }
    else stop = { k: last, state: 'stopped', note: '' }
  }
  const stopIndex = stop ? RUN_STAGES.indexOf(stop.k) : -1
  const pushedNote = commitNote(inc, audit)

  RUN_STAGES.forEach((k, i) => {
    const note = k === 'verify' && verifyRounds > 1 ? t('{n} 轮', { n: verifyRounds }) : k === 'commit' && success ? pushedNote : ''
    if (stop && k === stop.k) stages.push(make(k, stop.state, ms[k], stop.note || note, stop.since))
    else if (stop && i > stopIndex) stages.push(make(k, 'pending', ms[k], note))
    else if (entered.has(k)) stages.push(make(k, 'done', ms[k], note))
    else stages.push(make(k, success ? 'skipped' : 'pending', 0, success && k === 'review' ? t('未开启') : ''))
  })
  return { stages, running: stages.some(s => s.state === 'active') }
}

export function stageElapsed(s: Stage, now: number): number {
  return s.ms + (s.state === 'active' && s.since ? Math.max(0, now - s.since) : 0)
}
