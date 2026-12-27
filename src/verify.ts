import { runCommand } from './sandbox.js'
import { execShell, tail } from './util.js'
import type { Repo } from './types.js'
import { L } from './i18n.js'

// cmd.exe 没有专用退出码，提示文字又随系统语言和编码变化，直接查第一个命令在不在
async function missingOnWindows(cmd: string): Promise<boolean> {
  const name = cmd.trim().split(/\s+/)[0]
  if (!/^[\w.-]+$/.test(name) || ['cd', 'set', 'call', 'if', 'for', 'echo', 'type', 'dir'].includes(name.toLowerCase())) return false
  return (await execShell(`where ${name}`, { timeout: 15_000 })).code !== 0
}

export async function runVerify(repo: Repo, worktree: string, timeoutSec: number, log?: (line: string) => void): Promise<{ ok: boolean; output: string; missing?: boolean }> {
  const cmds: [string, string][] = [
    ['build', repo.build_cmd],
    ['lint', repo.lint_cmd],
    ['test', repo.test_cmd]
  ]
  const active = cmds.filter(([, c]) => c.trim())
  if (!active.length) return { ok: true, output: L({ zh: '（未配置验证命令，跳过验证）', en: '(No check commands configured, so checks were skipped)' }) }
  let out = ''
  for (const [, cmd] of active) {
    out += `$ ${cmd}\n`
    const r = await runCommand(repo, cmd, { cwd: worktree, timeout: timeoutSec * 1000, log })
    out += tail(r.stdout + r.stderr, 8000) + `\n[exit ${r.code}]\n\n`
    if (r.code !== 0) {
      // sh 用 127 表示找不到命令
      const missing = r.code === 127 || (process.platform === 'win32' && await missingOnWindows(cmd))
      return { ok: false, output: out, missing }
    }
  }
  return { ok: true, output: out }
}