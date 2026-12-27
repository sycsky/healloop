import { eventsSince } from './db.js'
import { DIRECT_PUSH_NOTE, type Incident, type Run } from './types.js'

// 最近一次修复的改动有没有进主分支，进去之后同样的报错又来了几次。
// healloop 不知道什么时候部署，只能从合并、推送的时间算起：刚合并就又来的，可能只是还没部署

export interface Landing {
  // merged：PR 合并了；direct：直推主分支；closed：人工关闭的事件，不知道改动有没有合并
  kind: 'merged' | 'direct' | 'closed'
  at: string
  // 主分支上的提交号，平台没给或者不知道时为空
  commit: string
  recurred: number
  last_at: string
  // 最近一次报错记在哪个事件里
  incident_id: string
}

type Audit = { kind: string; detail: string; created_at: string }

// runs 按开始时间倒序，audits 按时间正序
export function landingOf(inc: Incident, runs: Pick<Run, 'started_at'>[], audits: Audit[]): Landing | null {
  const run = runs[0]
  if (!run) return null
  // 重新修复过的，之前那次的合并不算
  const rows = audits.filter(a => a.created_at >= run.started_at)
  const detail = (a: Audit) => JSON.parse(a.detail) as { note?: string; commit?: string }
  const last = (kind: string, ok: (a: Audit) => boolean = () => true) => rows.filter(a => a.kind === kind && ok(a)).pop()

  const merged = last('pr_merged')
  const direct = last('status_pushed', a => detail(a).note === DIRECT_PUSH_NOTE)
  const closed = inc.status === 'resolved' ? last('status_resolved') : undefined
  const hit = merged ?? direct ?? closed
  if (!hit) return null

  // 直推时变基过的，提交号以变基之后的为准
  const pushed = last('rebased') ?? last('change_summary')
  const commit = hit === merged ? detail(hit).commit : hit === direct && pushed ? detail(pushed).commit : ''
  const again = eventsSince(inc.fingerprint, hit.created_at)
  return {
    kind: hit === merged ? 'merged' : hit === direct ? 'direct' : 'closed',
    at: hit.created_at, commit: commit ?? '',
    recurred: again.count, last_at: again.last_at ?? '', incident_id: again.incident_id ?? ''
  }
}
