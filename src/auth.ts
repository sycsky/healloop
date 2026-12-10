import type { Context, Next } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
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

const PUBLIC_PATHS = [/^\/api\/login$/, /^\/api\/webhook\//, /^\/api\/github\/webhook$/]

export function authMiddleware(cfg: AppConfig) {
  return async (c: Context, next: Next) => {
    const path = c.req.path
    if (!path.startsWith('/api/')) return next()
    if (PUBLIC_PATHS.some(re => re.test(path))) return next()
    if (path.startsWith('/api/tools/') && c.req.header('authorization') === `Bearer ${cfg.internalToken}`) return next()
    if (path.startsWith('/api/author/') && c.req.header('authorization') === `Bearer ${cfg.internalToken}`) return next()
    if (!isAuthed(c, cfg)) return c.json({ error: 'unauthorized' }, 401)
    return next()
  }
}