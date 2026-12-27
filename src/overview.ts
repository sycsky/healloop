import { auditForIncident, clicksForTicket, costToday, countAttention, db, getQuestion, getSetting, queryIncidents, recentDelivered, ticketForIncident, type IncidentListItem } from './db.js'
import { landingOf, type Landing } from './landing.js'
import { ACTIVE_STATUSES, SELFTEST_REPO_ID } from './types.js'
import type { Incident } from './types.js'

// 概览页：近 N 天的处理结果趋势、几个关键指标，以及现在要人处理、正在跑和最近交付的事件。
// 天按看页面的人所在时区切分（tz 是 UTC 偏移的分钟数）；链路自检的事件不计入统计。

export type Outcome = 'fixed' | 'active' | 'attention' | 'failed' | 'skipped'

export interface DayOutcomes { date: string; fixed: number; active: number; attention: number; failed: number; skipped: number }

export interface PeriodStats {
  // 这段时间新建的事件
  created: number
  // 开出过 PR 或推送过修复的
  fixed: number
  // 需要修的：修好的 + 转人工 / 等人回答 + 失败；跳过、仅通知、手动关闭的不算
  needFix: number
  // 从收到报错到第一次开出 PR 或推送的用时中位数
  medianFixMs: number | null
  cost: number
}

export interface Overview {
  days: number
  series: DayOutcomes[]
  current: PeriodStats
  // 数据还没覆盖完整的上一段时间（刚装不久）时为 null，界面上就不比较
  previous: PeriodStats | null
  today: { cost: number; budget: number }
  attention: { incident: IncidentListItem; reason: string }[]
  attentionTotal: number
  waiting: number
  active: { incident: IncidentListItem; since: string }[]
  running: number
  maxConcurrent: number
  // 最近交付的改动：at 是开出 PR 或推送的时间；landed 是进了主分支还是人工关闭的，还没有时为空
  recent: { incident: IncidentListItem; at: string; landed: Landing['kind'] | null; recurred: number }[]
  // 等着合并的 PR 和分支
  toMerge: number
  config: { repro: boolean; attack: boolean; review: boolean; mergeWebhook: boolean }
}

const DAY = 86_400_000
const ACTIVE = new Set(['received', 'triaging', 'queued', ...ACTIVE_STATUSES])

function outcomeOf(status: string, fixedAt: string | null): Outcome {
  if (fixedAt || status === 'pr_opened' || status === 'pushed') return 'fixed'
  if (ACTIVE.has(status)) return 'active'
  if (status === 'pending' || status === 'escalated' || status === 'waiting') return 'attention'
  if (status === 'failed') return 'failed'
  return 'skipped'
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// 事件停下来的原因：等人回答的给出问题，工单等人点按钮的给出按钮情况，其余取最近一条状态说明
function reasonOf(inc: Incident): string {
  const ticket = ticketForIncident(inc.id)
  if (ticket?.state === 'undelivered') return `回调没有送达：${clicksForTicket(ticket.id)[0]?.error ?? ''}`.slice(0, 200)
  if (ticket?.state === 'confirm' || ticket?.state === 'choose') return (ticket.pick?.why ?? '').slice(0, 200)
  if (inc.status === 'waiting') {
    const q = getQuestion(inc.id)
    if (q && q.answer == null) return `AI 在问：${q.question}`
  }
  const row = db.prepare(`SELECT detail FROM audit WHERE incident_id = ? AND kind IN (?, ?)
    ORDER BY created_at DESC LIMIT 1`).get(inc.id, `status_${inc.status}`, `triage_${inc.status}`) as { detail: string } | undefined
  try {
    const d = JSON.parse(row?.detail ?? '{}') as { note?: string; reason?: string }
    return (d.note || d.reason || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  } catch {
    return ''
  }
}

export function buildOverview(days: number, tzMinutes: number): Overview {
  const offset = tzMinutes * 60_000
  // 本地今天零点对应的 UTC 时刻
  const localNow = Date.now() + offset
  const todayStart = Math.floor(localNow / DAY) * DAY - offset
  const start = todayStart - (days - 1) * DAY
  const prevStart = start - days * DAY
  const localDate = (ms: number) => new Date(ms + offset).toISOString().slice(0, 10)

  const series: DayOutcomes[] = Array.from({ length: days }, (_, i) => ({
    date: localDate(start + i * DAY), fixed: 0, active: 0, attention: 0, failed: 0, skipped: 0
  }))
  const blank = (): PeriodStats & { fixMs: number[] } => ({ created: 0, fixed: 0, needFix: 0, medianFixMs: null, cost: 0, fixMs: [] })
  const cur = blank()
  const prev = blank()

  const rows = db.prepare(`SELECT i.created_at, i.status,
      (SELECT MIN(a.created_at) FROM audit a WHERE a.incident_id = i.id AND a.kind IN ('status_pr_opened', 'status_pushed')) AS fixed_at
    FROM incidents i WHERE i.repo_id IS NOT ? AND i.kind = 'error' AND i.created_at >= ?`)
    .all(SELFTEST_REPO_ID, new Date(prevStart).toISOString()) as { created_at: string; status: string; fixed_at: string | null }[]
  for (const r of rows) {
    const at = Date.parse(r.created_at)
    const p = at >= start ? cur : prev
    const outcome = outcomeOf(r.status, r.fixed_at)
    p.created++
    if (outcome === 'fixed') {
      p.fixed++
      if (r.fixed_at) p.fixMs.push(Date.parse(r.fixed_at) - at)
    }
    if (outcome === 'fixed' || outcome === 'attention' || outcome === 'failed') p.needFix++
    if (p === cur) {
      const day = series[Math.floor((at - start) / DAY)]
      if (day) day[outcome]++
    }
  }

  // 花费：修复运行 + 编码引擎分诊 + 学习规范 + 给工单选按钮，和预算统计的口径一致（自检也真实花钱，计入）
  const costs = [
    ...db.prepare('SELECT started_at AS at, cost FROM runs WHERE started_at >= ?').all(new Date(prevStart).toISOString()),
    ...db.prepare(`SELECT created_at AS at, COALESCE(json_extract(detail, '$.cost'), 0) AS cost FROM audit
      WHERE kind IN ('triage_log', 'learn', 'ticket_ask') AND created_at >= ?`).all(new Date(prevStart).toISOString())
  ] as { at: string; cost: number }[]
  for (const c of costs) (Date.parse(c.at) >= start ? cur : prev).cost += Number(c.cost) || 0

  const finish = ({ fixMs, ...p }: ReturnType<typeof blank>): PeriodStats => ({ ...p, medianFixMs: median(fixMs) })
  // 从第一个仓库或第一个事件算起，看数据能不能覆盖整个上一段
  const watchStart = (db.prepare(`SELECT MIN(t) AS t FROM (
      SELECT MIN(created_at) AS t FROM repos WHERE id != ?
      UNION ALL SELECT MIN(created_at) FROM incidents WHERE repo_id IS NOT ?)`)
    .get(SELFTEST_REPO_ID, SELFTEST_REPO_ID) as { t: string | null }).t
  const comparable = watchStart != null && Date.parse(watchStart) <= prevStart

  const notSelftest = (i: Incident) => i.repo_id !== SELFTEST_REPO_ID
  const count = (where: string) => (db.prepare(`SELECT COUNT(*) AS c FROM incidents WHERE repo_id IS NOT ? AND ${where}`)
    .get(SELFTEST_REPO_ID) as { c: number }).c
  // 等人回答的排最前，其余按最近更新
  const attention = queryIncidents({ q: '', service: '', repo: '' }, 'attention', 50, 0).items
    .filter(notSelftest)
    .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting'))
    .slice(0, 5)
    .map(incident => ({ incident, reason: reasonOf(incident) }))

  const { items: activeItems, counts } = queryIncidents({ q: '', service: '', repo: '' }, 'active', 20, 0)
  const sinceStmt = db.prepare('SELECT started_at FROM runs WHERE incident_id = ? ORDER BY started_at DESC LIMIT 1')
  const active = activeItems.map(i => ({
    incident: i,
    since: (sinceStmt.get(i.id) as { started_at: string } | undefined)?.started_at ?? i.created_at
  }))

  const recent = recentDelivered(10).map(({ incident, at, run_at }) => {
    const landing = landingOf(incident, run_at ? [{ started_at: run_at }] : [], auditForIncident(incident.id))
    // 需求、工单和 Issue 没有「同样的报错」，和事件详情的交付结论口径一致
    const plain = incident.kind !== 'task' && !incident.ticket && !incident.issue_url
    return { incident, at, landed: landing?.kind ?? null, recurred: plain ? landing?.recurred ?? 0 : 0 }
  })

  return {
    days,
    series,
    current: finish(cur),
    previous: comparable ? finish(prev) : null,
    // 预算按 costToday（UTC 日）卡，这里和它保持一致
    today: { cost: costToday(), budget: Number(getSetting('daily_cost_budget')) || 0 },
    attention,
    attentionTotal: countAttention(),
    waiting: count(`status = 'waiting'`),
    active,
    running: activeItems.filter(i => (ACTIVE_STATUSES as string[]).includes(i.status)).length,
    maxConcurrent: Math.max(1, Number(getSetting('max_concurrent')) || 2),
    recent,
    toMerge: counts.review ?? 0,
    config: {
      repro: getSetting('repro_enabled') === '1',
      attack: getSetting('attack_enabled') === '1',
      review: getSetting('review_enabled') === '1',
      mergeWebhook: !!getSetting('github_webhook_secret')
    }
  }
}
