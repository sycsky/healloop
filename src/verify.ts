import { execShell, tail } from './util.js'
import type { Repo } from './types.js'

export async function runVerify(repo: Repo, worktree: string, timeoutSec: number): Promise<{ ok: boolean; output: string }> {
  const cmds: [string, string][] = [
    ['build', repo.build_cmd],
    ['lint', repo.lint_cmd],
    ['test', repo.test_cmd]
  ]
  const active = cmds.filter(([, c]) => c.trim())
  if (!active.length) return { ok: true, output: '（未配置验证命令，跳过验证）' }
  let out = ''
  for (const [, cmd] of active) {
    out += `$ ${cmd}\n`
    const r = await execShell(cmd, { cwd: worktree, timeout: timeoutSec * 1000 })
    out += tail(r.stdout + r.stderr, 8000) + `\n[exit ${r.code}]\n\n`
    if (r.code !== 0) return { ok: false, output: out }
  }
  return { ok: true, output: out }
}