import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getSetting } from './db.js'
import { L, lang } from './i18n.js'
import { bus, emitHealth } from './bus.js'
import type { ChatEvent } from './chat.js'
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
  if (process.platform !== 'win32' || /[\\/]/.test(configuredBin) || configuredBin.toLowerCase().endsWith('.exe')) {
    return configuredBin
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const exe = join(dir, `${configuredBin}.exe`)
    if (existsSync(exe)) return exe
    const npmExe = join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
    if (existsSync(join(dir, `${configuredBin}.cmd`)) && existsSync(npmExe)) return npmExe
  }
  return configuredBin
}

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  // 本服务若是从某个 Claude Code 会话里启动的，不让子进程继承该会话的标记
  delete env.CLAUDECODE
  delete env.CLAUDE_CODE_ENTRYPOINT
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

export async function runClaude(opts: {
  cwd: string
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
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'acceptEdits',
    '--tools', (opts.readOnly ? ['Read', 'Glob', 'Grep'] : opts.shell === false ? TOOLS.filter(name => !SHELLS.includes(name)) : TOOLS).join(','),
    '--settings', opts.readOnly ? writeConfig('settings-readonly.json', READONLY_SETTINGS) : writeConfig(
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

  return new Promise<ClaudeResult>((resolve, reject) => {
    const child = spawn(resolveBin(), args, {
      cwd: opts.cwd,
      env: childEnv(),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    children.add(child)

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

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d: string) => {
      buf += d
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const l of lines) handle(l)
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d: string) => { stderr = tail(stderr + d, 4000) })

    // timeoutSec 为 0 表示不限时
    const timer = opts.timeoutSec > 0 ? setTimeout(() => { timedOut = true; killTree(child) }, opts.timeoutSec * 1000) : undefined
    const stop = () => killTree(child)
    opts.signal?.addEventListener('abort', stop, { once: true })
    const fail = (message: string) => { lastError = message; reject(new Error(message)) }

    child.on('error', e => {
      clearTimeout(timer)
      children.delete(child)
      fail(L({ zh: `无法启动 Claude Code（${configuredBin}）: ${e.message}`, en: `Couldn’t start Claude Code (${configuredBin}): ${e.message}` }))
    })
    child.on('close', code => {
      clearTimeout(timer)
      children.delete(child)
      if (buf.trim()) handle(buf)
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
    child.stdin.on('error', () => { /* 子进程提前退出，由 close 处理 */ })
    child.stdin.end(opts.prompt)
  })
}

export async function checkClaude(): Promise<boolean> {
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
