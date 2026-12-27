import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { L } from './i18n.js'

// 工作区里的文件是 AI 和测试代码写的，可能是指向外面的软链接，比如把「测试文件」链接到 config.json。
// healloop 自己读、写、删工作区里的文件都走这里，真实路径不在工作区里就拒绝

export class OutsideWorktree extends Error {}

const outside = (f: string) => new OutsideWorktree(L({
  zh: `${f} 指向工作区外面，已拒绝访问`,
  en: `${f} points outside the worktree, so access was refused`
}))

// 从最深的、已经存在的那一层开始核对真实路径
function check(root: string, path: string, name: string): void {
  const base = realpathSync(root)
  for (let p = path; ; p = dirname(p)) {
    let real: string
    try {
      lstatSync(p)
    } catch {
      if (p === dirname(p)) throw outside(name)
      continue
    }
    try {
      real = realpathSync(p)
    } catch {
      // 断开的软链接：写进去会在外面建出文件
      throw outside(name)
    }
    if (real !== base && !real.startsWith(base + sep)) throw outside(name)
    return
  }
}

// 命名管道读写起来会一直等着，把 healloop 卡住
function regular(path: string, name: string): void {
  if (!statSync(path).isFile()) throw new OutsideWorktree(L({ zh: `${name} 不是普通文件，已拒绝访问`, en: `${name} isn’t a regular file, so access was refused` }))
}

// 普通文件才算，软链接、目录、设备文件都不算
export function isPlainFile(root: string, file: string): boolean {
  try {
    const path = join(root, file)
    check(root, path, file)
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

export function readIn(root: string, file: string): Buffer {
  const path = join(root, file)
  check(root, path, file)
  regular(path, file)
  return readFileSync(path)
}

export function writeIn(root: string, file: string, content: string | Buffer): void {
  const path = join(root, file)
  check(root, path, file)
  if (existsSync(path)) regular(path, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

// 软链接只删链接本身，所以核对的是它所在的目录
export function removeIn(root: string, file: string): void {
  const path = join(root, file)
  check(root, dirname(path), file)
  rmSync(path, { force: true })
}

// 用来比较文件有没有变：软链接比较它指向哪里，不去读指向的内容。不存在时返回 null
export function stateOf(root: string, file: string): string | null {
  const path = join(root, file)
  let st
  try { st = lstatSync(path) } catch { return null }
  if (st.isSymbolicLink()) return `link:${readlinkSync(path)}`
  if (!st.isFile()) return 'other'
  return `file:${readIn(root, file).toString('base64')}`
}
