import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting } from './db.js'
import { runLog } from './bus.js'
import * as opencode from './opencode.js'
import * as claude from './claude.js'
import type { ChatHooks } from './chat.js'
import type { AppConfig, EngineName } from './types.js'

let dataRoot = ''

export function initEngines(cfg: AppConfig, dir: string, api: string): void {
  dataRoot = dir
  opencode.initOpencode(cfg.opencode, dir, api, cfg.internalToken)
  claude.initClaude(cfg.claude?.bin || process.env.CLAUDE_BIN || 'claude', dir, api, cfg.internalToken)
}

export function currentEngine(): EngineName {
  return getSetting('engine') === 'claude' ? 'claude' : 'opencode'
}

export const engineLabel = (e: EngineName) => e === 'claude' ? 'Claude Code' : 'OpenCode'

export const skillsDir = (e: EngineName) => e === 'claude' ? '.claude/skills' : '.opencode/skills'

export function stopEngines(): void {
  opencode.stopOpencode()
  claude.stopClaude()
}

export async function engineStatus(): Promise<{ name: EngineName; running: boolean; port: number; log: string; version?: string; needsLogin?: boolean }> {
  const name = currentEngine()
  return { name, ...(name === 'claude' ? await claude.claudeStatus() : opencode.opencodeStatus()) }
}

export async function restartEngine(): Promise<void> {
  if (currentEngine() === 'claude') {
    // Claude Code 每次调用单独起进程，无常驻服务；这里停掉闲置的 opencode serve 并重新探测
    opencode.stopOpencode()
    await claude.checkClaude()
  } else {
    await opencode.restartOpencode()
  }
}

export async function runFix(engine: EngineName, opts: Parameters<typeof opencode.runFix>[0]): Promise<opencode.FixResult> {
  if (engine === 'opencode') return opencode.runFix(opts)
  return claude.runClaude({
    cwd: opts.worktree,
    prompt: opts.prompt,
    timeoutSec: opts.timeoutSec,
    sessionId: opts.sessionId,
    model: opts.model,
    effort: opts.effort,
    readOnly: opts.readOnly,
    onLog: line => runLog(opts.runId, opts.incidentId, line)
  })
}

export async function testEngine(): Promise<opencode.EngineTestResult> {
  if (currentEngine() === 'opencode') return opencode.testEngine()
  try {
    const dir = join(dataRoot, 'cc-test')
    mkdirSync(dir, { recursive: true })
    const r = await claude.runClaude({ cwd: dir, prompt: '只回复两个字：你好', timeoutSec: 60 })
    return { ok: true, provider: 'claude-code', model: r.model, reply: r.text.trim().slice(0, 80), cost: r.cost }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

const CLAUDE_SID = 'claude:'

// 会话 id 不能跨引擎复用：Claude 会话带前缀存储，引擎切换后自动开新会话
export async function authorChat(message: string, existingSid: string | null | undefined, hooks: ChatHooks): Promise<void> {
  const isClaudeSid = !!existingSid?.startsWith(CLAUDE_SID)
  if (currentEngine() === 'opencode') {
    return opencode.authorChat(message, isClaudeSid ? null : existingSid, hooks)
  }
  const dir = join(dataRoot, 'authoring')
  mkdirSync(dir, { recursive: true })
  const sessionId = isClaudeSid ? existingSid!.slice(CLAUDE_SID.length) : undefined
  const guide = opencode.AUTHOR_GUIDE
    .replace('opencode 原生技能', 'Claude Code 原生技能')
    .replaceAll(skillsDir('opencode'), skillsDir('claude'))
  await claude.runClaude({
    cwd: dir,
    prompt: sessionId ? message : `${guide}\n\n====\n用户请求：${message}`,
    timeoutSec: 0,
    sessionId,
    authoring: true,
    onEvent: hooks.onEvent,
    onSession: sid => hooks.onSession(CLAUDE_SID + sid),
    signal: hooks.signal
  })
}
