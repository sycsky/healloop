import { tail } from './util.js'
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

export function reviewPrompt(opts: { error: string; payload: string; diff: string; testCmd: string; repro?: Repro | null; attack?: Attack | null; rules?: string }): string {
  const a = opts.attack
  return [
    '你是代码审查员。另一个 AI 为下面的线上错误提交了改动，请独立审查它能否合入。你没有参与修复，不要假设改动是对的。',
    '',
    '## 线上错误',
    opts.error,
    opts.payload ? `原始日志:\n${tail(opts.payload, 3000)}` : '',
    '',
    '## 待审查的改动',
    '```diff',
    opts.diff,
    '```',
    '',
    '## 审查要点',
    '1. 错误的根因是否真的修复了，而不是用吞异常、跳过逻辑、写死返回值等方式掩盖',
    '2. 是否破坏了其他功能：搜索被改函数、字段、接口的所有调用方，检查返回值、异常、默认值、边界行为的变化会不会影响它们',
    '3. 是否为了让测试通过而删改了测试或放宽了校验',
    '4. 是否引入安全问题或数据损坏风险',
    opts.repro?.files?.length ? `5. 复现测试（${opts.repro.files.join(', ')}）是否真的调用了出错的代码路径、用的是构造数据而不是线上真实数据，而不是在测试里自己抛出同样的异常` : '',
    opts.repro?.status === 'reproduced' ? `healloop 已独立核实：这个测试在修复前的代码上失败、失败方式与线上一致，修复后通过。` : '',
    a?.files?.length ? `另一位测试人员针对这个修复写了对抗测试（${a.files.join(', ')}），${a.status === 'found_and_fixed' ? '最初发现了漏洞，修复已据此补修，' : ''}现在都能通过。` : '',
    a?.status === 'disputed' ? [
      `6. 对抗测试有争议：下面的测试在修复后的代码上仍然失败，没有随改动提交。${a.reason}`,
      ...(a.findings ?? []).map(f => `   - 测试人员的说法：${f}`),
      ...Object.entries(a.snippets ?? {}).map(([f, c]) => `   测试 ${f}:\n\`\`\`\n${c}\n\`\`\``),
      '   请判断测试的预期是否是正确的业务行为：如果是，说明修复不完整，判不通过并写进 issues；如果测试本身不对，在 summary 里说明。'
    ].join('\n') : '',
    opts.rules ?? '',
    opts.testCmd ? `测试命令 \`${opts.testCmd}\` 已经通过，但测试不一定覆盖到受影响的地方。` : '本仓库没有配置测试命令，改动未经任何测试验证。',
    '',
    '只读代码，禁止修改、创建、删除任何文件，禁止执行 git 写操作。',
    '只有会造成实际问题时才判不通过；命名、风格之类的意见不算。',
    '回复末尾必须按以下格式给出结论：',
    '<review>{"pass": true 或 false, "summary": "一两句话结论", "issues": ["具体问题，指明文件和受影响的功能"]}</review>'
  ].filter(Boolean).join('\n')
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
    return { pass: false, errored: true, summary: '审查结论无法解析', issues: [] }
  }
}
