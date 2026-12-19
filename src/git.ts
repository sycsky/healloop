import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { exec, redact } from './util.js'
import { authedUrl, tokenSecrets } from './forge.js'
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
    // 跳过 --literal-pathspecs、-C <目录> 这类全局参数，报出真正的子命令
    const sub = args.find((a, i) => !a.startsWith('-') && !['-C', '--git-dir'].includes(args[i - 1])) ?? args[0]
    throw new Error(redact(`git ${sub} 失败: ${e.stderr || e.message}`, secrets))
  }
}

// 文件名列表用 -z 输出，文件名里有空格、中文也不会被转义
const nulList = (out: string) => out.split('\0').filter(Boolean)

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
  const url = authedUrl(repo, token)
  if (!existsSync(cache)) {
    await git(['clone', '--bare', url, cache], undefined, tokenSecrets(token))
    scrubCredentials(cache)
  } else {
    scrubCredentials(cache)
    // 排除 autofix/*：这些本地分支正被其他 worktree 使用（修复中或等人回答），--prune 会把它们删掉
    await git(['--git-dir', cache, 'fetch', '--prune', url, '+refs/heads/*:refs/heads/*', '^refs/heads/autofix/*'], undefined, tokenSecrets(token))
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
  // 不做改名识别：挪走一个文件时旧路径也要出现在列表里，否则「禁止修改路径」查不到从受保护目录挪出去的文件
  const files = (await git(['-C', wt, 'diff', '--cached', '--name-only', '--no-renames'])).split('\n').map(s => s.trim()).filter(Boolean)
  if (files.length > 300) {
    throw new Error(`暂存了 ${files.length} 个文件，疑似 git 索引被破坏（整棵仓库被当新增），已中止`)
  }
  const diff = await git(['-C', wt, 'diff', '--cached'])
  return { diff, files }
}

// 换回修复后的版本失败：工作区状态不可信，修复流程必须中止
export class WorktreeNotRestored extends Error {}

// 复现核实：业务代码临时换回修复前（HEAD）的版本，只保留 keep 里的测试文件，跑完换回修复后的版本。
// 修复后的状态一直在暂存区里（stageAndDiff 已 add -A），换回时从暂存区取；最后核对工作区和开始时完全一致
export async function withBaseSources<T>(wt: string, keep: string[], fn: () => Promise<T>): Promise<T> {
  const lit = ['--literal-pathspecs', '-C', wt]
  const changed = (await git([...lit, 'diff', '--cached', '--no-renames', '--name-only'])).split('\n').map(s => s.trim()).filter(Boolean)
  const keepSet = new Set(keep)
  const src = changed.filter(f => !keepSet.has(f))
  if (!src.length) return fn()
  const list = async (args: string[]) => new Set((await git([...lit, ...args, '--', ...src])).split('\n').map(s => s.trim()).filter(Boolean))
  const inHead = await list(['ls-tree', '-r', '--name-only', 'HEAD'])
  const inIndex = await list(['ls-files'])
  // 只核对换过的文件：测试运行可能顺带生成 __pycache__、覆盖率报告之类的文件，与此无关
  const contents = () => src.map(f => existsSync(join(wt, f)) ? readFileSync(join(wt, f)).toString('base64') : null)
  const before = contents()
  const swap = async (have: Set<string>, args: string[]) => {
    for (const f of src) if (!have.has(f)) rmSync(join(wt, f), { force: true })
    const present = src.filter(f => have.has(f))
    if (present.length) await git([...lit, 'restore', ...args, '--worktree', '--', ...present])
  }
  try {
    await swap(inHead, ['--source=HEAD'])
    return await fn()
  } finally {
    try {
      await swap(inIndex, [])
    } catch (e) {
      throw new WorktreeNotRestored(`复现核实后工作区没能还原成修复后的状态，已中止：${e instanceof Error ? e.message : e}`)
    }
    if (contents().some((c, i) => c !== before[i])) throw new WorktreeNotRestored('复现核实后工作区没能还原成修复后的状态，已中止')
  }
}

// 对抗测试用：未跟踪的新文件（不含 .gitignore 忽略的）、相对暂存区被改动的已跟踪文件、从暂存区还原
export async function untrackedFiles(wt: string): Promise<string[]> {
  return nulList(await git(['-C', wt, 'ls-files', '-z', '--others', '--exclude-standard']))
}

export async function changedVsIndex(wt: string): Promise<string[]> {
  return nulList(await git(['-C', wt, 'diff', '-z', '--name-only', '--no-renames']))
}

export async function restoreFromIndex(wt: string, files: string[]): Promise<void> {
  if (files.length) await git(['--literal-pathspecs', '-C', wt, 'restore', '--worktree', '--', ...files])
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
  const url = authedUrl(repo, token)
  const isBotBranch = targetBranch.startsWith('autofix/')
  const args = ['-C', wt, 'push']
  if (isBotBranch) args.push('--force')
  args.push(url, `HEAD:refs/heads/${targetBranch}`)
  await git(args, undefined, tokenSecrets(token))
}

export async function gitVersion(): Promise<string> {
  try {
    const { stdout } = await exec('git', ['--version'], { timeout: 10_000 })
    return stdout.trim()
  } catch {
    return ''
  }
}