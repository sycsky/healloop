import type { Context, Next } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { getConnInfo } from '@hono/node-server/conninfo'
import { hmacHex, safeEqual } from './util.js'
import type { AppConfig } from './types.js'

const COOKIE = 'ad_session'
const MAX_AGE = 7 * 24 * 3600

function makeToken(secret: string): string {
  const exp = Date.now() + MAX_AGE * 1000
  return `${exp}.${hmacHex(secret, String(exp))}`
}

function validToken(secret: string, token: string | undefined): boolean {
  if (!token) return false
  const idx = token.lastIndexOf('.')
  if (idx < 0) return false
  const exp = token.slice(0, idx)
  const sig = token.slice(idx + 1)
  if (Number(exp) < Date.now()) return false
  return safeEqual(sig, hmacHex(secret, exp))
}

export function isAuthed(c: Context, cfg: AppConfig): boolean {
  return validToken(cfg.secret, getCookie(c, COOKIE))
}

// 登录失败限制：单个来源 15 分钟内错 5 次即锁定；再加一个总量上限，防止换 IP 轮番猜
const WINDOW_MS = 15 * 60 * 1000
const MAX_PER_CLIENT = 5
const MAX_TOTAL = 50
let failures: { client: string; at: number }[] = []

// 只有连接来自本机（反向代理、隧道）时才相信 X-Forwarded-For，且只取代理追加的最后一段
function clientOf(c: Context): string {
  const peer = getConnInfo(c).remote.address ?? ''
  if (!/^(::1|(::ffff:)?127\.)/.test(peer)) return peer
  return c.req.header('x-forwarded-for')?.split(',').pop()?.trim() || peer
}

// 返回还需等待的分钟数，0 表示可以尝试
export function loginLockedMinutes(c: Context): number {
  failures = failures.filter(f => f.at > Date.now() - WINDOW_MS)
  const client = clientOf(c)
  const mine = failures.filter(f => f.client === client)
  const oldest = mine.length >= MAX_PER_CLIENT ? mine[0] : failures.length >= MAX_TOTAL ? failures[0] : null
  return oldest ? Math.ceil((oldest.at + WINDOW_MS - Date.now()) / 60_000) : 0
}

export function recordLoginFailure(c: Context): void {
  const client = clientOf(c)
  failures.push({ client, at: Date.now() })
  console.warn(`[healloop] 登录失败，来源 ${client}`)
}

export function login(c: Context, cfg: AppConfig, password: string): boolean {
  if (!safeEqual(password, cfg.adminPassword)) return false
  setCookie(c, COOKIE, makeToken(cfg.secret), {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: MAX_AGE
  })
  return true
}

export function logout(c: Context): void {
  deleteCookie(c, COOKIE, { path: '/' })
}

const PUBLIC_PATHS = [/^\/api\/login$/, /^\/api\/webhook\//, /^\/api\/(github|git)\/webhook$/, /^\/api\/act\//]

// 进程内调用（app.request 的第三个参数）：AI 助手的工具走和网页同一套路由。
// 网络请求的 env 由 node-server 填，拿不到这个对象，所以伪造不了
export const INTERNAL_ENV = Object.freeze({ healloopInternal: true })

export function authMiddleware(cfg: AppConfig) {
  return async (c: Context, next: Next) => {
    const path = c.req.path
    if (!path.startsWith('/api/')) return next()
    if (c.env === INTERNAL_ENV) return next()
    if (PUBLIC_PATHS.some(re => re.test(path))) return next()
    if (path.startsWith('/api/tools/') && c.req.header('authorization') === `Bearer ${cfg.internalToken}`) return next()
    if (path.startsWith('/api/author/') && c.req.header('authorization') === `Bearer ${cfg.internalToken}`) return next()
    if (!isAuthed(c, cfg)) return c.json({ error: 'unauthorized' }, 401)
    return next()
  }
}