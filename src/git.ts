import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { exec, redact } from './util.js'
import { sandboxOn } from './db.js'
import { removeIn, stateOf } from './safefs.js'
import { authedUrl, tokenSecrets } from './forge.js'
import { L } from './i18n.js'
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

// 工作区对应的 git 目录。从缓存仓库的登记里找，不看工作区里的 .git 文件
function trustedGitDir(wt: string): string {
  const list = join(cachePath(basename(dirname(wt))), 'worktrees')
  for (const name of existsSync(list) ? readdirSync(list) : []) {
    const file = join(list, name, 'gitdir')
    if (existsSync(file) && resolve(readFileSync(file, 'utf8').trim()) === resolve(wt, '.git')) return join(list, name)
  }
  throw new Error(L({ zh: `缓存仓库里没有工作区 ${basename(wt)} 的登记`, en: `The cached repository has no record of the worktree ${basename(wt)}` }))
}

// 开了沙箱，工作区里的一切都可能是恶意代码写的，而 git 是在沙箱外面执行的。
// 伪造的 .git 或嵌套仓库能让 git 去执行里面配置的命令，所以明确指定 git 目录、关掉钩子和文件监视、不进嵌套仓库
const HARDENED = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'diff.ignoreSubmodules=all', '-c', 'submodule.recurse=false']

function hardened(args: string[]): { args: string[]; cwd?: string } {
  const i = args.slice(0, 2).indexOf('-C')
  if (i < 0) return { args: [...HARDENED, ...args] }
  const wt = args[i + 1]
  return { args: [...HARDENED, `--git-dir=${trustedGitDir(wt)}`, `--work-tree=${wt}`, ...args.slice(0, i), ...args.slice(i + 2)], cwd: wt }
}

async function git(args: string[], cwd?: string, secrets: string[] = []): Promise<string> {
  const safe = sandboxOn() ? hardened(args) : { args, cwd }
  const fullArgs = ['-c', 'credential.helper=', '-c', 'credential.interactive=false', ...safe.args]
  try {
    const { stdout, stderr } = await exec('git', fullArgs, {
      cwd: safe.cwd ?? cwd,
      timeout: 180_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GCM_PROVIDER: 'generic' }
    })
    return redact(stdout + stderr, secrets)
  } catch (e: any) {
    // 跳过 --literal-pathspecs、-C <目录> 这类全局参数，报出真正的子命令
    const sub = args.find((a, i) => !a.startsWith('-') && !['-C', '--git-dir'].includes(args[i - 1])) ?? args[0]
    throw new Error(redact(L({ zh: `git ${sub} 失败: ${e.stderr || e.message}`, en: `git ${sub} failed: ${e.stderr || e.message}` }), secrets))
  }
}

// 文件名列表用 -z 输出，文件名里有空格、中文也不会被转义
const nulList = (out: string) => out.split('\0').filter(Boolean)

// 分诊和修复可能同时拉同一个仓库，同一缓存仓库的 clone/fetch 排队执行，避免抢 git 锁
const cacheLocks = new Map<string, Promise<unknown>>()

function queued<T>(repoId: string, fn: () => Promise<T>): Promise<T> {
  const prev = cacheLocks.get(repoId) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(fn)
  cacheLocks.set(repoId, next)
  void next.catch(() => {}).finally(() => { if (cacheLocks.get(repoId) === next) cacheLocks.delete(repoId) })
  return next
}

export function ensureCache(repo: Repo, token: string): Promise<string> {
  return queued(repo.id, () => fetchCache(repo, token))
}

// 确保缓存里有这个提交。PR 合并后分支常被删掉，先按提交号拉，再试 refs 里给的引用（如 refs/pull/12/head）
export function ensureCommit(repo: Repo, cache: string, token: string, sha: string, refs: string[]): Promise<boolean> {
  const has = () => git(['--git-dir', cache, 'cat-file', '-e', `${sha}^{commit}`]).then(() => true, () => false)
  return queued(repo.id, async () => {
    if (await has()) return true
    const url = authedUrl(repo, token)
    for (const ref of [sha, ...refs]) {
      const ok = await git(['--git-dir', cache, 'fetch', '--no-tags', url, ref], undefined, tokenSecrets(token)).then(() => true, () => false)
      if (ok && await has()) return true
    }
    return false
  })
}

// 学习用：AI 提交自己的改动，以及合并时 PR 最终版本相对它的差异。
// 只比较 AI 改过的文件和之后 PR 分支上的提交改过的文件。沿第一父提交走、跳过合并提交：
// PR 分支合并过主分支时，主分支带进来的提交不算人工修改
export async function humanEdits(cache: string, aiSha: string, headSha: string): Promise<{ ai: string; human: string; files: string[] }> {
  const g = (args: string[]) => git(['--literal-pathspecs', '--git-dir', cache, ...args])
  const ai = await g(['show', '--format=', '--no-renames', aiSha])
  const aiFiles = nulList(await g(['diff-tree', '-z', '--no-commit-id', '--name-only', '-r', '--no-renames', aiSha]))
  const ancestor = await g(['merge-base', '--is-ancestor', aiSha, headSha]).then(() => true, () => false)
  const later = ancestor ? nulList(await g(['log', '-z', '--first-parent', '--no-merges', '--format=', '--name-only', '--no-renames', `${aiSha}..${headSha}`])) : []
  const files = [...new Set([...aiFiles, ...later])]
  const human = files.length ? await g(['diff', '--no-renames', aiSha, headSha, '--', ...files]) : ''
  return { ai, human, files }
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

// 沙箱里的代码可能留下只读目录，git 删不动，补一次权限再删
async function dropWorktree(cache: string, path: string): Promise<void> {
  await git(['--git-dir', cache, 'worktree', 'remove', '--force', path]).catch(() => {})
  if (!sandboxOn() || !existsSync(path)) return
  await exec('chmod', ['-R', 'u+rwX', path]).catch(() => {})
  rmSync(path, { recursive: true, force: true })
  await git(['--git-dir', cache, 'worktree', 'prune']).catch(() => {})
}

export async function createWorktree(repo: Repo, cache: string, incidentId: string): Promise<{ path: string; branch: string }> {
  const path = worktreePath(repo.id, incidentId)
  const branch = `autofix/inc-${incidentId.slice(-12)}`
  if (existsSync(path)) await dropWorktree(cache, path)
  await git(['--git-dir', cache, 'branch', '-D', branch]).catch(() => {})
  await git(['--git-dir', cache, 'worktree', 'add', '-b', branch, path, repo.default_branch])
  return { path, branch }
}

// 分诊、学习用的只读现场：游离 HEAD，不建分支；默认取默认分支最新代码
export async function createSnapshot(repo: Repo, cache: string, incidentId: string, ref = repo.default_branch, prefix = 'triage'): Promise<string> {
  const path = join(rootDir, 'workspaces', repo.id, `${prefix}-${incidentId}`)
  if (existsSync(path)) await dropWorktree(cache, path)
  await git(['--git-dir', cache, 'worktree', 'prune']).catch(() => {})
  await git(['--git-dir', cache, 'worktree', 'add', '--detach', path, ref])
  return path
}

export async function recentCommits(cache: string, branch: string, n: number): Promise<string> {
  return (await git(['--git-dir', cache, 'log', `-n${n}`, '--date=short', '--format=%h %ad %s', branch]).catch(() => '')).trim()
}

export async function removeWorktree(cache: string, path: string): Promise<void> {
  await dropWorktree(cache, path)
}

// 工作区里的嵌套 git 仓库。正常修复不会出现；没初始化的子模块不算
export async function nestedRepos(wt: string): Promise<string[]> {
  const untracked = (await untrackedFiles(wt)).filter(f => f.endsWith('/'))
  const links = nulList(await git(['-C', wt, 'ls-files', '-z', '--stage'])).filter(l => l.startsWith('160000 ')).map(l => l.slice(l.indexOf('\t') + 1))
  return [...untracked, ...links.filter(f => stateOf(wt, join(f, '.git')) !== null)]
}

// 装完依赖后收拾现场，免得装依赖的产物算成 AI 的改动：
// 被改动的已跟踪文件（比如锁文件）还原；新出现又没被 .gitignore 忽略的文件写进排除列表
export async function settleSetup(wt: string, cache: string): Promise<void> {
  await restoreFromIndex(wt, await changedVsIndex(wt))
  const extra = nulList(await git(['-C', wt, 'ls-files', '-z', '--others', '--exclude-standard', '--directory', '--no-empty-directory']))
  if (extra.length) addExclude(cache, extra.map(f => '/' + f.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ')))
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

// 工作区的 HEAD 没了（多半是 AI 动了 git）：只能重建工作区重新修复
export class BaselineLost extends Error {}

export async function stageAndDiff(wt: string): Promise<{ diff: string; files: string[] }> {
  try {
    await git(['-C', wt, 'rev-parse', '--verify', 'HEAD'])
  } catch {
    throw new BaselineLost(L({
      zh: 'worktree 基线丢失（HEAD 无效，可能被 AI 的 git 操作破坏），已中止',
      en: 'The worktree lost its baseline (HEAD is invalid, probably broken by a git command the AI ran). Stopped.'
    }))
  }
  await git(['-C', wt, 'add', '-A'])
  // 不做改名识别：挪走一个文件时旧路径也要出现在列表里，否则「禁止修改路径」查不到从受保护目录挪出去的文件
  const files = (await git(['-C', wt, 'diff', '--cached', '--name-only', '--no-renames'])).split('\n').map(s => s.trim()).filter(Boolean)
  if (files.length > 300) {
    throw new Error(L({
      zh: `暂存了 ${files.length} 个文件，疑似 git 索引被破坏（整棵仓库被当新增），已中止`,
      en: `${files.length} files were staged, so the git index looks broken (the whole repository shows up as new). Stopped.`
    }))
  }
  const diff = await git(['-C', wt, 'diff', '--cached'])
  return { diff, files }
}

// 暂存改动里去掉这些文件后的 diff，在 stageAndDiff 之后调用
export async function stagedDiffExcept(wt: string, paths: string[]): Promise<string> {
  return git(['-C', wt, 'diff', '--cached', '--', '.', ...paths.map(p => `:(exclude,literal)${p}`)])
}

// 换回修复后的版本失败：工作区状态不可信，修复流程必须中止
export class WorktreeNotRestored extends Error {}
const notRestored = () => L({
  zh: '复现核实后工作区没能还原成修复后的状态，已中止',
  en: 'The worktree couldn’t be restored to the fixed state after the reproduction check, so the fix was stopped'
})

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
  const contents = () => src.map(f => stateOf(wt, f))
  const before = contents()
  const swap = async (have: Set<string>, args: string[]) => {
    for (const f of src) if (!have.has(f)) removeIn(wt, f)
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
      throw new WorktreeNotRestored(`${notRestored()}${L({ zh: '：', en: ': ' })}${e instanceof Error ? e.message : e}`)
    }
    if (contents().some((c, i) => c !== before[i])) throw new WorktreeNotRestored(notRestored())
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

// 推送被拒是因为远端分支有了本地没有的提交（不是权限、保护分支之类的拒绝）
export const isOutdatedPush = (e: unknown): boolean =>
  /\[rejected\][^\n]*\((fetch first|non-fast-forward)\)/.test(e instanceof Error ? e.message : String(e))

const BOT = ['-c', 'user.name=healloop', '-c', 'user.email=healloop@localhost']

// 把工作区的提交变基到 base 上。顺利完成返回空数组；有冲突时停在冲突处，返回有冲突的文件。
// 其他原因失败（如有没提交的改动）放弃变基、回到原样后抛出
export async function startRebase(wt: string, base: string): Promise<string[]> {
  try {
    await git(['-C', wt, ...BOT, 'rebase', base])
    return []
  } catch (e) {
    const conflicted = nulList(await git(['-C', wt, 'diff', '--name-only', '-z', '--diff-filter=U']).catch(() => ''))
    if (conflicted.length) return conflicted
    await abortRebase(wt)
    throw e
  }
}

export async function abortRebase(wt: string): Promise<void> {
  await git(['-C', wt, 'rebase', '--abort']).catch(() => {})
}

// 冲突解决后：暂存全部改动，接着完成变基（提交说明沿用原来的）
export async function continueRebase(wt: string): Promise<void> {
  await git(['-C', wt, 'add', '-A'])
  await git(['-C', wt, ...BOT, '-c', 'core.editor=true', 'rebase', '--continue'])
}

// 某个提交的改动和改了哪些文件
export async function commitDiff(wt: string, sha: string): Promise<{ diff: string; files: string[] }> {
  const diff = await git(['-C', wt, 'show', '--format=', '--no-renames', sha])
  const files = nulList(await git(['-C', wt, 'diff-tree', '-z', '--no-commit-id', '--name-only', '-r', '--no-renames', sha]))
  return { diff, files }
}

// from 之后、to 为止的提交，一行一个
export async function logRange(wt: string, from: string, to: string, n = 20): Promise<string> {
  return (await git(['-C', wt, 'log', `-n${n}`, '--format=%h %s', `${from}..${to}`]).catch(() => '')).trim()
}

export async function resetHard(wt: string, sha: string): Promise<void> {
  await git(['-C', wt, 'reset', '--hard', sha])
}

export async function headMessage(wt: string): Promise<string> {
  return git(['-C', wt, 'log', '-1', '--format=%B'])
}

// 有没有没提交的改动（.git/info/exclude 里排除的技能、环境变量文件不算）
export async function isDirty(wt: string): Promise<boolean> {
  return (await git(['-C', wt, 'status', '--porcelain'])).trim() !== ''
}

export async function gitVersion(): Promise<string> {
  try {
    const { stdout } = await exec('git', ['--version'], { timeout: 10_000 })
    return stdout.trim()
  } catch {
    return ''
  }
}