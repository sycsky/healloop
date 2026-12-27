import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const MIN_PASSWORD = 8

const N = 32768, R = 8, P = 1, LENGTH = 32

const derive = (password: string, salt: Buffer, n: number, r: number, p: number, length: number) =>
  scryptSync(password.normalize('NFKC'), salt, length, { N: n, r, p, maxmem: 256 * n * r })

// 存成 scrypt$N$r$p$盐$哈希，参数写在里面，以后调高也能验证旧的
export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return ['scrypt', N, R, P, salt.toString('base64url'), derive(password, salt, N, R, P, LENGTH).toString('base64url')].join('$')
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, n, r, p, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !hash) return false
  const expected = Buffer.from(hash, 'base64url')
  try {
    return timingSafeEqual(derive(password, Buffer.from(salt, 'base64url'), Number(n), Number(r), Number(p), expected.length), expected)
  } catch {
    return false
  }
}
