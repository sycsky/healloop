import picomatch from 'picomatch'
import * as git from './git.js'
import { isPlainFile, readIn, removeIn, writeIn } from './safefs.js'
import { notFound, SandboxError } from './sandbox.js'
import { tail } from './util.js'
import { L } from './i18n.js'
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

// task：改动是为了实现需求，找的是需求没做到或做错的地方
export function attackPrompt(opts: { error: string; payload: string; task?: { title: string; description: string }; diff: string; testCmd: string; repro: Repro | null; rules: string }): string {
  const task = opts.task
  return L({
    zh: [
      task ? '你是测试攻击者。另一个 AI 刚实现了下面的需求，改动已经通过了测试。你的任务是写测试证明这个实现不完整或有错：找出它没覆盖到的情况。你没有参与开发，不要假设改动是对的。'
        : '你是测试攻击者。另一个 AI 刚修复了下面的线上错误，改动已经通过了测试。你的任务是写测试证明这个修复不完整：找出它没覆盖到的情况。你没有参与修复，不要假设改动是对的。',
      '',
      ...(task ? [`## 需求：${task.title}`, task.description] : [
        '## 线上错误',
        opts.error,
        opts.payload ? `原始日志:\n${tail(opts.payload, 2000)}` : ''
      ]),
      '',
      task ? '## 改动' : '## 修复改动',
      '```diff',
      tail(opts.diff, 12000),
      '```',
      opts.repro?.files?.length ? `\n修复者已经写了复现测试：${opts.repro.files.join(', ')}，不要重复它覆盖的情况。` : '',
      opts.rules ? `\n${opts.rules}` : '',
      '',
      '## 找漏洞的方向',
      ...(task ? [
        '1. 需求里写到、但没实现或实现得不对的行为',
        '2. 新功能的边界输入：空值、缺失字段、空集合、边界值、非法输入',
        '3. 改动对已有功能的影响：原本正常的调用方、默认行为、返回值语义有没有变'
      ] : [
        '1. 同一个根因的其他输入：别的字段为空或缺失、空集合、边界值、类型不同的值',
        '2. 被修改函数的其他调用方、同一逻辑的其他入口',
        '3. 修复引入的新问题：改变了原本正常输入的行为、吞掉了本该抛出的异常、返回值语义变了'
      ]),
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
    ],
    en: [
      task ? 'You are a test attacker. Another AI just implemented the requirement below, and the change already passes the tests. Your job is to write tests that prove the implementation is incomplete or wrong: find the cases it doesn’t cover. You took no part in building it, so don’t assume the change is right.'
        : 'You are a test attacker. Another AI just fixed the production error below, and the change already passes the tests. Your job is to write tests that prove the fix is incomplete: find the cases it doesn’t cover. You took no part in the fix, so don’t assume the change is right.',
      '',
      ...(task ? [`## Requirement: ${task.title}`, task.description] : [
        '## Production error',
        opts.error,
        opts.payload ? `Raw log:\n${tail(opts.payload, 2000)}` : ''
      ]),
      '',
      task ? '## The change' : '## The fix',
      '```diff',
      tail(opts.diff, 12000),
      '```',
      opts.repro?.files?.length ? `\nThe fixer already wrote a reproduction test: ${opts.repro.files.join(', ')}. Don’t repeat the cases it covers.` : '',
      opts.rules ? `\n${opts.rules}` : '',
      '',
      '## Where to look for gaps',
      ...(task ? [
        '1. Behavior the requirement asks for that is missing or wrong',
        '2. Edge inputs to the new feature: empty or missing values, empty collections, boundary values, invalid input',
        '3. Effects on existing features: whether callers that used to work, default behavior or the meaning of return values changed'
      ] : [
        '1. Other inputs with the same root cause: other fields that are empty or missing, empty collections, boundary values, values of a different type',
        '2. Other callers of the changed functions, and other entry points into the same logic',
        '3. New problems the fix introduced: changed behavior for inputs that used to work, swallowed exceptions that should be thrown, a changed meaning of return values'
      ]),
      '',
      '## Rules',
      '- Only create new test files. Don’t modify any existing file (changes will be reverted), and don’t change business code',
      '- Use the repository’s existing test framework and style. Use constructed data; don’t connect to production services or write real production data',
      '- Every test must expect the correct business behavior. If you aren’t sure what the correct behavior is, don’t write that test',
      `- Run them when you’re done${opts.testCmd ? ` (the full test command is \`${opts.testCmd}\`; you only need to run your own tests)` : ''}, and keep only the meaningful ones: those that reveal a problem (failing) and those worth keeping as regression tests (passing)`,
      '- Don’t run any git write operations',
      '',
      'End your reply with this format, writing findings in English:',
      '<attack>{"command": "a command that runs only the tests you added", "files": ["the test files you added"], "findings": ["what problem each failing test reveals"]}</attack>',
      'If you can’t find any test worth writing, output <no-attack>reason</no-attack>.'
    ]
  }).filter(Boolean).join('\n')
}

export function parseAttack(text: string): AttackDeclaration | null {
  const last = (re: RegExp) => [...text.matchAll(re)].pop()?.[1]
  const none = last(/<no-attack>\s*([\s\S]*?)\s*<\/no-attack>/g)
  const raw = last(/<attack>\s*([\s\S]*?)\s*<\/attack>/g)
  if (none != null && (raw == null || text.lastIndexOf('<no-attack>') > text.lastIndexOf('<attack>'))) {
    return { kind: 'none', reason: none.slice(0, 600) || L({ zh: '未说明原因', en: 'No reason given' }) }
  }
  if (raw == null) return null
  try {
    const j = JSON.parse(raw) as { command?: unknown; files?: unknown; findings?: unknown }
    const command = typeof j.command === 'string' ? j.command.trim() : ''
    const files = Array.isArray(j.files) ? j.files.map(f => String(f).trim().replace(/^\.\//, '')).filter(Boolean).slice(0, 20) : []
    const findings = Array.isArray(j.findings) ? j.findings.map(f => String(f).slice(0, 300)).slice(0, 10) : []
    if (!command || command.length > 500) {
      return { kind: 'invalid', reason: L({ zh: '对抗测试说明里没有可运行的命令', en: 'The adversarial test notes contain no runnable command' }) }
    }
    if (!files.length) return { kind: 'invalid', reason: L({ zh: '对抗测试说明里没有列出测试文件', en: 'The adversarial test notes list no test files' }) }
    return { kind: 'attack', command, files, findings }
  } catch {
    return { kind: 'invalid', reason: L({ zh: '对抗测试说明不是合法的 JSON', en: 'The adversarial test notes aren’t valid JSON' }) }
  }
}

export function attackFeedback(a: { command: string; files: string[]; findings: string[] }, output: string): string {
  return L({
    zh: [
      '另一位测试人员针对你的修复写了对抗测试，在修复后的代码上失败了，说明修复可能不完整：',
      ...(a.findings.length ? a.findings.map(f => `- ${f}`) : ['- （对方没有说明）']),
      `测试文件：${a.files.join(', ')}；运行命令：\`${a.command}\``,
      `输出（末尾）：\n${tail(output, 3000)}`,
      '请修正业务代码让这些测试通过，不要修改这些测试文件（改了也会被还原）。',
      '如果你认为某个测试的预期本身不对，不用迁就它，在回复末尾用 <dispute>理由</dispute> 说明。禁止执行任何 git 写操作。'
    ],
    en: [
      'Another tester wrote adversarial tests for your fix. They fail on the fixed code, which suggests the fix may be incomplete:',
      ...(a.findings.length ? a.findings.map(f => `- ${f}`) : ['- (the tester gave no explanation)']),
      `Test files: ${a.files.join(', ')}; command: \`${a.command}\``,
      `Output (end):\n${tail(output, 3000)}`,
      'Fix the business code so these tests pass. Don’t modify these test files (any change will be reverted).',
      'If you think a test expects the wrong behavior, don’t bend to it: explain why at the end of your reply with <dispute>reason</dispute>. Don’t run any git write operations.'
    ]
  }).join('\n')
}

export const parseDispute = (text: string) => [...text.matchAll(/<dispute>\s*([\s\S]*?)\s*<\/dispute>/g)].pop()?.[1]?.slice(0, 600)

export const stripAttackTags = (text: string) => text.replace(/<dispute>[\s\S]*?<\/dispute>/g, '')

export function attackLabel(a: Attack): string {
  return L({
    zh: {
      held: '没有攻破',
      found_and_fixed: '发现漏洞，已补修',
      disputed: '有争议，需要人判断',
      skipped: '没有写测试',
      errored: '没做成'
    },
    en: {
      held: 'Held up',
      found_and_fixed: 'Gap found and fixed',
      disputed: 'Disputed, needs a human',
      skipped: 'No tests written',
      errored: 'Didn’t complete'
    }
  })[a.status]
}

// 测试随修复提交时触发了护栏（禁止路径、疑似密钥）：测试改记为没提交，修复照常继续。调用方负责删掉文件
export function blockAttack(a: Attack, why: string): Attack {
  const files = a.files ?? []
  const n = files.length
  return {
    ...a, files: [], dropped: [...(a.dropped ?? []), ...files],
    reason: a.status === 'found_and_fixed'
      ? L({
        zh: `对抗测试发现修复不完整，修复引擎已补修；测试触发护栏，没有提交：${why}`,
        en: `The adversarial tests found a gap in the fix and the fixing engine patched it, but the tests tripped a guardrail and weren’t committed: ${why}`
      })
      : L({
        zh: `${n} 个对抗测试文件都通过了，但触发护栏，没有提交：${why}`,
        en: `${n === 1 ? 'The adversarial test file passes' : `All ${n} adversarial test files pass`}, but they tripped a guardrail and weren’t committed: ${why}`
      })
  }
}

// 代码块围栏要比内容里最长的一串反引号还长
const fence = (s: string) => '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map(m => m[0].length + 1)))

// PR 描述里的「对抗测试」一节
export function attackSection(a: Attack): string {
  const w = L({
    zh: {
      title: '对抗测试：',
      committed: '随修复提交的测试：',
      sep: '、',
      dropped: '下面的测试在修复后仍然失败，没有提交，请人工判断是测试预期不对还是修复不完整：',
      blocked: '触发护栏、没有随修复提交的测试：'
    },
    en: {
      title: 'Adversarial tests: ',
      committed: 'Tests committed with the fix: ',
      sep: ', ',
      dropped: 'The tests below still fail after the fix and were not committed. Please decide whether the tests expect the wrong behavior or the fix is incomplete:',
      blocked: 'Tests that tripped a guardrail and were not committed with the fix: '
    }
  })
  const out = [`\n## ${w.title}${attackLabel(a)}`, a.reason]
  if (a.findings?.length) out.push('', ...a.findings.map(f => `- ${f}`))
  if (a.files?.length) out.push('', `${w.committed}${a.files.map(f => `\`${f}\``).join(w.sep)}`)
  // 有争议时测试全部不提交；其他状态下没提交的，只可能是随修复提交时被护栏拦下的，它们是通过了的
  if (a.dropped?.length && a.status !== 'disputed') {
    out.push('', `${w.blocked}${a.dropped.map(f => `\`${f}\``).join(w.sep)}`)
  } else if (a.dropped?.length) {
    out.push('', w.dropped)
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
  wt: string; diff: string; error: string; payload: string; task?: { title: string; description: string }; testCmd: string; repro: Repro | null; rules: string
  denyPaths: string[]; log: (l: string) => void
  attacker: (prompt: string) => Promise<{ text: string }>
  fixer: (prompt: string) => Promise<{ text: string }>
  // 在工作区里运行一条命令
  exec: (command: string) => Promise<{ stdout: string; stderr: string; code: number }>
}): Promise<Attack> {
  const { wt, log } = o
  const untrackedBefore = new Set(await git.untrackedFiles(wt))
  const remove = (files: string[]) => { for (const f of files) removeIn(wt, f) }
  // 攻击者只许新建文件：已有文件的改动一律还原，没声明的新文件一律删掉
  const cleanup = async (keep: string[]) => {
    const touched = await git.changedVsIndex(wt)
    await git.restoreFromIndex(wt, touched)
    if (touched.length) {
      log(L({ zh: `[attack] 还原攻击者改动的已有文件：${touched.join(', ')}`, en: `[attack] Restored existing files the attacker changed: ${touched.join(', ')}` }))
    }
    const fresh = (await git.untrackedFiles(wt)).filter(f => !untrackedBefore.has(f))
    // 软链接不算测试文件：它的内容会读出来写进 PR，可能指向服务器上的其他文件
    const kept = fresh.filter(f => keep.includes(f) && isPlainFile(wt, f))
    remove(fresh.filter(f => !kept.includes(f)))
    return kept
  }
  let text: string
  try {
    text = (await o.attacker(attackPrompt({ error: o.error, payload: o.payload, task: o.task, diff: o.diff, testCmd: o.testCmd, repro: o.repro, rules: o.rules }))).text
  } catch (err) {
    if (err instanceof SandboxError) throw err
    await cleanup([])
    const msg = err instanceof Error ? err.message : String(err)
    return { status: 'errored', reason: L({ zh: `攻击者调用失败：${msg}`, en: `The attacking AI call failed: ${msg}` }).slice(0, 600) }
  }
  const decl = parseAttack(text)
  const denied = (f: string) => o.denyPaths.some(p => picomatch(p, { dot: true })(f))
  const files = await cleanup(decl?.kind === 'attack' ? decl.files.filter(f => !denied(f)) : [])
  if (!decl) return { status: 'errored', reason: L({ zh: '攻击者没有给出对抗测试说明', en: 'The attacking AI didn’t describe its adversarial tests' }) }
  if (decl.kind === 'none') return { status: 'skipped', reason: decl.reason }
  if (decl.kind === 'invalid') return { status: 'errored', reason: decl.reason }
  if (!files.length) {
    return {
      status: 'errored',
      command: decl.command,
      reason: L({
        zh: `声明的测试文件不是这次新建的，或在禁止修改的路径里：${decl.files.join(', ')}`,
        en: `The declared test files weren’t created in this run, or are in protected paths: ${decl.files.join(', ')}`
      })
    }
  }

  const base = { command: decl.command, files, findings: decl.findings }
  const exec = () => o.exec(decl.command)
  log(L({ zh: `[attack] 在修复后的代码上运行对抗测试：${decl.command}`, en: `[attack] Running the adversarial tests on the fixed code: ${decl.command}` }))
  const first = await exec()
  const firstOut = tail(first.stdout + first.stderr, 6000)
  if (first.code === 127) {
    remove(files)
    return { ...base, files: [], status: 'errored', reason: notFound(L({ zh: '对抗测试命令', en: 'The adversarial test command' })), output: firstOut }
  }
  if (first.code === 0) {
    const n = files.length
    return {
      ...base,
      findings: [],
      status: 'held',
      reason: L({
        zh: `${n} 个对抗测试文件都通过了，随修复一起提交作为回归测试`,
        en: `${n === 1 ? 'The adversarial test file passes' : `All ${n} adversarial test files pass`}; committed with the fix as regression tests`
      })
    }
  }

  log(L({ zh: '[attack] 对抗测试失败，交给修复引擎补修…', en: '[attack] The adversarial tests failed; handing them to the fixing engine to patch…' }))
  const saved = new Map(files.map(f => [f, readIn(wt, f)]))
  const reply = await o.fixer(attackFeedback({ command: decl.command, files, findings: decl.findings }, firstOut))
  // 测试以攻击者写的为准，修复引擎改了也还原
  for (const [f, c] of saved) {
    removeIn(wt, f)
    writeIn(wt, f, c)
  }
  const second = await exec()
  if (second.code === 0) {
    return {
      ...base,
      status: 'found_and_fixed',
      reason: L({
        zh: '对抗测试发现修复不完整，修复引擎已补修，测试随修复一起提交',
        en: 'The adversarial tests found a gap in the fix. The fixing engine patched it, and the tests are committed with the fix.'
      }),
      output: firstOut
    }
  }
  const dispute = parseDispute(reply.text)
  remove(files)
  return {
    ...base, files: [], dropped: files, status: 'disputed',
    snippets: Object.fromEntries([...saved].map(([f, c]) => [f, tail(c.toString('utf8'), 4000)])),
    reason: dispute
      ? L({ zh: `修复引擎认为测试的预期不对：${dispute}`, en: `The fixing engine thinks the tests expect the wrong behavior: ${dispute}` })
      : L({ zh: '修复引擎补修后对抗测试仍然失败', en: 'The adversarial tests still fail after the fixing engine’s follow-up fix' }),
    output: tail(second.stdout + second.stderr, 6000)
  }
}
