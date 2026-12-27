import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { tail } from './util.js'
import { sandboxOn } from './db.js'
import { skillStub } from './relay.js'
import { writeIn } from './safefs.js'
import type { Repo, Skill } from './types.js'
import { L } from './i18n.js'

export function materializeSkills(worktree: string, repo: Repo, root = '.opencode/skills'): void {
  const boxed = sandboxOn()
  for (const s of repo.skills ?? []) {
    const dir = join(root, s.name)
    const fm = `---\nname: ${s.name}\ndescription: ${(s.description || s.name).replace(/\n/g, ' ')}\n---\n\n${s.doc.replaceAll('.opencode/skills/', `${root}/`)}\n`
    writeIn(worktree, join(dir, 'SKILL.md'), fm)
    writeIn(worktree, join(dir, 'script.mjs'), boxed ? skillStub(s.name) : s.script)
  }
  // 沙箱里的技能由 healloop 在外面代跑，数据库密码这些配置不写进代码目录
  if (!boxed) writeIn(worktree, '.devops-env.json', JSON.stringify(repo.env ?? {}, null, 2))
}

export async function runSkill(repo: Repo, skill: Skill, args: any): Promise<{ ok: boolean; output: string }> {
  const dir = join(tmpdir(), `ad-skill-${randomBytes(6).toString('hex')}`)
  mkdirSync(dir, { recursive: true })
  const argsJson = JSON.stringify(args ?? {})
  writeFileSync(join(dir, '.devops-env.json'), JSON.stringify(repo.env ?? {}, null, 2))
  writeFileSync(join(dir, 'script.mjs'), skill.script)
  try {
    const result = await new Promise<{ out: string; err: string; code: number }>((resolve, reject) => {
      const child = spawn(process.execPath, ['script.mjs', argsJson], {
        cwd: dir,
        env: { ...process.env, TOOL_ARGS: argsJson },
        windowsHide: true
      })
      let out = ''
      let err = ''
      const timer = setTimeout(() => child.kill('SIGKILL'), 30_000)
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { err += d })
      child.on('close', code => { clearTimeout(timer); resolve({ out, err, code: code ?? -1 }) })
      child.on('error', e => { clearTimeout(timer); reject(e) })
    })
    if (result.code !== 0) return { ok: false, output: L({ zh: `脚本退出码 ${result.code}: `, en: `The script exited with code ${result.code}: ` }) + tail(result.err || result.out, 800) }
    return { ok: true, output: tail(result.out.trim() || L({ zh: '（脚本无输出）', en: '(The script printed nothing)' }), 12_000) }
  } catch (e) {
    return { ok: false, output: e instanceof Error ? e.message : String(e) }
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}