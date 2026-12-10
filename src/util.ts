import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'

export const now = () => new Date().toISOString()

export const uid = (prefix: string) => `${prefix}_${randomBytes(8).toString('hex')}`

export const sha1 = (s: string) => createHash('sha1').update(s).digest('hex')

export const hmacHex = (secret: string, s: string) =>
  createHmac('sha256', secret).update(s).digest('hex')

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

export function dotGet(obj: unknown, path: string): unknown {
  if (!path) return undefined
  let cur: any = obj
  for (const key of path.split('.')) {
    if (cur == null) return undefined
    cur = cur[key]
  }
  return cur
}

export function normalizeMessage(msg: string): string {
  return msg
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b[0-9a-f]{16,}\b/gi, '<hex>')
    .replace(/\d+/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500)
}

export function topStackFrame(stack: string): string {
  const lines = stack.split('\n').map(l => l.trim()).filter(Boolean)
  const frame = lines.find(l => /(\bat\s|\.(java|ts|js|py|go|rb):\d+)/.test(l))
  return (frame ?? lines[0] ?? '').replace(/\d+/g, '<n>').slice(0, 200)
}

export function fingerprint(service: string, message: string, stack: string): string {
  return sha1(`${service}|${normalizeMessage(message)}|${topStackFrame(stack)}`).slice(0, 16)
}

const SECRET_PATTERNS: [string, RegExp][] = [
  ['private_key', /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['aws_key', /\bAKIA[0-9A-Z]{16}\b/],
  ['github_pat', /\b(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ['openai_key', /\bsk-[A-Za-z0-9_-]{20,}\b/],
  ['slack_token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/]
]

export function scanSecrets(text: string): string[] {
  return SECRET_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name)
}

export function redact(text: string, secrets: string[]): string {
  let out = text
  for (const s of secrets) {
    if (s && s.length > 3) out = out.split(s).join('***')
  }
  return out
}

export interface ExecResult { stdout: string; stderr: string }

export function exec(cmd: string, args: string[], opts: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv } = {}): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, {
      cwd: opts.cwd,
      timeout: opts.timeout ?? 120_000,
      maxBuffer: 64 * 1024 * 1024,
      env: opts.env ?? process.env,
      windowsHide: true
    }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stdout, stderr }))
      else resolve({ stdout, stderr })
    })
  })
}

export function execShell(command: string, opts: { cwd?: string; timeout?: number } = {}): Promise<ExecResult & { code: number }> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: opts.cwd,
      shell: true,
      windowsHide: true,
      env: process.env
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), opts.timeout ?? 300_000)
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ stdout, stderr, code: code ?? -1 })
    })
    child.on('error', err => {
      clearTimeout(timer)
      resolve({ stdout, stderr: stderr + String(err), code: -1 })
    })
  })
}

export function tail(text: string, max: number): string {
  return text.length > max ? text.slice(-max) : text
}