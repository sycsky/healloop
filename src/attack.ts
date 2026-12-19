import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import picomatch from 'picomatch'
import * as git from './git.js'
import { execShell, tail } from './util.js'
import type { Repro } from './repro.js'

// 对抗测试：修复通过验证后，另开会话专门写测试证明修复不完整。
// 攻击者只能新建测试文件；它的测试在修复后的代码上失败，就交给修复引擎补；
// 修复引擎不认同且测试仍失败的，不提交这些测试，在 PR 里列为「有争议」交给人判断

export type AttackStatus = 'held' | 'found_and_fixed' | 'disputed' | 'skipped' | 'errored'

export interface Attack {
  status: AttackStatus
  reason: string
  command?: string
  // 随修复一起提交的对抗测试
  files?: string[]
  // 有争议、没有提交的对抗测试
  dropped?: string[]
  findings?: string[]
  // 有争议的测试内容，给人判断用
  snippets?: Record<string, string>
  output?: string
}

export type AttackDeclaration =
  | { kind: 'attack'; command: string; files: string[]; findings: string[] }
  | { kind: 'none'; reason: string }
  | { kind: 'invalid'; reason: string }

export function attackPrompt(opts: { error: string; payload: string; diff: string; testCmd: string; repro: Repro | null; rules: string }): string {
  return [
    '你是测试攻击者。另一个 AI 刚修复了下面的线上错误，改动已经通过了测试。你的任务是写测试证明这个修复不完整：找出它没覆盖到的情况。你没有参与修复，不要假设改动是对的。',
    '',
    '## 线上错误',
    opts.error,
    opts.payload ? `原始日志:\n${tail(opts.payload, 2000)}` : '',
    '',
    '## 修复改动',
    '```diff',
    tail(opts.diff, 12000),
    '```',
    opts.repro?.files?.length ? `\n修复者已经写了复现测试：${opts.repro.files.join(', ')}，不要重复它覆盖的情况。` : '',
    opts.rules ? `\n${opts.rules}` : '',
    '',
    '## 找漏洞的方向',
    '1. 同一个根因的其他输入：别的字段为空或缺失、空集合、边界值、类型不同的值',
    '2. 被修改函数的其他调用方、同一逻辑的其他入口',
    '3. 修复引入的新问题：改变了原本正常输入的行为、吞掉了本该抛出的异常、返回值语义变了',
    '',
    '## 要求',
    '- 只新建测试文件，不要修改任何已有文件（改动会被撤销），不要改业务代码',
    '- 用仓库现有的测试框架和写法；用构造的数据，不连接线上服务，不写入线上真实数据',
    '- 每个测试的预期必须是正确的业务行为。拿不准正确行为是什么时不要写',
    `- 写完运行它们${opts.testCmd ? `（完整测试命令是 \`${opts.testCmd}\`，你只需要运行自己的测试）` : ''}，只保留有意义的：揭示问题的（失败）和值得留作回归的（通过）`,
    '- 禁止执行任何 git 写操作',
    '',
    '回复末尾按以下格式输出：',
    '<attack>{"command": "只运行你新增测试的命令", "files": ["新增的测试文件"], "findings": ["每个失败的测试揭示了什么问题"]}</attack>',
    '找不到值得写的测试时输出 <no-attack>原因</no-attack>。'
  ].filter(Boolean).join('\n')
}

export function parseAttack(text: string): AttackDeclaration | null {
  const last = (re: RegExp) => [...text.matchAll(re)].pop()?.[1]
  const none = last(/<no-attack>\s*([\s\S]*?)\s*<\/no-attack>/g)
  const raw = last(/<attack>\s*([\s\S]*?)\s*<\/attack>/g)
  if (none != null && (raw == null || text.lastIndexOf('<no-attack>') > text.lastIndexOf('<attack>'))) {
    return { kind: 'none', reason: none.slice(0, 600) || '未说明原因' }
  }
  if (raw == null) return null
  try {
    const j = JSON.parse(raw) as { command?: unknown; files?: unknown; findings?: unknown }
    const command = typeof j.command === 'string' ? j.command.trim() : ''
    const files = Array.isArray(j.files) ? j.files.map(f => String(f).trim().replace(/^\.\//, '')).filter(Boolean).slice(0, 20) : []
    const findings = Array.isArray(j.findings) ? j.findings.map(f => String(f).slice(0, 300)).slice(0, 10) : []
    if (!command || command.length > 500) return { kind: 'invalid', reason: '对抗测试说明里没有可运行的命令' }
    if (!files.length) return { kind: 'invalid', reason: '对抗测试说明里没有列出测试文件' }
    return { kind: 'attack', command, files, findings }
  } catch {
    return { kind: 'invalid', reason: '对抗测试说明不是合法的 JSON' }
  }
}

export function attackFeedback(a: { command: string; files: string[]; findings: string[] }, output: string): string {
  return [
    '另一位测试人员针对你的修复写了对抗测试，在修复后的代码上失败了，说明修复可能不完整：',
    ...(a.findings.length ? a.findings.map(f => `- ${f}`) : ['- （对方没有说明）']),
    `测试文件：${a.files.join(', ')}；运行命令：\`${a.command}\``,
    `输出（末尾）：\n${tail(output, 3000)}`,
    '请修正业务代码让这些测试通过，不要修改这些测试文件（改了也会被还原）。',
    '如果你认为某个测试的预期本身不对，不用迁就它，在回复末尾用 <dispute>理由</dispute> 说明。禁止执行任何 git 写操作。'
  ].join('\n')
}

export const parseDispute = (text: string) => [...text.matchAll(/<dispute>\s*([\s\S]*?)\s*<\/dispute>/g)].pop()?.[1]?.slice(0, 600)

export const stripAttackTags = (text: string) => text.replace(/<dispute>[\s\S]*?<\/dispute>/g, '')

export function attackLabel(a: Attack): string {
  return {
    held: '没有攻破',
    found_and_fixed: '发现漏洞，已补修',
    disputed: '有争议，需要人判断',
    skipped: '没有写测试',
    errored: '没做成'
  }[a.status]
}

// 代码块围栏要比内容里最长的一串反引号还长
const fence = (s: string) => '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map(m => m[0].length + 1)))

// PR 描述里的「对抗测试」一节
export function attackSection(a: Attack): string {
  const out = [`\n## 对抗测试：${attackLabel(a)}`, a.reason]
  if (a.findings?.length) out.push('', ...a.findings.map(f => `- ${f}`))
  if (a.files?.length) out.push('', `随修复提交的测试：${a.files.map(f => `\`${f}\``).join('、')}`)
  if (a.dropped?.length) {
    out.push('', `下面的测试在修复后仍然失败，没有提交，请人工判断是测试预期不对还是修复不完整：`)
    for (const [f, c] of Object.entries(a.snippets ?? {})) {
      const fc = fence(c)
      out.push(`<details><summary>${f}</summary>\n\n${fc}\n${c}\n${fc}\n</details>`)
    }
  }
  return out.join('\n')
}

// 跑一轮对抗测试。attacker 在新会话里写测试；fixer 是修复引擎原来的会话，测试失败时让它补修。
// 测试通过就随修复提交作回归测试；补不好或修复引擎不认同的不提交，列为有争议
export async function runAttack(o: {
  wt: string; diff: string; error: string; payload: string; testCmd: string; repro: Repro | null; rules: string
  denyPaths: string[]; timeoutSec: number; log: (l: string) => void
  attacker: (prompt: string) => Promise<{ text: string }>
  fixer: (prompt: string) => Promise<{ text: string }>
}): Promise<Attack> {
  const { wt, log } = o
  const untrackedBefore = new Set(await git.untrackedFiles(wt))
  const remove = (files: string[]) => { for (const f of files) rmSync(join(wt, f), { force: true }) }
  // 攻击者只许新建文件：已有文件的改动一律还原，没声明的新文件一律删掉
  const cleanup = async (keep: string[]) => {
    const touched = await git.changedVsIndex(wt)
    await git.restoreFromIndex(wt, touched)
    if (touched.length) log(`[attack] 还原攻击者改动的已有文件：${touched.join(', ')}`)
    const fresh = (await git.untrackedFiles(wt)).filter(f => !untrackedBefore.has(f))
    remove(fresh.filter(f => !keep.includes(f)))
    return fresh.filter(f => keep.includes(f))
  }
  let text: string
  try {
    text = (await o.attacker(attackPrompt({ error: o.error, payload: o.payload, diff: o.diff, testCmd: o.testCmd, repro: o.repro, rules: o.rules }))).text
  } catch (err) {
    await cleanup([])
    return { status: 'errored', reason: `攻击者调用失败：${err instanceof Error ? err.message : String(err)}`.slice(0, 600) }
  }
  const decl = parseAttack(text)
  const denied = (f: string) => o.denyPaths.some(p => picomatch(p, { dot: true })(f))
  const files = await cleanup(decl?.kind === 'attack' ? decl.files.filter(f => !denied(f)) : [])
  if (!decl) return { status: 'errored', reason: '攻击者没有给出对抗测试说明' }
  if (decl.kind === 'none') return { status: 'skipped', reason: decl.reason }
  if (decl.kind === 'invalid') return { status: 'errored', reason: decl.reason }
  if (!files.length) return { status: 'errored', command: decl.command, reason: `声明的测试文件不是这次新建的，或在禁止修改的路径里：${decl.files.join(', ')}` }

  const base = { command: decl.command, files, findings: decl.findings }
  const exec = () => execShell(decl.command, { cwd: wt, timeout: o.timeoutSec * 1000 })
  log(`[attack] 在修复后的代码上运行对抗测试：${decl.command}`)
  const first = await exec()
  const firstOut = tail(first.stdout + first.stderr, 6000)
  if (first.code === 127) {
    remove(files)
    return { ...base, files: [], status: 'errored', reason: '对抗测试命令在服务器上找不到', output: firstOut }
  }
  if (first.code === 0) {
    return { ...base, findings: [], status: 'held', reason: `${files.length} 个对抗测试文件都通过了，随修复一起提交作为回归测试` }
  }

  log('[attack] 对抗测试失败，交给修复引擎补修…')
  const saved = new Map(files.map(f => [f, readFileSync(join(wt, f))]))
  const reply = await o.fixer(attackFeedback({ command: decl.command, files, findings: decl.findings }, firstOut))
  // 测试以攻击者写的为准，修复引擎改了也还原
  for (const [f, c] of saved) {
    mkdirSync(dirname(join(wt, f)), { recursive: true })
    writeFileSync(join(wt, f), c)
  }
  const second = await exec()
  if (second.code === 0) {
    return { ...base, status: 'found_and_fixed', reason: '对抗测试发现修复不完整，修复引擎已补修，测试随修复一起提交', output: firstOut }
  }
  const dispute = parseDispute(reply.text)
  remove(files)
  return {
    ...base, files: [], dropped: files, status: 'disputed',
    snippets: Object.fromEntries([...saved].map(([f, c]) => [f, tail(c.toString('utf8'), 4000)])),
    reason: dispute ? `修复引擎认为测试的预期不对：${dispute}` : '修复引擎补修后对抗测试仍然失败',
    output: tail(second.stdout + second.stderr, 6000)
  }
}
