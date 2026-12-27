import { chmodSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { EnvHttpProxyAgent, request } from 'undici'

// 沙箱容器没有网络，只有一个 Unix socket 通到这里。每次运行单独开一个，按这一步的权限放行：
// 模型请求在这里换上真正的凭据，容器里看不到；软件源按域名白名单放行；仓库技能由 healloop 在外面代跑

export interface Upstream {
  base: URL
  // 真正的凭据，只在转发时加上
  headers: Record<string, string>
}

export interface Policy {
  model?: Upstream
  hosts: string[]
  skill?: (name: string, args: unknown) => Promise<{ ok: boolean; output: string }>
  onBlocked: (host: string) => void
}

export interface Gateway {
  // 容器里的程序启动后会来报到。没报到就退出，说明容器根本没跑起来
  readonly started: boolean
  close(): void
}

const MAX_SKILL_CALLS = 100
const MAX_SKILL_BODY = 1024 * 1024
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'expect'])

// 白名单写法：example.com、*.example.com、example.com:8081。没写端口时只放行 80 和 443
export function hostAllowed(host: string, port: number, rules: string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, '')
  return rules.some(raw => {
    const m = raw.trim().toLowerCase().match(/^(\*\.)?([a-z0-9._-]+)(?::(\d+))?$/)
    if (!m) return false
    if (m[3] ? Number(m[3]) !== port : port !== 443 && port !== 80) return false
    return m[1] ? h.endsWith(`.${m[2]}`) : h === m[2]
  })
}

export const validHostRule = (s: string): boolean => /^(\*\.)?[a-z0-9]([a-z0-9._-]*[a-z0-9])?(:\d{1,5})?$/i.test(s.trim())

const envProxy = (secure: boolean): string => {
  const e = process.env
  return (secure ? e.https_proxy || e.HTTPS_PROXY : e.http_proxy || e.HTTP_PROXY) || ''
}
const bypassed = (host: string): boolean => (process.env.no_proxy || process.env.NO_PROXY || '').split(',')
  .map(s => s.trim().toLowerCase().replace(/^\*?\./, '').replace(/:\d+$/, '')).filter(Boolean)
  .some(s => s === '*' || host === s || host.endsWith(`.${s}`))

// 连到目标。服务器本身要经过代理才能上网时（HTTPS_PROXY），这里同样走代理
function dial(host: string, port: number): Promise<Socket> {
  const via = bypassed(host.toLowerCase()) ? '' : envProxy(port !== 80)
  return new Promise((resolve, reject) => {
    const settle = (s: Socket) => { s.setTimeout(0); s.off('error', reject); resolve(s) }
    if (!/^https?:\/\//.test(via)) {
      const s = connect({ host, port })
      s.setTimeout(30_000, () => s.destroy(new Error('timeout')))
      s.once('error', reject)
      s.once('connect', () => settle(s))
      return
    }
    const p = new URL(via)
    const at = { host: p.hostname, port: Number(p.port) || (p.protocol === 'https:' ? 443 : 80) }
    const s: Socket = p.protocol === 'https:' ? tlsConnect({ ...at, servername: p.hostname }) : connect(at)
    s.setTimeout(30_000, () => s.destroy(new Error('timeout')))
    s.once('error', reject)
    s.once(p.protocol === 'https:' ? 'secureConnect' : 'connect', () => {
      const auth = p.username ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64')}\r\n` : ''
      s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`)
      let head = Buffer.alloc(0)
      const onData = (d: Buffer) => {
        head = Buffer.concat([head, d])
        const end = head.indexOf('\r\n\r\n')
        if (end < 0) { if (head.length > 16_384) s.destroy(new Error('bad proxy response')); return }
        s.off('data', onData)
        s.pause()
        if (!/^HTTP\/1\.\d 2\d\d/.test(head.toString('latin1'))) { s.destroy(new Error(`proxy: ${head.toString('latin1').split('\r\n')[0]}`)); return }
        if (head.length > end + 4) s.unshift(head.subarray(end + 4))
        settle(s)
      }
      s.on('data', onData)
    })
  })
}

function text(res: ServerResponse, status: number, body: string): void {
  if (res.headersSent) { res.destroy(); return }
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
  res.end(body)
}

function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (d: Buffer) => {
      size += d.length
      if (size > max) { reject(new Error('body too large')); req.destroy() } else parts.push(d)
    })
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    req.on('error', reject)
  })
}

export function openGateway(socketPath: string, policy: Policy): Promise<Gateway> {
  let started = false
  let skillCalls = 0
  const sockets = new Set<Socket>()
  const agent = new EnvHttpProxyAgent({ headersTimeout: 0, bodyTimeout: 0, connectTimeout: 30_000 })
  const blocked = new Set<string>()
  const block = (host: string) => {
    if (blocked.has(host) || blocked.size > 50) return
    blocked.add(host)
    policy.onBlocked(host)
  }
  const track = (s: Socket) => { sockets.add(s); s.once('close', () => sockets.delete(s)); return s }

  const forward = async (req: IncomingMessage, res: ServerResponse, url: URL, extra: Record<string, string>, drop: string[]) => {
    const headers: Record<string, string | string[]> = {}
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !HOP.has(k) && !drop.includes(k)) headers[k] = v
    const gone = new AbortController()
    res.once('close', () => gone.abort())
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    const up = await request(url, {
      method: req.method as 'GET', headers: { ...headers, ...extra }, body: hasBody ? req : null, dispatcher: agent, signal: gone.signal
    })
    const out: Record<string, string | string[]> = {}
    for (const [k, v] of Object.entries(up.headers)) if (v !== undefined && !HOP.has(k)) out[k] = v
    res.writeHead(up.statusCode, out)
    up.body.on('error', () => res.destroy())
    up.body.pipe(res)
  }

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const target = req.url ?? '/'
    // 普通 HTTP 代理请求带完整地址
    if (/^http:\/\//i.test(target)) {
      const url = new URL(target)
      const port = Number(url.port) || 80
      if (!hostAllowed(url.hostname, port, policy.hosts)) { block(url.host); return text(res, 403, `healloop sandbox: ${url.host} is not on the allowlist`) }
      return forward(req, res, url, {}, [])
    }
    const url = new URL(target, 'http://sandbox')
    if (url.pathname === '/healloop/started') { started = true; return text(res, 200, 'ok') }
    const skill = url.pathname.match(/^\/healloop\/skill\/([A-Za-z0-9_-]+)$/)
    if (skill) {
      if (!policy.skill || req.method !== 'POST') return text(res, 403, 'healloop sandbox: skills are not available in this step')
      if (++skillCalls > MAX_SKILL_CALLS) return text(res, 429, 'healloop sandbox: too many skill calls')
      const raw = await readBody(req, MAX_SKILL_BODY)
      let args: unknown
      try { args = JSON.parse(raw || '{}') } catch { return text(res, 400, 'arguments must be JSON') }
      const r = await policy.skill(skill[1], args)
      return text(res, r.ok ? 200 : 500, r.output)
    }
    if (url.pathname.startsWith('/v1/') && ['GET', 'HEAD', 'POST'].includes(req.method ?? '')) {
      if (!policy.model) return text(res, 403, 'healloop sandbox: the model is not available in this step')
      const { base, headers } = policy.model
      const to = new URL(base)
      to.pathname = base.pathname.replace(/\/+$/, '') + url.pathname
      to.search = url.search
      return forward(req, res, to, headers, ['authorization', 'x-api-key'])
    }
    text(res, 404, 'not found')
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(e => text(res, 502, `healloop sandbox: ${e instanceof Error ? e.message : e}`))
  })
  server.requestTimeout = 0
  server.headersTimeout = 60_000
  server.on('connection', s => { track(s); s.on('error', () => s.destroy()) })
  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    client.on('error', () => client.destroy())
    const m = (req.url ?? '').match(/^\[?([^\]]+?)\]?:(\d+)$/)
    const host = m?.[1] ?? ''
    const port = Number(m?.[2])
    if (!m || !hostAllowed(host, port, policy.hosts)) {
      if (m) block(port === 443 ? host : `${host}:${port}`)
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    dial(host, port).then(up => {
      track(up)
      up.on('error', () => client.destroy())
      client.on('close', () => up.destroy())
      up.on('close', () => client.destroy())
      if (client.destroyed) { up.destroy(); return }
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) up.write(head)
      up.pipe(client)
      client.pipe(up)
    }, () => { client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n') })
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, () => {
      chmodSync(socketPath, 0o600)
      resolve({
        get started() { return started },
        close() {
          server.close()
          for (const s of sockets) s.destroy()
          void agent.destroy().catch(() => {})
        }
      })
    })
  })
}
