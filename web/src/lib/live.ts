import { useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { Incident } from '../api.js'

// 实时推送：SSE 事件只负责让对应的查询失效重拉；运行日志按行累积在这里

export type StreamStatus = 'connecting' | 'open' | 'error'

interface LogLine { line: string; at: number }

const MAX_LINES = 3000
let status: StreamStatus = 'connecting'
// incidentId → runId → 行
const logs = new Map<string, Map<string, LogLine[]>>()
const listeners = new Set<() => void>()
let version = 0

const notify = () => {
  version++
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useStreamStatus(): StreamStatus {
  return useSyncExternalStore(subscribe, () => status)
}

// 某个事件在 since（毫秒时间戳）之后通过 SSE 收到的日志行；since 之前的已经包含在详情接口返回的快照里
export function useLiveLines(incidentId: string, since: number): Record<string, string[]> {
  useSyncExternalStore(subscribe, () => version)
  const out: Record<string, string[]> = {}
  for (const [runId, lines] of logs.get(incidentId) ?? []) {
    const fresh = lines.filter(l => l.at > since).map(l => l.line)
    if (fresh.length) out[runId] = fresh
  }
  return out
}

export function connectStream(qc: QueryClient, onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  // 报错合并会连续推很多次，列表和统计攒一下再重拉
  const refreshLists = () => {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      void qc.invalidateQueries({ queryKey: ['incidents'] })
      void qc.invalidateQueries({ queryKey: ['stats'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
      void qc.invalidateQueries({ queryKey: ['repos'] })
      void qc.invalidateQueries({ queryKey: ['sources'] })
      onChange()
    }, 400)
  }
  let dropped = false
  const setStatus = (s: StreamStatus) => {
    // 断线期间可能漏了事件，重连后全部重拉
    if (s === 'open' && dropped) void qc.invalidateQueries()
    dropped = s === 'error' || (dropped && s !== 'open')
    if (s === status) return
    status = s
    notify()
  }

  const es = new EventSource('/api/stream')
  es.onopen = () => setStatus('open')
  // EventSource 会自己重连，这里只记下状态
  es.onerror = () => setStatus('error')
  es.addEventListener('incident', e => {
    const inc = JSON.parse((e as MessageEvent).data) as Incident
    void qc.invalidateQueries({ queryKey: ['incident', inc.id] })
    refreshLists()
  })
  es.addEventListener('health', () => {
    void qc.invalidateQueries({ queryKey: ['health'] })
    void qc.invalidateQueries({ queryKey: ['claude-auth'] })
    refreshLists()
  })
  es.addEventListener('run-log', e => {
    const entry = JSON.parse((e as MessageEvent).data) as { runId: string; incidentId: string; line: string }
    let runs = logs.get(entry.incidentId)
    if (!runs) logs.set(entry.incidentId, runs = new Map())
    let lines = runs.get(entry.runId)
    if (!lines) runs.set(entry.runId, lines = [])
    lines.push({ line: entry.line, at: Date.now() })
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
    notify()
  })
  return () => {
    es.close()
    if (timer) clearTimeout(timer)
  }
}
