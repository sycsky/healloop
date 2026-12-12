import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getSetting } from './db.js'
import type { ChatEvent } from './chat.js'
import { exec, tail } from './util.js'

let configuredBin = 'claude'
let dataRoot = ''
let apiBase = ''
let internalToken = ''
let version = ''
let lastError = ''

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

function authorMcpConfig(): object {
  const here = dirname(fileURLToPath(import.meta.url))
  return {
    mcpServers: {
      'devops-author': {
        command: 'node',
        args: [join(here, 'mcp-author.js'), '--api', apiBase, '--token', internalToken, '--cwd', join(dataRoot, 'authoring')]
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
  // 只给读代码的工具，用于审查
  readOnly?: boolean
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
    '--tools', (opts.readOnly ? ['Read', 'Glob', 'Grep'] : TOOLS).join(','),
    '--settings', writeConfig(
      opts.authoring ? 'settings-author.json' : 'settings-fix.json',
      permissionSettings(opts.authoring ? ['mcp__devops-author'] : [])
    ),
    '--strict-mcp-config'
  ]
  if (opts.authoring) args.push('--mcp-config', writeConfig('mcp-author.json', authorMcpConfig()))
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
      fail(`无法启动 Claude Code（${configuredBin}）: ${e.message}`)
    })
    child.on('close', code => {
      clearTimeout(timer)
      children.delete(child)
      if (buf.trim()) handle(buf)
      opts.signal?.removeEventListener('abort', stop)
      if (opts.signal?.aborted) return fail('已停止')
      if (timedOut) return fail(`Claude Code 超时（${opts.timeoutSec} 秒）`)
      if (!final || final.is_error) {
        const detail = final?.result || final?.errors?.join('; ') || final?.subtype || stderr || `退出码 ${code}`
        return fail(`Claude Code 调用失败: ${tail(String(detail), 400)}`)
      }
      lastError = ''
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
  return !!version
}

export async function claudeStatus(): Promise<{ running: boolean; port: number; log: string; version: string }> {
  if (!version) await checkClaude()
  return { running: !!version, port: 0, log: lastError, version }
}
