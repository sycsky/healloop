import { EventEmitter } from 'node:events'
import { now } from './util.js'
import type { Incident } from './types.js'

export const bus = new EventEmitter()
bus.setMaxListeners(200)

export interface RunLogLine { runId: string; incidentId: string; line: string; ts: string }

const buffers = new Map<string, string[]>()
const MAX_LINES = 3000

export function runLog(runId: string, incidentId: string, line: string): void {
  let buf = buffers.get(runId)
  if (!buf) {
    buf = []
    buffers.set(runId, buf)
  }
  buf.push(line)
  if (buf.length > MAX_LINES) buf.splice(0, buf.length - MAX_LINES)
  const entry: RunLogLine = { runId, incidentId, line, ts: now() }
  bus.emit('run-log', entry)
}

export function runLogBuffer(runId: string): string[] {
  return buffers.get(runId) ?? []
}

export function clearRunLog(runId: string): void {
  buffers.delete(runId)
}

export function emitIncident(inc: Incident): void {
  bus.emit('incident', inc)
}

export function emitHealth(): void {
  bus.emit('health', {})
}