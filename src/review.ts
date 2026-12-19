import { tail } from './util.js'
import { L } from './i18n.js'
import type { Attack } from './attack.js'
import type { Repro } from './repro.js'

// 推送前的独立 AI 审查：全新会话、只读，看不到修复过程中的思路

export interface Verdict {
  pass: boolean
  // 审查本身没做成（调用失败、输出无法解析等），按不通过处理
  errored?: boolean
  summary: string
  issues: string[]
}

// task：改动是为了实现需求，不是修线上错误，审查对照需求原文
export function reviewPrompt(opts: { error: string; payload: string; task?: { title: string; description: string }; diff: string; testCmd: string; repro?: Repro | null; attack?: Attack | null; rules?: string }): string {
  const a = opts.attack
  const task = opts.task
  return L({
    zh: [
      task ? '你是代码审查员。另一个 AI 为下面的需求提交了改动，请独立审查它能否合入。你没有参与开发，不要假设改动是对的。'
        : '你是代码审查员。另一个 AI 为下面的线上错误提交了改动，请独立审查它能否合入。你没有参与修复，不要假设改动是对的。',
      '',
      ...(task ? [`## 需求：${task.title}`, task.description] : [
        '## 线上错误',
        opts.error,
        opts.payload ? `原始日志:\n${tail(opts.payload, 3000)}` : ''
      ]),
      '',
      '## 待审查的改动',
      '```diff',
      opts.diff,
      '```',
      '',
      '## 审查要点',
      task ? '1. 需求是否完整、正确地实现了：有没有遗漏或做错的地方，有没有超出需求范围的改动'
        : '1. 错误的根因是否真的修复了，而不是用吞异常、跳过逻辑、写死返回值等方式掩盖',
      '2. 是否破坏了其他功能：搜索被改函数、字段、接口的所有调用方，检查返回值、异常、默认值、边界行为的变化会不会影响它们',
      '3. 是否为了让测试通过而删改了测试或放宽了校验',
      '4. 是否引入安全问题或数据损坏风险',
      opts.repro?.files?.length ? `5. 复现测试（${opts.repro.files.join(', ')}）是否真的调用了出错的代码路径、用的是构造数据而不是线上真实数据，而不是在测试里自己抛出同样的异常` : '',
      opts.repro?.status === 'reproduced' ? `healloop 已独立核实：这个测试在修复前的代码上失败、失败方式与线上一致，修复后通过。` : '',
      a?.files?.length ? `另一位测试人员针对这个${task ? '改动' : '修复'}写了对抗测试（${a.files.join(', ')}），${a.status === 'found_and_fixed' ? `最初发现了漏洞，${task ? '改动' : '修复'}已据此补修，` : ''}现在都能通过。` : '',
      a?.status === 'disputed' ? [
        `6. 对抗测试有争议：下面的测试在改动后的代码上仍然失败，没有随改动提交。${a.reason}`,
        ...(a.findings ?? []).map(f => `   - 测试人员的说法：${f}`),
        ...Object.entries(a.snippets ?? {}).map(([f, c]) => `   测试 ${f}:\n\`\`\`\n${c}\n\`\`\``),
        `   请判断测试的预期是否是正确的业务行为：如果是，说明${task ? '实现' : '修复'}不完整，判不通过并写进 issues；如果测试本身不对，在 summary 里说明。`
      ].join('\n') : '',
      opts.rules ?? '',
      opts.testCmd ? `测试命令 \`${opts.testCmd}\` 已经通过，但测试不一定覆盖到受影响的地方。` : '本仓库没有配置测试命令，改动未经任何测试验证。',
      '',
      '只读代码，禁止修改、创建、删除任何文件，禁止执行 git 写操作。',
      '只有会造成实际问题时才判不通过；命名、风格之类的意见不算。',
      '回复末尾必须按以下格式给出结论：',
      '<review>{"pass": true 或 false, "summary": "一两句话结论", "issues": ["具体问题，指明文件和受影响的功能"]}</review>'
    ],
    en: [
      task ? 'You are a code reviewer. Another AI submitted the change below for a requirement. Review on your own whether it can be merged. You took no part in building it, so don’t assume the change is right.'
        : 'You are a code reviewer. Another AI submitted the change below for a production error. Review on your own whether it can be merged. You took no part in the fix, so don’t assume the change is right.',
      '',
      ...(task ? [`## Requirement: ${task.title}`, task.description] : [
        '## Production error',
        opts.error,
        opts.payload ? `Raw log:\n${tail(opts.payload, 3000)}` : ''
      ]),
      '',
      '## Change to review',
      '```diff',
      opts.diff,
      '```',
      '',
      '## What to check',
      task ? '1. Whether the requirement is fully and correctly implemented: anything missing or wrong, and any change that goes beyond what was asked'
        : '1. Whether the root cause is really fixed, rather than hidden by swallowing exceptions, skipping logic, hard-coding return values and the like',
      '2. Whether it breaks other features: search for every caller of the changed functions, fields and interfaces, and check whether changes to return values, exceptions, defaults or edge-case behavior affect them',
      '3. Whether tests were deleted or edited, or validation loosened, just to make the tests pass',
      '4. Whether it introduces a security problem or a risk of data corruption',
      opts.repro?.files?.length ? `5. Whether the reproduction test (${opts.repro.files.join(', ')}) really calls the failing code path with constructed data rather than real production data, instead of throwing the same exception itself inside the test` : '',
      opts.repro?.status === 'reproduced' ? 'healloop has checked on its own that this test fails on the code before the fix, in the same way as in production, and passes after the fix.' : '',
      a?.files?.length ? `Another tester wrote adversarial tests for this ${task ? 'change' : 'fix'} (${a.files.join(', ')}).${a.status === 'found_and_fixed' ? ` They first found a gap, and the ${task ? 'change' : 'fix'} was patched accordingly.` : ''} They all pass now.` : '',
      a?.status === 'disputed' ? [
        `6. The adversarial tests are disputed: the tests below still fail on the changed code and were not committed with the change. ${a.reason}`,
        ...(a.findings ?? []).map(f => `   - The tester’s claim: ${f}`),
        ...Object.entries(a.snippets ?? {}).map(([f, c]) => `   Test ${f}:\n\`\`\`\n${c}\n\`\`\``),
        `   Decide whether each test expects the correct business behavior. If it does, the ${task ? 'implementation' : 'fix'} is incomplete: fail the review and list it under issues. If the test itself is wrong, say so in summary.`
      ].join('\n') : '',
      opts.rules ?? '',
      opts.testCmd ? `The test command \`${opts.testCmd}\` already passes, but the tests don’t necessarily cover the affected code.` : 'This repository has no test command, so the change wasn’t checked by any test.',
      '',
      'Only read code. Don’t modify, create or delete any file, and don’t run git write operations.',
      'Fail the review only for problems that would cause real issues; comments on naming, style and the like don’t count.',
      'Write summary and issues in English.',
      'End your reply with your verdict in this format:',
      '<review>{"pass": true or false, "summary": "a one- or two-sentence verdict", "issues": ["a specific problem, naming the file and the affected feature"]}</review>'
    ]
  }).filter(Boolean).join('\n')
}

export function parseVerdict(text: string): Verdict {
  const m = [...text.matchAll(/<review>\s*([\s\S]*?)\s*<\/review>/g)].pop()
  try {
    const raw = JSON.parse(m![1]) as { pass?: unknown; summary?: unknown; issues?: unknown }
    if (typeof raw.pass !== 'boolean') throw new Error('pass')
    return {
      pass: raw.pass,
      summary: String(raw.summary ?? '').slice(0, 600),
      issues: Array.isArray(raw.issues) ? raw.issues.map(String).slice(0, 10).map(s => s.slice(0, 500)) : []
    }
  } catch {
    return { pass: false, errored: true, summary: L({ zh: '审查结论无法解析', en: 'The review verdict couldn’t be parsed' }), issues: [] }
  }
}
