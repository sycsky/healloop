import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { initDb, setSetting } from '../src/db.js'
import * as git from '../src/git.js'
import { initSandbox } from '../src/sandbox.js'
import { SANDBOX_DEFAULTS, type Repo, type RepoSandbox } from '../src/types.js'

// 测试和假 docker 的临时文件都放在这一个目录里，退出时整个删掉
const scratch = mkdtempSync(join(tmpdir(), 'hl-test-'))
process.env.TMPDIR = scratch
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }))

export const sh = (cwd: string, cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd, encoding: 'utf8' })

// 新的数据目录，沙箱已打开
export function freshData(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hl-'))
  initDb(dir)
  git.initGit(dir)
  setSetting('sandbox', 'docker')
  setSetting('language', 'en')
  initSandbox(dir)
  return dir
}

export function makeRepo(dir: string, id: string, files: Record<string, string>, sandbox: Partial<RepoSandbox> = {}, more: Partial<Repo> = {}): Repo {
  const seed = join(dir, `seed-${id}`)
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(dirname(join(seed, f)), { recursive: true })
    writeFileSync(join(seed, f), c)
  }
  sh(seed, 'git', 'init', '-q', '-b', 'main')
  sh(seed, 'git', 'add', '-A')
  sh(seed, 'git', '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'init')
  return {
    id, name: id, url: seed, forge: '', token: '', default_branch: 'main', services: [], test_cmd: '', lint_cmd: '', build_cmd: '',
    policy: 'pr', deny_paths: [], tools: [], skills: [], rules: [], env: {}, sandbox: { ...SANDBOX_DEFAULTS, ...sandbox },
    max_daily_fixes: 5, enabled: 1, consecutive_fails: 0, last_failed_at: null, created_at: '', ...more
  }
}

export async function worktree(repo: Repo, id = 'inc_test'): Promise<string> {
  const cache = await git.ensureCache(repo, '')
  return (await git.createWorktree(repo, cache, id)).path
}
