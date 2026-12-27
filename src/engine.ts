import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getSetting, sandboxOn } from './db.js'
import { runLog } from './bus.js'
import { L } from './i18n.js'
import * as opencode from './opencode.js'
import * as claude from './claude.js'
import type { ChatHooks } from './chat.js'
import { SANDBOX_NOTE, SandboxError } from './sandbox.js'
import type { AppConfig, EngineName, Repo } from './types.js'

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

// OpenCode 还不能在沙箱里跑。开着沙箱时宁可报错，也不能悄悄在外面跑
const noOpencode = () => new SandboxError(L({
  zh: '沙箱目前只支持 Claude Code。请把编码引擎换成 Claude Code，或关掉沙箱',
  en: 'The sandbox only supports Claude Code for now. Switch the coding engine to Claude Code, or turn the sandbox off'
}))

// repo 决定沙箱用什么镜像和资源，没有对应仓库时传 null。
// keepSession：之后还要续接这个会话，用完由调用方 dropBox 清理
export async function runFix(engine: EngineName, opts: Parameters<typeof opencode.runFix>[0] & { repo: Repo | null; keepSession?: boolean }): Promise<opencode.FixResult> {
  const boxed = sandboxOn()
  if (engine === 'opencode') {
    if (boxed) throw noOpencode()
    return opencode.runFix(opts)
  }
  return claude.runClaude({
    cwd: opts.worktree,
    box: boxed ? { repo: opts.repo, keep: opts.keepSession || !!opts.sessionId } : undefined,
    prompt: boxed && !opts.readOnly && !opts.sessionId ? `${opts.prompt}\n\n${SANDBOX_NOTE()}` : opts.prompt,
    timeoutSec: opts.timeoutSec,
    sessionId: opts.sessionId,
    model: opts.model,
    effort: opts.effort,
    readOnly: opts.readOnly,
    onLog: line => runLog(opts.runId, opts.incidentId, line)
  })
}

export async function testEngine(): Promise<opencode.EngineTestResult> {
  const boxed = sandboxOn()
  if (currentEngine() === 'opencode') return boxed ? { ok: false, error: noOpencode().message } : opencode.testEngine()
  try {
    const dir = join(dataRoot, 'cc-test')
    mkdirSync(dir, { recursive: true })
    const r = await claude.runClaude({ cwd: dir, box: boxed ? { repo: null } : undefined, prompt: L({ zh: '只回复两个字：你好', en: 'Reply with just: hello' }), timeoutSec: 60 })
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
  await claude.runClaude({
    cwd: dir,
    prompt: sessionId ? message : opencode.authorPrompt(opencode.authorGuide(engineLabel('claude'), skillsDir('claude')), message),
    timeoutSec: 0,
    sessionId,
    authoring: true,
    chatId: hooks.chatId,
    shell: getSetting('assistant_shell') !== '0',
    onEvent: hooks.onEvent,
    onSession: sid => hooks.onSession(CLAUDE_SID + sid),
    signal: hooks.signal
  })
}
