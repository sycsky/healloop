import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getSetting } from './db.js'
import { emitHealth, runLog } from './bus.js'
import { tail } from './util.js'
import { toolDetail } from './claude.js'
import { L, lang } from './i18n.js'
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

// 正在跟踪的会话：修复会话的输出写进运行日志，对话会话的输出交给聊天窗口
interface Watch {
  route?: { runId: string; incidentId: string }
  sink?: (e: ChatEvent) => void
  userMsgs: Set<string>
  texts: Map<string, { text: string; logged: number }>
  tools: Map<string, string>
}
const watched = new Map<string, Watch>()

function watch(sid: string, opts: Pick<Watch, 'route' | 'sink'>): Watch {
  const w: Watch = { ...opts, userMsgs: new Set(), texts: new Map(), tools: new Map() }
  watched.set(sid, w)
  return w
}

// 最后一段文字的完整内容常常晚于响应到达，事件流断开时更是什么都收不到，
// 收尾时用最终结果补齐：聊天按 id 覆盖已显示的内容，运行日志只补还没输出的行
function settle(w: Watch, parts: any[] | undefined): void {
  for (const p of parts ?? []) {
    if (p.type === 'text' && typeof p.text === 'string') onText(w, p.id, p.text, true)
    else if (p.type === 'tool') onTool(w, p)
  }
}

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
      command: ['node', join(here, 'mcp-author.js'), '--api', apiBase, '--token', internalToken, '--cwd', join(dataRoot, 'authoring'), '--lang', lang()],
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
      // 签名不含 mcp：其中只有内容语言会变，改语言不应该重启引擎、打断正在跑的修复，下次重启时生效
      sig: JSON.stringify({ ...cfgObj, mcp: undefined }),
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
    throw new Error(L({ zh: `opencode serve 启动超时: ${tail(procLog.join('\n'), 500)}`, en: `opencode serve timed out starting: ${tail(procLog.join('\n'), 500)}` }))
  })().finally(() => { starting = null })
  return starting
}

function chatTool(p: any): ChatEvent {
  const s = p.state?.status
  return {
    type: 'tool', id: p.id, name: p.tool, detail: toolDetail(p.state?.input),
    output: p.state?.output ?? p.state?.error, status: s === 'completed' ? 'done' : s === 'error' ? 'error' : 'running'
  }
}

function onText(w: Watch, id: string, text: string, ended: boolean): void {
  const t = w.texts.get(id) ?? { text: '', logged: 0 }
  t.text = text
  w.texts.set(id, t)
  if (w.sink && text.trim()) w.sink({ type: 'text', id, text })
  if (!w.route) return
  // 运行日志按整行输出，这段文字结束时把最后不满一行的部分也输出
  const upto = ended ? text.length : text.lastIndexOf('\n') + 1
  if (upto <= t.logged) return
  for (const line of text.slice(t.logged, upto).split('\n')) {
    if (line.trim()) runLog(w.route.runId, w.route.incidentId, line)
  }
  t.logged = upto
}

function onTool(w: Watch, p: any): void {
  w.sink?.(chatTool(p))
  const status = p.state?.status ?? 'unknown'
  if (!w.route || w.tools.get(p.id) === status) return
  w.tools.set(p.id, status)
  let line = `[tool] ${p.tool ?? '?'} ${status}`
  if (status === 'completed' && typeof p.state?.output === 'string') line += `\n${tail(p.state.output, 600)}`
  if (status === 'error' && p.state?.error) line += ` ${tail(String(p.state.error), 400)}`
  runLog(w.route.runId, w.route.incidentId, line)
}

function handleEvent(raw: any): void {
  // /global/event 的事件外面包了一层 { directory, payload }
  const evt = raw?.payload ?? raw
  const props = evt?.properties ?? {}
  const w = watched.get(props.sessionID ?? props.part?.sessionID ?? props.info?.sessionID)
  if (!w) return
  switch (evt.type) {
    case 'message.updated':
      // 用户发的内容也会经事件流回放，记下用户消息以便跳过
      if (props.info?.role === 'user') w.userMsgs.add(props.info.id)
      break
    case 'message.part.delta':
      // 新版 opencode 的文字按增量推送，整段文字要等这段结束才发
      if (props.field === 'text' && typeof props.delta === 'string' && !w.userMsgs.has(props.messageID)) {
        onText(w, props.partID, (w.texts.get(props.partID)?.text ?? '') + props.delta, false)
      }
      break
    case 'message.part.updated': {
      const p = props.part
      if (w.userMsgs.has(p.messageID)) break
      if (p.type === 'text' && typeof p.text === 'string') onText(w, p.id, p.text, !!p.time?.end)
      else if (p.type === 'tool') onTool(w, p)
      break
    }
    case 'session.error':
      if (w.route) runLog(w.route.runId, w.route.incidentId, `[session.error] ${tail(JSON.stringify(props.error ?? {}), 400)}`)
      break
    case 'permission.asked':
      // serve 模式下没人能点批准，不回复的话这次工具调用会一直等下去（如访问工作目录外的路径）
      void fetch(`${base()}/permission/${props.id}/reply${raw?.directory ? `?directory=${encodeURIComponent(raw.directory)}` : ''}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          reply: 'reject',
          message: L({
            zh: `无人值守运行，没人能确认「${props.permission}」权限，已自动拒绝。请换一种不需要该权限的做法，例如只在当前工作目录内操作。`,
            en: `This run is unattended and nobody can approve the "${props.permission}" permission, so it was rejected automatically. Find an approach that doesn’t need it, for example by working only inside the current working directory.`
          })
        })
      }).catch(() => {})
      break
  }
}

function startEvents(): void {
  if (eventsStarted) return
  eventsStarted = true
  ;(async () => {
    try {
      // /event 只推送 serve 进程所在目录的事件，而会话都建在工作树和 authoring 目录下，
      // 要用 /global/event 才收得到；旧版 opencode 没有这个接口时退回 /event
      let res = await fetch(`${base()}/global/event`, { headers: headers() })
      if (res.status === 404) res = await fetch(`${base()}/event`, { headers: headers() })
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
    if (!res.ok) {
      const body = tail(await res.text(), 300)
      throw new Error(L({ zh: `创建 opencode 会话失败 HTTP ${res.status}: ${body}`, en: `Couldn’t create an opencode session: HTTP ${res.status}: ${body}` }))
    }
    sessionId = (await res.json() as any).id
  }
  const w = watch(sessionId!, { route: { runId: opts.runId, incidentId: opts.incidentId } })

  const modelSetting = opts.model || getSetting('opencode_model')
  const body: Record<string, unknown> = { parts: [{ type: 'text', text: opts.prompt }] }
  if (modelSetting.includes('/')) {
    const idx = modelSetting.indexOf('/')
    body.model = { providerID: modelSetting.slice(0, idx), modelID: modelSetting.slice(idx + 1) }
  }
  if (opts.effort) body.variant = opts.effort
  // 只读：关掉写文件和执行命令的工具，只留读、搜代码
  if (opts.readOnly) body.tools = { edit: false, write: false, patch: false, multiedit: false, bash: false }
  try {
    const res = await fetch(`${base()}/session/${sessionId}/message?${dirQuery}`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutSec * 1000)
    })
    if (!res.ok) {
      const body = tail(await res.text(), 300)
      throw new Error(L({ zh: `opencode 消息失败 HTTP ${res.status}: ${body}`, en: `opencode message failed: HTTP ${res.status}: ${body}` }))
    }
    const json = await res.json() as any
    settle(w, json.parts)
    if (json.info?.error) {
      const err = json.info.error
      const detail = err?.data?.message ?? err?.message ?? JSON.stringify(err)
      throw new Error(L({ zh: `OpenCode 模型调用失败: ${tail(String(detail), 400)}`, en: `OpenCode model call failed: ${tail(String(detail), 400)}` }))
    }
    const text = (json.parts ?? []).filter((p: any) => p.type === 'text').map((p: any) => p.text).join('\n')
    const cost = Number(json.info?.cost ?? 0)
    const tokens = Number(json.info?.tokens?.input ?? 0) + Number(json.info?.tokens?.output ?? 0)
    return { sessionId: sessionId!, text, cost, tokens }
  } finally {
    watched.delete(sessionId!)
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

    const body: Record<string, unknown> = { parts: [{ type: 'text', text: L({ zh: '只回复两个字：你好', en: 'Reply with just: hello' }) }] }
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
    if (!r.ok) throw new Error(L({ zh: `创建创作会话失败 HTTP ${r.status}`, en: `Couldn’t create the assistant session: HTTP ${r.status}` }))
    sid = (await r.json() as any).id
    first = true
  }
  hooks.onSession(sid!)
  const text = first ? authorPrompt(authorGuide('opencode', '.opencode/skills'), message) : message
  const w = watch(sid!, {
    sink: e => {
      // 用户消息已在事件处理里跳过，这里再防一道回放的提示词
      if (e.type === 'text' && e.text === text) return
      hooks.onEvent(e)
    }
  })
  const stop = () => { void fetch(`${base()}/session/${sid}/abort?${dq}`, { method: 'POST', headers: headers() }).catch(() => {}) }
  hooks.signal.addEventListener('abort', stop, { once: true })
  try {
    const res = await fetch(`${base()}/session/${sid}/message?${dq}`, {
      method: 'POST', headers: headers(),
      // 关掉「允许 AI 助手执行命令」时不给 bash 工具，每条消息单独生效
      body: JSON.stringify({ parts: [{ type: 'text', text }], ...(getSetting('assistant_shell') === '0' ? { tools: { bash: false } } : {}) }),
      signal: hooks.signal
    })
    if (!res.ok) {
      const body = tail(await res.text(), 200)
      throw new Error(L({ zh: `聊天失败 HTTP ${res.status}: ${body}`, en: `Chat failed: HTTP ${res.status}: ${body}` }))
    }
    const j = await res.json() as any
    settle(w, j.parts)
    if (j.info?.error) {
      const e = j.info.error
      throw new Error(tail(String(e?.data?.message ?? e?.message ?? JSON.stringify(e)), 300))
    }
  } finally {
    hooks.signal.removeEventListener('abort', stop)
    watched.delete(sid!)
  }
}
// 助手的说明，会话第一条消息时附在用户请求前面。engineName 和 skills 随编码引擎变（opencode / Claude Code）
export function authorGuide(engineName: string, skills: string): string {
  return L({
    zh: `你是 healloop 运维系统的「技能创作助手」。用户会让你给某个仓库创建调查技能（skill）。
skill = 说明文档(doc) + 脚本(script)，修复时以 ${engineName} 原生技能形式提供给 AI（${skills}/<name>/SKILL.md + script.mjs）。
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

doc 约定（Markdown）：写清用途、何时用、如何运行（node ${skills}/<name>/script.mjs '<JSON参数>'）、参数说明、需要哪些环境变量、示例。

工作流程：理解需求 → list_repos 找目标仓库 → 写 doc 和 script → register_skill 注册 → 用 set_env 设置所需环境变量（凭据可占位）→ test_skill 验证（缺凭据则说明需用户补全）。
用用户提问的语言回答（通常是中文），简洁说明创建了什么技能、需要哪些环境变量。`,
    en: `You are the "skill authoring assistant" of the healloop ops system. Users ask you to create investigation skills for a repository.
A skill = a doc + a script. During fixes it is given to the AI as a ${engineName} native skill (${skills}/<name>/SKILL.md + script.mjs).
You have the devops-author MCP tools:
- list_repos: list repositories (id/name/existing skills/env variable names)
- get_env_keys: list a repository’s existing environment variable names
- set_env: set an environment variable on a repository (put the URLs, keys, index names and other parameters a skill needs here)
- register_skill: register a skill (name/description/doc/script)
- test_skill: run a skill script with arguments to check that it works

Script conventions (Node.js ESM, file name script.mjs):
- Read the repository’s environment variables from .devops-env.json in the working directory: JSON.parse(require('fs').readFileSync('.devops-env.json','utf8'))
- Read the JSON arguments string from process.argv[2]: JSON.parse(process.argv[2] || '{}')
- Print the result to stdout (console.log); exit non-zero on errors
- Scripts should be read-only, robust and mindful of timeouts

Doc conventions (Markdown): say what it is for, when to use it, how to run it (node ${skills}/<name>/script.mjs '<JSON arguments>'), the parameters, which environment variables it needs, and an example.

Workflow: understand the request → find the target repository with list_repos → write the doc and script → register it with register_skill → set the needed environment variables with set_env (credentials can be placeholders) → check it with test_skill (if credentials are missing, say that the user needs to fill them in).
Reply in the language the user writes in. Briefly say which skill you created and which environment variables it needs.`
  })
}

// 会话第一条消息：说明 + 用户请求
export function authorPrompt(guide: string, message: string): string {
  return `${guide}\n\n====\n${L({ zh: '用户请求：', en: 'User request: ' })}${message}`
}
