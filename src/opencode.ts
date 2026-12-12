import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getSetting } from './db.js'
import { emitHealth, runLog } from './bus.js'
import { tail } from './util.js'
import { toolDetail } from './claude.js'
import type { ChatEvent, ChatHooks } from './chat.js'
import type { AppConfig } from './types.js'

let cfg: AppConfig['opencode']
let dataRoot = ''
let apiBase = ''
let internalToken = ''
let currentSig = ''
let proc: ChildProcess | null = null
let starting: Promise<void> | null = null
let eventsStarted = false
let procLog: string[] = []

const activeSessions = new Map<string, { runId: string; incidentId: string }>()
const chatSinks = new Map<string, (e: ChatEvent) => void>()
const textParts = new Map<string, { len: number; pending: string }>()
const toolState = new Map<string, string>()

export function initOpencode(c: AppConfig['opencode'], dir: string, api: string, token: string): void {
  cfg = c
  dataRoot = dir
  apiBase = api
  internalToken = token
}

function mcpConfig(): Record<string, unknown> {
  const here = dirname(fileURLToPath(import.meta.url))
  return {
    'devops-author': {
      type: 'local',
      command: ['node', join(here, 'mcp-author.js'), '--api', apiBase, '--token', internalToken, '--cwd', join(dataRoot, 'authoring')],
      enabled: true
    }
  }
}

export function opencodeStatus(): { running: boolean; port: number; log: string } {
  return { running: !!proc && proc.exitCode === null, port: cfg?.port ?? 0, log: procLog.join('\n') }
}

export function stopOpencode(): void {
  if (!proc || proc.exitCode !== null) return
  const pid = proc.pid
  if (process.platform === 'win32' && pid) {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true })
  } else {
    proc.kill('SIGTERM')
  }
  proc = null
}

export async function restartOpencode(): Promise<void> {
  stopOpencode()
  await waitPortFree()
  await ensureRunning()
}

function headers(): Record<string, string> {
  return {
    authorization: 'Basic ' + Buffer.from(`opencode:${cfg.password}`).toString('base64'),
    'content-type': 'application/json'
  }
}

const base = () => `http://127.0.0.1:${cfg.port}`

async function healthy(): Promise<boolean> {
  try {
    const res = await fetch(`${base()}/global/health`, { headers: headers(), signal: AbortSignal.timeout(2000) })
    return res.ok
  } catch {
    return false
  }
}

const PERMISSION = {
  edit: 'allow',
  bash: {
    '*': 'allow',
    'git push*': 'deny', 'git commit*': 'deny', 'git reset*': 'deny',
    'git checkout*': 'deny', 'git switch*': 'deny', 'git restore*': 'deny',
    'git clean*': 'deny', 'git rm*': 'deny', 'git init*': 'deny',
    'git rebase*': 'deny', 'git merge*': 'deny', 'git cherry-pick*': 'deny',
    'git update-ref*': 'deny', 'git symbolic-ref*': 'deny', 'git stash*': 'deny',
    'git branch*': 'deny', 'git tag*': 'deny'
  },
  webfetch: 'deny'
}

function engineConfig(): { sig: string; env: Record<string, string> } {
  if (getSetting('oc_mode') === 'isolated') {
    const provider = getSetting('oc_provider') || 'openrouter'
    const baseURL = getSetting('oc_base_url')
    const apiKey = getSetting('oc_api_key')
    const model = getSetting('oc_model')
    const npm = getSetting('oc_npm') || '@ai-sdk/openai-compatible'
    const cfgObj = {
      model: `${provider}/${model}`,
      provider: {
        [provider]: { npm, name: provider, options: { baseURL, apiKey }, models: { [model]: { name: model } } }
      },
      permission: PERMISSION,
      mcp: mcpConfig()
    }
    const confDir = join(dataRoot, 'oc-config')
    const dataDir = join(dataRoot, 'oc-data')
    mkdirSync(confDir, { recursive: true })
    mkdirSync(dataDir, { recursive: true })
    const configFile = join(confDir, 'opencode.json')
    writeFileSync(configFile, JSON.stringify(cfgObj, null, 2))
    return {
      sig: JSON.stringify(cfgObj),
      env: { XDG_CONFIG_HOME: confDir, OPENCODE_DATA_DIR: dataDir, OPENCODE_CONFIG: configFile }
    }
  }
  return { sig: 'global', env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: PERMISSION, mcp: mcpConfig() }) } }
}

async function waitPortFree(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if (!(await healthy())) return
    await new Promise(r => setTimeout(r, 300))
  }
}

export async function ensureRunning(): Promise<void> {
  const { sig, env } = engineConfig()
  if (proc && proc.exitCode === null && await healthy()) {
    if (sig === currentSig) return
    stopOpencode()
    await waitPortFree()
  }
  if (starting) return starting
  starting = (async () => {
    currentSig = sig
    procLog = []
    const args = ['serve', '--port', String(cfg.port), '--hostname', '127.0.0.1']
    const useShell = process.platform === 'win32' && !cfg.bin.toLowerCase().endsWith('.exe')
    proc = spawn(cfg.bin, args, {
      env: { ...process.env, OPENCODE_SERVER_PASSWORD: cfg.password, ...env },
      windowsHide: true,
      shell: useShell,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const capture = (d: Buffer) => {
      procLog.push(d.toString())
      if (procLog.length > 40) procLog.splice(0, procLog.length - 40)
    }
    proc.stdout?.on('data', capture)
    proc.stderr?.on('data', capture)
    proc.on('exit', () => { proc = null; eventsStarted = false; emitHealth() })
    proc.on('error', (e) => { procLog.push(String(e)); proc = null; emitHealth() })

    for (let i = 0; i < 60; i++) {
      if (await healthy()) {
        emitHealth()
        startEvents()
        return
      }
      await new Promise(r => setTimeout(r, 500))
    }
    throw new Error(`opencode serve 启动超时: ${tail(procLog.join('\n'), 500)}`)
  })().finally(() => { starting = null })
  return starting
}

function handleEvent(evt: any): void {
  if (evt?.type === 'message.part.updated') {
    const p = evt.properties?.part
    const sink = p?.sessionID ? chatSinks.get(p.sessionID) : undefined
    if (sink) {
      if (p.type === 'text' && p.text?.trim()) sink({ type: 'text', id: p.id, text: p.text })
      else if (p.type === 'tool') {
        const s = p.state?.status
        sink({ type: 'tool', id: p.id, name: p.tool, detail: toolDetail(p.state?.input), output: p.state?.output ?? p.state?.error, status: s === 'completed' ? 'done' : s === 'error' ? 'error' : 'running' })
      }
      return
    }
    const route = p?.sessionID ? activeSessions.get(p.sessionID) : undefined
    if (!route || !p) return
    if (p.type === 'text' && typeof p.text === 'string') {
      const prev = textParts.get(p.id) ?? { len: 0, pending: '' }
      const delta = p.text.slice(prev.len)
      let pending = prev.pending + delta
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim()) runLog(route.runId, route.incidentId, line)
      }
      textParts.set(p.id, { len: p.text.length, pending })
    } else if (p.type === 'tool') {
      const status = p.state?.status ?? 'unknown'
      const key = `${p.id}:${status}`
      if (toolState.get(p.id) !== status) {
        toolState.set(p.id, status)
        let line = `[tool] ${p.tool ?? '?'} ${status}`
        if (status === 'completed' && typeof p.state?.output === 'string') {
          line += `\n${tail(p.state.output, 600)}`
        }
        if (status === 'error' && p.state?.error) line += ` ${tail(String(p.state.error), 400)}`
        runLog(route.runId, route.incidentId, line)
      }
      void key
    }
  } else if (evt?.type === 'session.error') {
    const sid = evt.properties?.sessionID
    const route = sid ? activeSessions.get(sid) : undefined
    if (route) runLog(route.runId, route.incidentId, `[session.error] ${tail(JSON.stringify(evt.properties?.error ?? {}), 400)}`)
  }
}

function startEvents(): void {
  if (eventsStarted) return
  eventsStarted = true
  ;(async () => {
    try {
      const res = await fetch(`${base()}/event`, { headers: headers() })
      if (!res.ok || !res.body) throw new Error(`event stream HTTP ${res.status}`)
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const blocks = buf.split('\n\n')
        buf = blocks.pop() ?? ''
        for (const block of blocks) {
          const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('')
          if (!data) continue
          try { handleEvent(JSON.parse(data)) } catch { /* ignore malformed */ }
        }
      }
    } catch { /* connection dropped */ }
    eventsStarted = false
    if (proc && proc.exitCode === null) setTimeout(startEvents, 2000)
  })()
}

export interface FixResult { sessionId: string; text: string; cost: number; tokens: number }

export async function runFix(opts: {
  worktree: string
  prompt: string
  runId: string
  incidentId: string
  timeoutSec: number
  sessionId?: string
  title?: string
  model?: string
  // 思考强度，对应 OpenCode 的 variant（各模型支持的档位不同，如 low/medium/high/xhigh/max）
  effort?: string
  readOnly?: boolean
}): Promise<FixResult> {
  await ensureRunning()
  const dirQuery = `directory=${encodeURIComponent(opts.worktree)}`
  let sessionId = opts.sessionId
  if (!sessionId) {
    const res = await fetch(`${base()}/session?${dirQuery}`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ title: opts.title ?? 'autofix' })
    })
    if (!res.ok) throw new Error(`创建 opencode 会话失败 HTTP ${res.status}: ${tail(await res.text(), 300)}`)
    sessionId = (await res.json() as any).id
  }
  activeSessions.set(sessionId!, { runId: opts.runId, incidentId: opts.incidentId })

  const modelSetting = opts.model || getSetting('opencode_model')
  const body: Record<string, unknown> = { parts: [{ type: 'text', text: opts.prompt }] }
  if (modelSetting.includes('/')) {
    const idx = modelSetting.indexOf('/')
    body.model = { providerID: modelSetting.slice(0, idx), modelID: modelSetting.slice(idx + 1) }
  }
  if (opts.effort) body.variant = opts.effort
  try {
    const res = await fetch(`${base()}/session/${sessionId}/message?${dirQuery}`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutSec * 1000)
    })
    if (!res.ok) throw new Error(`opencode 消息失败 HTTP ${res.status}: ${tail(await res.text(), 300)}`)
    const json = await res.json() as any
    if (json.info?.error) {
      const err = json.info.error
      const detail = err?.data?.message ?? err?.message ?? JSON.stringify(err)
      throw new Error(`OpenCode 模型调用失败: ${tail(String(detail), 400)}`)
    }
    const text = (json.parts ?? []).filter((p: any) => p.type === 'text').map((p: any) => p.text).join('\n')
    const cost = Number(json.info?.cost ?? 0)
    const tokens = Number(json.info?.tokens?.input ?? 0) + Number(json.info?.tokens?.output ?? 0)
    return { sessionId: sessionId!, text, cost, tokens }
  } finally {
    activeSessions.delete(sessionId!)
  }
}

export interface EngineTestResult {
  ok: boolean
  provider?: string
  model?: string
  reply?: string
  cost?: number
  error?: string
}

export async function testEngine(): Promise<EngineTestResult> {
  try {
    await ensureRunning()
    const dir = join(dataRoot, 'oc-test')
    mkdirSync(dir, { recursive: true })
    const dirQuery = `directory=${encodeURIComponent(dir)}`
    const sres = await fetch(`${base()}/session?${dirQuery}`, {
      method: 'POST', headers: headers(), body: JSON.stringify({ title: 'engine-test' })
    })
    if (!sres.ok) return { ok: false, error: `创建会话失败 HTTP ${sres.status}: ${tail(await sres.text(), 200)}` }
    const sid = (await sres.json() as any).id

    const body: Record<string, unknown> = { parts: [{ type: 'text', text: '只回复两个字：你好' }] }
    const modelSetting = getSetting('opencode_model')
    if (modelSetting.includes('/')) {
      const idx = modelSetting.indexOf('/')
      body.model = { providerID: modelSetting.slice(0, idx), modelID: modelSetting.slice(idx + 1) }
    }
    const mres = await fetch(`${base()}/session/${sid}/message?${dirQuery}`, {
      method: 'POST', headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(45_000)
    })
    if (!mres.ok) return { ok: false, error: `HTTP ${mres.status}: ${tail(await mres.text(), 200)}` }
    const j = await mres.json() as any
    const provider = j.info?.providerID
    const model = j.info?.modelID
    if (j.info?.error) {
      const e = j.info.error
      return { ok: false, provider, model, error: tail(String(e?.data?.message ?? e?.message ?? JSON.stringify(e)), 300) }
    }
    const reply = (j.parts ?? []).filter((p: any) => p.type === 'text').map((p: any) => p.text).join('').trim()
    return { ok: true, provider, model, reply: reply.slice(0, 80), cost: Number(j.info?.cost ?? 0) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function authorChat(message: string, existingSid: string | null | undefined, hooks: ChatHooks): Promise<void> {
  await ensureRunning()
  const dir = join(dataRoot, 'authoring')
  mkdirSync(dir, { recursive: true })
  const dq = `directory=${encodeURIComponent(dir)}`
  let sid = existingSid || null
  let first = false
  if (!sid) {
    const r = await fetch(`${base()}/session?${dq}`, { method: 'POST', headers: headers(), body: JSON.stringify({ title: 'tool-author' }) })
    if (!r.ok) throw new Error(`创建创作会话失败 HTTP ${r.status}`)
    sid = (await r.json() as any).id
    first = true
  }
  hooks.onSession(sid!)
  const text = first ? `${AUTHOR_GUIDE}\n\n====\n用户请求：${message}` : message
  let streamed = false
  chatSinks.set(sid!, e => {
    // 事件流也会回放用户自己发的内容
    if (e.type === 'text' && e.text === text) return
    streamed = true
    hooks.onEvent(e)
  })
  const stop = () => { void fetch(`${base()}/session/${sid}/abort?${dq}`, { method: 'POST', headers: headers() }).catch(() => {}) }
  hooks.signal.addEventListener('abort', stop, { once: true })
  try {
    const res = await fetch(`${base()}/session/${sid}/message?${dq}`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ parts: [{ type: 'text', text }] }),
      signal: hooks.signal
    })
    if (!res.ok) throw new Error(`聊天失败 HTTP ${res.status}: ${tail(await res.text(), 200)}`)
    const j = await res.json() as any
    if (j.info?.error) {
      const e = j.info.error
      throw new Error(tail(String(e?.data?.message ?? e?.message ?? JSON.stringify(e)), 300))
    }
    // 事件流没连上时退回用最终结果
    if (!streamed) {
      for (const p of j.parts ?? []) {
        if (p.type === 'text' && p.text?.trim()) hooks.onEvent({ type: 'text', id: p.id, text: p.text })
        else if (p.type === 'tool') hooks.onEvent({ type: 'tool', id: p.id, name: p.tool, detail: toolDetail(p.state?.input), output: p.state?.output, status: 'done' })
      }
    }
  } finally {
    hooks.signal.removeEventListener('abort', stop)
    chatSinks.delete(sid!)
  }
}
export const AUTHOR_GUIDE = `你是 healloop 运维系统的「技能创作助手」。用户会让你给某个仓库创建调查技能（skill）。
skill = 说明文档(doc) + 脚本(script)，修复时以 opencode 原生技能形式提供给 AI（.opencode/skills/<name>/SKILL.md + script.mjs）。
你拥有 devops-author MCP 工具集：
- list_repos：列出仓库（id/name/已有技能/env变量名）
- get_env_keys：查某仓库已有的环境变量名
- set_env：给仓库设置环境变量（技能所需的 URL/key/索引等参数都放这里）
- register_skill：注册技能（name/description/doc/script）
- test_skill：用参数试跑技能脚本验证

脚本约定（Node.js ESM，文件名 script.mjs）：
- 从当前工作目录的 .devops-env.json 读取仓库环境变量：JSON.parse(require('fs').readFileSync('.devops-env.json','utf8'))
- 从 process.argv[2] 读取 JSON 参数字符串：JSON.parse(process.argv[2] || '{}')
- 把结果打印到 stdout（console.log），出错非零退出
- 脚本应只读、健壮、有超时意识

doc 约定（Markdown）：写清用途、何时用、如何运行（node .opencode/skills/<name>/script.mjs '<JSON参数>'）、参数说明、需要哪些环境变量、示例。

工作流程：理解需求 → list_repos 找目标仓库 → 写 doc 和 script → register_skill 注册 → 用 set_env 设置所需环境变量（凭据可占位）→ test_skill 验证（缺凭据则说明需用户补全）。
回答用中文，简洁说明创建了什么技能、需要哪些环境变量。`