import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { getSetting } from './db.js'
import type { Upstream } from './gateway.js'
import { L, lang } from './i18n.js'
import { locate } from './installer.js'
import { bus, emitHealth } from './bus.js'
import type { ChatEvent } from './chat.js'
import { BIN, dropBox, GATEWAY_URL, isElf, launch, SandboxError, SESSION, sessionDir, type Box } from './sandbox.js'
import { runSkill } from './skills.js'
import type { Repo } from './types.js'
import { exec, tail } from './util.js'

let configuredBin = 'claude'
let dataRoot = ''
let apiBase = ''
let internalToken = ''
let version = ''
let lastError = ''

export interface ClaudeAuth {
  loggedIn: boolean
  method: string
  email: string
  plan: string
  expiresAt: string | null
  // 凭据来自环境变量时填变量名，此时网页登录不会生效
  envCredential: string
  configDir: string
}

// null 表示读不到登录状态（未安装，或版本太旧没有 claude auth 命令）
let auth: ClaudeAuth | null = null
// 最近一次调用因登录失效而失败的原因，调用成功或重新登录后清空
let authError = ''
const AUTH_FAILURE = /please run \/login|authentication_error|failed to authenticate|oauth token (has expired|revoked)|invalid api key|not logged in/i

const children = new Set<ChildProcess>()
// 续接会话时 total_cost_usd 是整个会话的累计值，记录上次的值以便返回本次增量
const sessionCost = new Map<string, number>()

export function initClaude(bin: string, dir: string, api: string, token: string): void {
  configuredBin = bin
  dataRoot = dir
  apiBase = api
  internalToken = token
}

// Windows 上 npm 安装的是 claude.cmd，经 cmd.exe 启动会破坏参数引号，这里直接定位 claude.exe
function resolveBin(): string {
  const { bin } = locate('claude', configuredBin)
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)) {
    const exe = join(dirname(bin), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
    if (existsSync(exe)) return exe
  }
  return bin || configuredBin
}

const NOT_INSTALLED = () => L({
  zh: '服务器上没有 Claude Code。在「设置 → 编码引擎」里点「安装 Claude Code」就能装好',
  en: 'Claude Code isn’t installed on this server. Go to Settings → Coding engine and click “Install Claude Code”'
})

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  // 本服务若是从某个 Claude Code 会话里启动的，不让子进程继承该会话的标记
  delete env.CLAUDECODE
  delete env.CLAUDE_CODE_ENTRYPOINT
  // healloop 装的那份由 healloop 更新
  if (locate('claude', configuredBin).managed) env.DISABLE_AUTOUPDATER = '1'
  if (getSetting('cc_mode') === 'isolated') {
    const configDir = join(dataRoot, 'cc-data')
    mkdirSync(configDir, { recursive: true })
    env.CLAUDE_CONFIG_DIR = configDir
    delete env.ANTHROPIC_API_KEY
    delete env.ANTHROPIC_AUTH_TOKEN
    delete env.ANTHROPIC_BASE_URL
    delete env.CLAUDE_CODE_OAUTH_TOKEN
    const baseURL = getSetting('cc_base_url')
    const apiKey = getSetting('cc_api_key')
    if (baseURL) {
      env.ANTHROPIC_BASE_URL = baseURL
      env.ANTHROPIC_AUTH_TOKEN = apiKey
    } else {
      env.ANTHROPIC_API_KEY = apiKey
    }
  }
  return env
}

// ---------- 沙箱里的 Claude Code

// 会影响模型选择和请求方式、又不含凭据的环境变量，照样带进容器
const PASS_ENV = /^(ANTHROPIC_(MODEL|SMALL_FAST_MODEL|DEFAULT_\w+_MODEL|BETAS)|CLAUDE_CODE_(MAX_OUTPUT_TOKENS|EFFORT_LEVEL|SUBAGENT_MODEL|DISABLE_EXPERIMENTAL_BETAS)|MAX_THINKING_TOKENS|API_TIMEOUT_MS|DISABLE_PROMPT_CACHING\w*)$/

// 用户在 ~/.claude/settings.json 的 env 里配的中转地址和密钥，不进沙箱时由 claude 自己读
function userEnv(): Record<string, string> {
  try {
    const file = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json')
    const env = (JSON.parse(readFileSync(file, 'utf8')) as { env?: Record<string, unknown> }).env ?? {}
    return Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)]))
  } catch {
    return {}
  }
}

// 真正的凭据留在 healloop 这边，由网关转发时加上；容器里只放一个同类型的假凭据，让 claude 按对应方式发请求
export function sandboxModel(): { upstream: Upstream; env: Record<string, string> } {
  const isolated = getSetting('cc_mode') === 'isolated'
  const env: Record<string, string | undefined> = isolated ? { ...process.env } : { ...process.env, ...userEnv() }
  const key = getSetting('cc_api_key')
  let baseUrl = env.ANTHROPIC_BASE_URL
  let bearer = env.ANTHROPIC_AUTH_TOKEN
  let apiKey = env.ANTHROPIC_API_KEY
  let oauth = getSetting('cc_oauth_token') || env.CLAUDE_CODE_OAUTH_TOKEN
  if (isolated) {
    baseUrl = getSetting('cc_base_url')
    bearer = baseUrl ? key : ''
    apiKey = baseUrl ? '' : key
    oauth = ''
    if (!key) throw new SandboxError(L({ zh: 'Claude Code 还没有填 API Key，沙箱里无法调用模型', en: 'Claude Code has no API key yet, so the sandbox can’t call the model' }))
  } else if (['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'].some(k => env[k] && env[k] !== '0' && env[k] !== 'false')) {
    throw new SandboxError(L({ zh: '沙箱暂不支持通过 Bedrock、Vertex 或 Foundry 调用 Claude', en: 'The sandbox doesn’t support calling Claude through Bedrock, Vertex or Foundry yet' }))
  }
  const pass = Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => PASS_ENV.test(e[0]) && !!e[1]))
  const base = new URL(baseUrl || 'https://api.anthropic.com')
  const extra: Record<string, string> = {}
  if (!isolated) {
    for (const line of (env.ANTHROPIC_CUSTOM_HEADERS ?? '').split('\n')) {
      const i = line.indexOf(':')
      if (i > 0) extra[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim()
    }
  }
  const via = (headers: Record<string, string>, fake: Record<string, string>) => ({ upstream: { base, headers: { ...extra, ...headers } }, env: { ...pass, ...fake } })
  // 在 healloop 里专门填的令牌优先，其余和 claude 自己的先后顺序一致
  if (getSetting('cc_oauth_token') && !isolated) return via({ authorization: `Bearer ${oauth}` }, { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-healloop-sandbox' })
  if (bearer) return via({ authorization: `Bearer ${bearer}` }, { ANTHROPIC_AUTH_TOKEN: 'healloop-sandbox' })
  if (apiKey) return via({ 'x-api-key': apiKey }, { ANTHROPIC_API_KEY: 'sk-ant-healloop-sandbox' })
  if (oauth) return via({ authorization: `Bearer ${oauth}` }, { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-healloop-sandbox' })
  // healloop 装的那份不在 PATH 里，要写全路径
  const { bin, managed } = locate('claude', configuredBin)
  const cli = managed ? bin : 'claude'
  throw new SandboxError(L({
    zh: `网页登录的 Claude 凭据进不了沙箱。请在服务器上运行 ${cli} setup-token，把生成的令牌填到设置的「沙箱」里；或者改用 API Key`,
    en: `A Claude web login can’t be used in the sandbox. Run ${cli} setup-token on the server and paste the token into Settings → Sandbox, or use an API key instead`
  }))
}

// 挂进容器的 claude 必须是原生的 Linux 可执行文件
export function sandboxBin(): string {
  const { bin } = locate('claude', configuredBin)
  if (!bin) throw new SandboxError(NOT_INSTALLED())
  const real = realpathSync(bin)
  if (!isElf(real)) {
    throw new SandboxError(L({
      zh: '沙箱需要原生安装的 Claude Code，这台服务器上装的是旧的 npm 脚本版。请升级 Claude Code',
      en: 'The sandbox needs the native build of Claude Code, but this server has the older npm script version. Please upgrade Claude Code'
    }))
  }
  return real
}

async function launchClaude(args: string[], sessionId: string, opts: { cwd: string; readOnly?: boolean; onLog?: (line: string) => void }, box: ClaudeBox): Promise<Box> {
  const { upstream, env } = sandboxModel()
  const bin = sandboxBin()
  const { repo } = box
  return launch({
    repo, cwd: opts.cwd, mode: opts.readOnly || !repo ? 'read' : 'edit', stdin: true, model: upstream, log: opts.onLog,
    argv: [`${BIN}/claude`, ...args],
    mounts: [{ src: bin, dst: `${BIN}/claude` }],
    session: box.keep ? sessionDir(sessionId) : '',
    env: { ...env, CLAUDE_CONFIG_DIR: SESSION, ANTHROPIC_BASE_URL: GATEWAY_URL, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' },
    skill: repo && !opts.readOnly ? async (name, a) => {
      const skill = repo.skills.find(x => x.name === name)
      if (!skill) return { ok: false, output: L({ zh: `没有叫 ${name} 的技能`, en: `There is no skill named ${name}` }) }
      opts.onLog?.(`[skill] ${name} ${tail(JSON.stringify(a), 300)}`)
      return runSkill(repo, skill, a)
    } : undefined
  })
}

const GIT_WRITES = [
  'push', 'commit', 'reset', 'checkout', 'switch', 'restore', 'clean', 'rm', 'init',
  'rebase', 'merge', 'cherry-pick', 'update-ref', 'symbolic-ref', 'stash', 'branch', 'tag'
]
const SHELLS = process.platform === 'win32' ? ['Bash', 'PowerShell'] : ['Bash']
const TOOLS = [...SHELLS, 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill']

// 只读的调用（分诊、审查、学习、给工单选按钮）不放行任何工具：工作目录里的文件默认能读，目录外的没人确认会被拒绝。
// 提示词里有 Issue、工单这类外部用户写的内容，结论还可能回复给对方，不能让它读到服务器上的其他文件
const READONLY_SETTINGS = { permissions: { allow: [], deny: ['WebFetch', 'WebSearch'] } }

// Edit/Write 不放进 allow：由 acceptEdits 模式放行工作目录内的改动，目录外的写入会被拒绝
function permissionSettings(extraAllow: string[]): object {
  return {
    permissions: {
      allow: [...SHELLS, 'Read', 'Glob', 'Grep', 'Skill', ...extraAllow],
      deny: [...SHELLS.flatMap(sh => GIT_WRITES.map(c => `${sh}(git ${c}:*)`)), 'WebFetch', 'WebSearch']
    }
  }
}

function writeConfig(name: string, value: object): string {
  const dir = join(dataRoot, 'cc-config')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, name)
  writeFileSync(file, JSON.stringify(value, null, 2))
  return file
}

// chatId 让工具知道是哪个对话发起的改动，确认卡片才能放进对的对话
function authorMcpConfig(chatId: string): object {
  const here = dirname(fileURLToPath(import.meta.url))
  return {
    mcpServers: {
      'devops-author': {
        command: 'node',
        args: [join(here, 'mcp-author.js'), '--api', apiBase, '--token', internalToken, '--cwd', join(dataRoot, 'authoring'), '--lang', lang(), ...(chatId ? ['--chat', chatId] : [])]
      }
    }
  }
}

function killTree(child: ChildProcess): void {
  if (child.exitCode !== null) return
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
  } else {
    child.kill('SIGTERM')
  }
}

export function stopClaude(): void {
  for (const child of children) killTree(child)
}

// 工具调用的一行摘要：命令、文件路径或搜索词
export function toolDetail(input: any): string {
  const v = input?.command ?? input?.file_path ?? input?.filePath ?? input?.path ?? input?.pattern ?? input?.name
  return String(v ?? (input ? JSON.stringify(input) : '')).slice(0, 300)
}

export interface ClaudeResult {
  sessionId: string
  text: string
  cost: number
  tokens: number
  model: string
  tools: string[]
}

// 给了它就在沙箱里跑。keep：会话还要续接，会话目录留着，由调用方在用完后清理
export interface ClaudeBox { repo: Repo | null; keep?: boolean }

export async function runClaude(opts: {
  cwd: string
  box?: ClaudeBox
  prompt: string
  timeoutSec: number
  sessionId?: string
  authoring?: boolean
  // 发起这次调用的助手对话
  chatId?: string
  // 只给读代码的工具，用于审查
  readOnly?: boolean
  // false 时不给执行命令的工具（AI 助手的设置）
  shell?: boolean
  model?: string
  // 思考强度：low | medium | high | xhigh | max，其他值忽略
  effort?: string
  onLog?: (line: string) => void
  onEvent?: (e: ChatEvent) => void
  onSession?: (sessionId: string) => void
  signal?: AbortSignal
}): Promise<ClaudeResult> {
  // 配置文件在数据目录里，容器看不到，沙箱里直接把内容放在参数上
  const settings = (name: string, value: object) => opts.box ? JSON.stringify(value) : writeConfig(name, value)
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'acceptEdits',
    '--tools', (opts.readOnly ? ['Read', 'Glob', 'Grep'] : opts.shell === false ? TOOLS.filter(name => !SHELLS.includes(name)) : TOOLS).join(','),
    '--settings', opts.readOnly ? settings('settings-readonly.json', READONLY_SETTINGS) : settings(
      opts.authoring ? 'settings-author.json' : 'settings-fix.json',
      permissionSettings(opts.authoring ? ['mcp__devops-author'] : [])
    ),
    '--strict-mcp-config'
  ]
  // 每个对话一个配置文件：同时回复的几个对话不会互相覆盖
  if (opts.authoring) args.push('--mcp-config', writeConfig(opts.chatId ? `mcp-author-${opts.chatId}.json` : 'mcp-author.json', authorMcpConfig(opts.chatId ?? '')))
  const model = opts.model || getSetting('cc_model')
  if (model) args.push('--model', model)
  const effort = (opts.effort ?? '').trim().toLowerCase()
  if (['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) args.push('--effort', effort)
  if (opts.sessionId) args.push('--resume', opts.sessionId)

  let box: Box | null = null
  // 新会话没跑成，调用方拿不到会话 id，会话目录在这里清掉
  let orphan = ''
  if (opts.box) {
    const sid = opts.sessionId ?? randomUUID()
    if (!opts.sessionId) args.push('--session-id', sid)
    else if (!existsSync(sessionDir(sid))) {
      throw new SandboxError(L({ zh: '这次修复的 AI 会话记录已经不在了，没法接着改，请重新修复', en: 'The AI session of this fix is gone, so it can’t be continued. Run the fix again' }))
    }
    if (opts.box.keep && !opts.sessionId) orphan = sid
    box = await launchClaude(args, sid, opts, opts.box).catch(async e => { await dropBox('', orphan); throw e })
  }

  if (!box && !locate('claude', configuredBin).bin) {
    lastError = NOT_INSTALLED()
    throw new Error(lastError)
  }
  const run = new Promise<ClaudeResult>((resolve, reject) => {
    const child = box?.child ?? spawn(resolveBin(), args, {
      cwd: opts.cwd,
      env: childEnv(),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const kill = () => box ? box.kill() : killTree(child)
    // 沙箱里的由 sandbox.ts 统一停
    if (!box) children.add(child)

    let buf = ''
    let stderr = ''
    let final: any = null
    let usedModel = ''
    let sessionId = opts.sessionId ?? ''
    let timedOut = false
    let blocks = 0
    const tools: string[] = []
    const toolNames = new Map<string, string>()

    const handle = (line: string) => {
      let evt: any
      try { evt = JSON.parse(line) } catch { return }
      if (evt.session_id) sessionId = evt.session_id
      if (evt.type === 'system' && evt.subtype === 'init') {
        usedModel = evt.model ?? ''
        if (sessionId) opts.onSession?.(sessionId)
      } else if (evt.type === 'assistant') {
        for (const part of evt.message?.content ?? []) {
          if (part.type === 'text') {
            if (String(part.text).trim()) opts.onEvent?.({ type: 'text', id: `t${Date.now()}-${blocks++}`, text: String(part.text) })
            for (const l of String(part.text).split('\n')) if (l.trim()) opts.onLog?.(l)
          } else if (part.type === 'tool_use') {
            tools.push(part.name)
            toolNames.set(part.id, part.name)
            opts.onLog?.(`[tool] ${part.name} running`)
            opts.onEvent?.({ type: 'tool', id: part.id, name: part.name, detail: toolDetail(part.input), status: 'running' })
          }
        }
      } else if (evt.type === 'user' && Array.isArray(evt.message?.content)) {
        for (const part of evt.message.content) {
          if (part.type !== 'tool_result') continue
          const output = typeof part.content === 'string'
            ? part.content
            : (part.content ?? []).map((c: any) => c.text ?? '').join('\n')
          const status = part.is_error ? 'error' : 'completed'
          opts.onEvent?.({ type: 'tool', id: part.tool_use_id, output, status: part.is_error ? 'error' : 'done' })
          opts.onLog?.(`[tool] ${toolNames.get(part.tool_use_id) ?? '?'} ${status}\n${tail(output, 600)}`)
        }
      } else if (evt.type === 'result') {
        final = evt
      }
    }

    const { stdin, stdout, stderr: errout } = child as ChildProcessWithoutNullStreams
    stdout.setEncoding('utf8')
    stdout.on('data', (d: string) => {
      buf += d
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const l of lines) handle(l)
    })
    errout.setEncoding('utf8')
    errout.on('data', (d: string) => { stderr = tail(stderr + d, 4000) })

    // timeoutSec 为 0 表示不限时
    const timer = opts.timeoutSec > 0 ? setTimeout(() => { timedOut = true; kill() }, opts.timeoutSec * 1000) : undefined
    const stop = () => kill()
    opts.signal?.addEventListener('abort', stop, { once: true })
    const fail = (message: string) => { lastError = message; reject(new Error(message)) }

    child.on('error', e => {
      clearTimeout(timer)
      children.delete(child)
      void box?.finish(e.message).catch(() => {})
      fail(L({ zh: `无法启动 Claude Code（${configuredBin}）: ${e.message}`, en: `Couldn’t start Claude Code (${configuredBin}): ${e.message}` }))
    })
    child.on('close', async code => {
      clearTimeout(timer)
      children.delete(child)
      if (buf.trim()) handle(buf)
      try {
        await box?.finish(stderr)
      } catch (e) {
        opts.signal?.removeEventListener('abort', stop)
        lastError = e instanceof Error ? e.message : String(e)
        return reject(e)
      }
      opts.signal?.removeEventListener('abort', stop)
      if (opts.signal?.aborted) return fail('已停止')
      if (timedOut) return fail(L({ zh: `Claude Code 超时（${opts.timeoutSec} 秒）`, en: `Claude Code timed out (${opts.timeoutSec}s)` }))
      if (!final || final.is_error) {
        const detail = String(final?.result || final?.errors?.join('; ') || final?.subtype || stderr || L({ zh: `退出码 ${code}`, en: `exit code ${code}` }))
        const message = L({ zh: `Claude Code 调用失败: ${tail(detail, 400)}`, en: `Claude Code call failed: ${tail(detail, 400)}` })
        if (AUTH_FAILURE.test(detail)) {
          const fresh = !authError
          authError = message
          emitHealth()
          // 只在从正常变成失效时通知一次，并发失败的多个修复不重复发
          if (fresh) {
            void checkClaudeAuth().then(a => bus.emit('claude-auth-lost', { message, envCredential: a?.envCredential ?? '' }))
          }
        }
        return fail(message)
      }
      lastError = ''
      if (authError) {
        authError = ''
        emitHealth()
      }
      const u = final.usage ?? {}
      const total = Number(final.total_cost_usd ?? 0)
      const previous = opts.sessionId ? sessionCost.get(opts.sessionId) ?? 0 : 0
      sessionCost.set(sessionId, total)
      resolve({
        sessionId,
        text: String(final.result ?? ''),
        cost: Math.max(0, total - previous),
        tokens: Number(u.input_tokens ?? 0) + Number(u.cache_creation_input_tokens ?? 0) + Number(u.output_tokens ?? 0),
        model: usedModel,
        tools
      })
    })

    // 提示词走 stdin，避免命令行长度限制与转义问题
    stdin.on('error', () => { /* 子进程提前退出，由 close 处理 */ })
    stdin.end(opts.prompt)
  })
  return orphan ? run.catch(async e => { await dropBox('', orphan); throw e }) : run
}

export async function checkClaude(): Promise<boolean> {
  if (!locate('claude', configuredBin).bin) {
    version = ''
    auth = null
    lastError = NOT_INSTALLED()
    return false
  }
  try {
    const { stdout } = await exec(resolveBin(), ['--version'], { timeout: 15_000, env: childEnv() })
    version = stdout.trim()
  } catch (e) {
    version = ''
    lastError = e instanceof Error ? e.message : String(e)
  }
  if (version) await checkClaudeAuth()
  return !!version
}

export async function claudeStatus(): Promise<{ running: boolean; port: number; log: string; version: string; needsLogin: boolean }> {
  if (!version) await checkClaude()
  // 凭据来自环境变量时重新登录也没用，不提示登录
  const needsLogin = !!version && !auth?.envCredential && (!!authError || auth?.loggedIn === false)
  return { running: !!version, port: 0, log: lastError, version, needsLogin }
}

// 读取 healloop 调用 Claude Code 时所用账号的登录状态（与修复使用同一套环境变量和配置目录）
export async function checkClaudeAuth(): Promise<ClaudeAuth | null> {
  let out = ''
  try {
    out = (await exec(resolveBin(), ['auth', 'status', '--json'], { timeout: 15_000, env: childEnv() })).stdout
  } catch (e: any) {
    // 未登录时退出码为 1，但仍输出 JSON
    out = String(e?.stdout ?? '')
  }
  try {
    const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
    const method = String(j.authMethod ?? 'none')
    const keySource = String(j.apiKeySource ?? '')
    auth = {
      loggedIn: !!j.loggedIn,
      method,
      email: String(j.email ?? ''),
      plan: String(j.subscriptionType ?? ''),
      expiresAt: j.loginExpiresAt ? String(j.loginExpiresAt) : null,
      envCredential: method === 'oauth_token' ? 'ANTHROPIC_AUTH_TOKEN / CLAUDE_CODE_OAUTH_TOKEN'
        : method === 'api_key' && /^(ANTHROPIC_\w+|apiKeyHelper)$/.test(keySource) ? keySource : '',
      configDir: String(j.configDirectory ?? '')
    }
  } catch {
    auth = null
  }
  return auth
}

export function claudeAuthInfo(): { auth: ClaudeAuth | null; authError: string; loginActive: boolean } {
  return { auth, authError, loginActive: !!login }
}

// 网页登录：后台运行 claude auth login，把它打印的授权链接交给网页，
// 用户在自己的浏览器里授权后，把页面上显示的授权码贴回来，写进它的标准输入
interface LoginSession {
  child: ChildProcess
  stdout: string
  stderr: string
  exit: Promise<number | null>
  timer: NodeJS.Timeout
}
let login: LoginSession | null = null
const LOGIN_TTL_MS = 10 * 60_000
// 不在服务器上打开浏览器：指向一个不存在的命令，claude 会照常打印链接
const NO_BROWSER = 'healloop-no-browser'
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')

export function cancelClaudeLogin(): void {
  if (!login) return
  clearTimeout(login.timer)
  killTree(login.child)
  login = null
}

// 失败原因：claude 写在 stderr；没有时取 stdout 里除链接和提示语以外的内容
function loginFailure(session: LoginSession): string {
  const lines = (session.stderr.trim() ? session.stderr : session.stdout.replace(/paste code here if prompted >/gi, '\n'))
    .split('\n').map(l => l.trim())
    .filter(l => l && !/https?:\/\/|opening browser|browser didn't open/i.test(l))
  return tail(lines.join(' '), 300) || '未知原因'
}

export async function startClaudeLogin(method: string): Promise<string> {
  const status = await checkClaudeAuth()
  if (!status) throw new Error('读不到 Claude Code 的登录状态：请确认已安装 claude，且版本支持 claude auth 命令（可先升级 Claude Code）')
  if (status.envCredential) throw new Error(`Claude Code 正在使用环境变量 ${status.envCredential} 里的凭据，网页登录不会生效`)
  // 放在 await 之后：并发点两次时，后一次会结束前一次的进程
  cancelClaudeLogin()

  const child = spawn(resolveBin(), ['auth', 'login', method === 'console' ? '--console' : '--claudeai'], {
    env: { ...childEnv(), BROWSER: NO_BROWSER },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  children.add(child)
  const session: LoginSession = {
    child,
    stdout: '',
    stderr: '',
    exit: new Promise(resolve => {
      child.on('error', e => { session.stderr += `\n${e.message}`; children.delete(child); resolve(null) })
      child.on('close', code => { children.delete(child); resolve(code) })
    }),
    // 授权码有时效，过期后结束等待
    timer: setTimeout(() => {
      killTree(child)
      if (login === session) login = null
    }, LOGIN_TTL_MS)
  }
  login = session
  child.stdin.on('error', () => { /* 进程已退出，由 exit 处理 */ })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (d: string) => { session.stderr = tail(session.stderr + stripAnsi(d), 8000) })
  child.stdout.setEncoding('utf8')

  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待登录链接超时')), 30_000)
      child.stdout.on('data', (d: string) => {
        session.stdout = tail(session.stdout + stripAnsi(d), 8000)
        // 链接后面跟着换行才算完整
        const m = session.stdout.match(/https:\/\/\S+(?=\s)/)
        if (m) { clearTimeout(timer); resolve(m[0]) }
      })
      void session.exit.then(code => {
        clearTimeout(timer)
        reject(new Error(`claude auth login 已退出（${code ?? '无法启动'}）：${loginFailure(session)}`))
      })
    })
  } catch (e) {
    if (login === session) cancelClaudeLogin()
    throw e
  }
}

export async function submitClaudeLoginCode(code: string): Promise<ClaudeAuth | null> {
  const session = login
  if (!session) throw new Error('登录已过期或尚未开始，请重新获取登录链接')
  const clean = code.trim()
  if (!clean || /\s/.test(clean) || clean.length > 4096) throw new Error('授权码格式不对，请完整复制授权页上显示的授权码')
  // 一个链接只能提交一次：失败后 claude 会退出，需要重新获取链接
  login = null
  clearTimeout(session.timer)
  if (session.child.exitCode === null) session.child.stdin?.write(`${clean}\n`)

  let timer: NodeJS.Timeout | undefined
  const exitCode = await Promise.race([
    session.exit,
    new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), 90_000) })
  ])
  clearTimeout(timer)
  if (exitCode === 'timeout') {
    killTree(session.child)
    throw new Error('登录超时：Claude Code 没有响应，请重新获取链接再试')
  }
  if (exitCode !== 0) throw new Error(`登录失败：${loginFailure(session)}`)

  authError = ''
  const status = await checkClaudeAuth()
  emitHealth()
  return status
}
