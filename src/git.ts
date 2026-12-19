import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { exec, redact } from './util.js'
import type { Repo } from './types.js'

let rootDir = ''

export function initGit(dir: string): void {
  rootDir = dir
  // 清理旧版本留在缓存仓库里的凭据
  const repos = join(dir, 'repos')
  if (!existsSync(repos)) return
  for (const name of readdirSync(repos)) scrubCredentials(join(repos, name))
}

// git clone 会把带 token 的地址原样写进 config，编码引擎在 worktree 里就能读到。
// 之后的 fetch/push 都显式传地址，保存的地址不需要带凭据。
function scrubCredentials(cache: string): void {
  const file = join(cache, 'config')
  if (!existsSync(file)) return
  const cur = readFileSync(file, 'utf8')
  const clean = cur.replace(/(url\s*=\s*"?https?:\/\/)[^/\s"]+@/gi, '$1')
  if (clean !== cur) writeFileSync(file, clean)
}

export function parseGitHub(url: string): { owner: string; repo: string } | null {
  const m = url.match(/github\.com[:/]([^/]+)\/([^/.]+?)(?:\.git)?\/?$/)
  return m ? { owner: m[1], repo: m[2] } : null
}

export function authedUrl(url: string, token: string): string {
  if (!token) return url
  const gh = parseGitHub(url)
  if (!gh) return url
  return `https://x-access-token:${token}@github.com/${gh.owner}/${gh.repo}.git`
}

export const cachePath = (repoId: string) => join(rootDir, 'repos', `${repoId}.git`)

async function git(args: string[], cwd?: string, secrets: string[] = []): Promise<string> {
  const fullArgs = ['-c', 'credential.helper=', '-c', 'credential.interactive=false', ...args]
  try {
    const { stdout, stderr } = await exec('git', fullArgs, {
      cwd,
      timeout: 180_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GCM_PROVIDER: 'generic' }
    })
    return redact(stdout + stderr, secrets)
  } catch (e: any) {
    throw new Error(redact(`git ${args[0]} 失败: ${e.stderr || e.message}`, secrets))
  }
}

// 分诊和修复可能同时拉同一个仓库，同一缓存仓库的 clone/fetch 排队执行，避免抢 git 锁
const cacheLocks = new Map<string, Promise<unknown>>()

export function ensureCache(repo: Repo, token: string): Promise<string> {
  const prev = cacheLocks.get(repo.id) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(() => fetchCache(repo, token))
  cacheLocks.set(repo.id, next)
  void next.catch(() => {}).finally(() => { if (cacheLocks.get(repo.id) === next) cacheLocks.delete(repo.id) })
  return next
}

async function fetchCache(repo: Repo, token: string): Promise<string> {
  const cache = cachePath(repo.id)
  const url = authedUrl(repo.url, token)
  if (!existsSync(cache)) {
    await git(['clone', '--bare', url, cache], undefined, [token])
    scrubCredentials(cache)
  } else {
    scrubCredentials(cache)
    // 排除 autofix/*：这些本地分支正被其他 worktree 使用（修复中或等人回答），--prune 会把它们删掉
    await git(['--git-dir', cache, 'fetch', '--prune', url, '+refs/heads/*:refs/heads/*', '^refs/heads/autofix/*'], undefined, [token])
  }
  return cache
}

export function worktreePath(repoId: string, incidentId: string): string {
  return join(rootDir, 'workspaces', repoId, incidentId)
}

export async function createWorktree(repo: Repo, cache: string, incidentId: string): Promise<{ path: string; branch: string }> {
  const path = worktreePath(repo.id, incidentId)
  const branch = `autofix/inc-${incidentId.slice(-12)}`
  if (existsSync(path)) {
    await git(['--git-dir', cache, 'worktree', 'remove', '--force', path]).catch(() => {})
  }
  await git(['--git-dir', cache, 'branch', '-D', branch]).catch(() => {})
  await git(['--git-dir', cache, 'worktree', 'add', '-b', branch, path, repo.default_branch])
  return { path, branch }
}

// 分诊用的只读现场：默认分支最新代码，游离 HEAD，不建分支
export async function createSnapshot(repo: Repo, cache: string, incidentId: string): Promise<string> {
  const path = join(rootDir, 'workspaces', repo.id, `triage-${incidentId}`)
  if (existsSync(path)) {
    await git(['--git-dir', cache, 'worktree', 'remove', '--force', path]).catch(() => {})
  }
  await git(['--git-dir', cache, 'worktree', 'prune']).catch(() => {})
  await git(['--git-dir', cache, 'worktree', 'add', '--detach', path, repo.default_branch])
  return path
}

export async function recentCommits(cache: string, branch: string, n: number): Promise<string> {
  return (await git(['--git-dir', cache, 'log', `-n${n}`, '--date=short', '--format=%h %ad %s', branch]).catch(() => '')).trim()
}

export async function removeWorktree(cache: string, path: string): Promise<void> {
  await git(['--git-dir', cache, 'worktree', 'remove', '--force', path]).catch(() => {})
}

export function addExclude(cache: string, patterns: string[]): void {
  const info = join(cache, 'info')
  mkdirSync(info, { recursive: true })
  const file = join(info, 'exclude')
  let cur = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const lines = cur.split('\n')
  for (const p of patterns) {
    if (!lines.includes(p)) cur += (cur === '' || cur.endsWith('\n') ? '' : '\n') + p + '\n'
  }
  writeFileSync(file, cur)
}

export async function stageAndDiff(wt: string): Promise<{ diff: string; files: string[] }> {
  try {
    await git(['-C', wt, 'rev-parse', '--verify', 'HEAD'])
  } catch {
    throw new Error('worktree 基线丢失（HEAD 无效，可能被 AI 的 git 操作破坏），已中止')
  }
  await git(['-C', wt, 'add', '-A'])
  const files = (await git(['-C', wt, 'diff', '--cached', '--name-only'])).split('\n').map(s => s.trim()).filter(Boolean)
  if (files.length > 300) {
    throw new Error(`暂存了 ${files.length} 个文件，疑似 git 索引被破坏（整棵仓库被当新增），已中止`)
  }
  const diff = await git(['-C', wt, 'diff', '--cached'])
  return { diff, files }
}

// 工作区当前状态的快照，用来确认审查期间代码没被动过
export async function snapshot(wt: string): Promise<string> {
  const status = await git(['-C', wt, 'status', '--porcelain', '--untracked-files=all'])
  return status + await git(['-C', wt, 'diff', 'HEAD'])
}

export async function commit(wt: string, message: string): Promise<void> {
  await git(['-C', wt,
    '-c', 'user.name=healloop',
    '-c', 'user.email=healloop@localhost',
    'commit', '-m', message])
}

export async function headSha(wt: string): Promise<string> {
  return (await git(['-C', wt, 'rev-parse', 'HEAD'])).trim()
}

export async function push(wt: string, repo: Repo, token: string, targetBranch: string): Promise<void> {
  const url = authedUrl(repo.url, token)
  const isBotBranch = targetBranch.startsWith('autofix/')
  const args = ['-C', wt, 'push']
  if (isBotBranch) args.push('--force')
  args.push(url, `HEAD:refs/heads/${targetBranch}`)
  await git(args, undefined, [token])
}

export async function gitVersion(): Promise<string> {
  try {
    const { stdout } = await exec('git', ['--version'], { timeout: 10_000 })
    return stdout.trim()
  } catch {
    return ''
  }
}