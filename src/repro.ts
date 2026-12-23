import { normalizeMessage, tail } from './util.js'
import { L } from './i18n.js'

// 先复现再修复：AI 写一个能复现线上错误的测试，healloop 独立核实——
// 修复前（业务代码换回原版、只保留测试文件）必须失败且失败方式与线上一致，修复后必须通过。
// 结论只是可信度信号：复现不了照常修复，只是在 PR 和通知里如实标注，并且不直推主分支

export type ReproStatus = 'reproduced' | 'not_reproduced' | 'skipped'

export interface Repro {
  status: ReproStatus
  reason: string
  command?: string
  files?: string[]
  // 修复前那次运行的输出，用来人工核对
  output?: string
  // 没有可以核对的线上报错，让 AI 返修复现测试也没用
  final?: boolean
}

export type Declaration =
  | { kind: 'repro'; command: string; files: string[] }
  | { kind: 'no-repro'; reason: string }
  | { kind: 'invalid'; reason: string }

export const REPRO_INSTRUCTIONS = () => L({
  zh: [
    '## 先复现再修复',
    '修改业务代码之前，先写一个能复现这个线上错误的测试：',
    '- 直接调用出错的代码路径，用打桩或构造的数据模拟线上出错时的数据状态（可以先用调查技能查清出错数据的结构），不要连接线上数据库或外部服务',
    '- 测试数据只保留结构特征，不要写入线上的真实数据（用户信息、密钥、真实 ID 等），测试会随修复一起提交',
    '- 让测试以和线上相同的方式失败：同样的异常类型和错误信息。不要用 not.toThrow、try/catch 之类把异常包起来，也不要在测试里自己抛出同样的异常',
    '- 测试只依赖修复前就存在的代码，不要调用这次修复新增的函数或字段',
    '- 放在仓库现有的测试目录里，沿用现有的测试框架和写法',
    '- 先运行它确认在修复前失败，再修复代码，确认它通过，最后运行完整的测试命令',
    'healloop 会把业务代码换回修复前的版本、只保留你声明的测试文件，独立运行一遍核实。完成后在回复末尾输出：',
    '<repro>{"command": "只运行复现测试的命令", "files": ["新增或修改的测试文件，包括它用到的测试数据文件"]}</repro>',
    '如果这个问题无法用测试复现（例如并发时序、外部服务异常、配置或环境问题），照常修复，在回复末尾输出 <no-repro>无法复现的原因</no-repro>。'
  ],
  en: [
    '## Reproduce before fixing',
    'Before changing any business code, write a test that reproduces this production error:',
    '- Call the failing code path directly, and use stubs or constructed data to simulate the state of the data when it failed in production (you can use the investigation skills first to find out the shape of the failing data). Don’t connect to production databases or external services',
    '- Keep only the structure of the test data. Don’t put real production data (user information, secrets, real IDs and so on) in it; the test is committed along with the fix',
    '- Make the test fail the same way production did: the same exception type and error message. Don’t wrap the exception with not.toThrow, try/catch or the like, and don’t throw the same exception yourself inside the test',
    '- The test may depend only on code that exists before the fix. Don’t call functions or fields this fix adds',
    '- Put it in the repository’s existing test directory, and follow the existing test framework and style',
    '- Run it first to confirm it fails before the fix, then fix the code and confirm it passes, and finally run the full test command',
    'healloop will switch the business code back to the version before the fix, keep only the test files you declare, and run the test on its own to check. When you’re done, output at the end of your reply:',
    '<repro>{"command": "a command that runs only the reproduction test", "files": ["the test files you added or changed, including any test data files they use"]}</repro>',
    'If this problem can’t be reproduced with a test (for example concurrency timing, an external service failure, or a configuration or environment problem), fix it as usual and output <no-repro>why it can’t be reproduced</no-repro> at the end of your reply.'
  ]
}).join('\n')

export const MISSING_DECLARATION = () => L({
  zh: '你还没有说明复现情况。如果写了复现测试，在回复末尾输出 <repro>{"command": "…", "files": ["…"]}</repro>；无法用测试复现的话输出 <no-repro>原因</no-repro>。只需补充说明时不要改代码。',
  en: 'You haven’t said whether you reproduced the problem. If you wrote a reproduction test, output <repro>{"command": "…", "files": ["…"]}</repro> at the end of your reply. If it can’t be reproduced with a test, output <no-repro>reason</no-repro>. If you’re only adding this note, don’t change the code.'
})

export function reworkPrompt(reason: string, output: string): string {
  return L({
    zh: [
      `healloop 独立核实了你的复现测试，结论不成立：${reason}`,
      output ? `修复前代码上的运行输出（末尾）：\n${tail(output, 3000)}` : '',
      '请修正复现测试，让它在修复前的代码上以和线上相同的方式失败、修复后通过；测试不要依赖这次修复新增的代码。',
      '如果确实无法用测试复现，输出 <no-repro>原因</no-repro>。禁止执行任何 git 写操作。'
    ],
    en: [
      `healloop checked your reproduction test on its own, and it doesn’t hold up: ${reason}`,
      output ? `Output on the code before the fix (end):\n${tail(output, 3000)}` : '',
      'Fix the reproduction test so that it fails on the code before the fix in the same way as in production, and passes after the fix. The test must not depend on code this fix adds.',
      'If it really can’t be reproduced with a test, output <no-repro>reason</no-repro>. Don’t run any git write operations.'
    ]
  }).filter(Boolean).join('\n')
}

const last = (text: string, re: RegExp) => [...text.matchAll(re)].pop()?.[1]

export function parseDeclaration(text: string): Declaration | null {
  const repro = last(text, /<repro>\s*([\s\S]*?)\s*<\/repro>/g)
  const none = last(text, /<no-repro>\s*([\s\S]*?)\s*<\/no-repro>/g)
  // 两个都有时以靠后的为准
  if (none != null && (repro == null || text.lastIndexOf('<no-repro>') > text.lastIndexOf('<repro>'))) {
    return { kind: 'no-repro', reason: none.slice(0, 600) || L({ zh: '未说明原因', en: 'No reason given' }) }
  }
  if (repro == null) return null
  try {
    const raw = JSON.parse(repro) as { command?: unknown; files?: unknown }
    const command = typeof raw.command === 'string' ? raw.command.trim() : ''
    const files = Array.isArray(raw.files) ? raw.files.map(f => String(f).trim().replace(/^\.\//, '')).filter(Boolean).slice(0, 20) : []
    if (!command || command.length > 500) {
      return { kind: 'invalid', reason: L({ zh: '复现说明里没有可运行的命令', en: 'The reproduction notes contain no runnable command' }) }
    }
    if (!files.length) return { kind: 'invalid', reason: L({ zh: '复现说明里没有列出测试文件', en: 'The reproduction notes list no test files' }) }
    return { kind: 'repro', command, files }
  } catch {
    return { kind: 'invalid', reason: L({ zh: '复现说明不是合法的 JSON', en: 'The reproduction notes aren’t valid JSON' }) }
  }
}

// 通知和提交说明里不要带这些标签
export const stripTags = (text: string) => text
  .replace(/<repro>[\s\S]*?<\/repro>/g, '')
  .replace(/<no-repro>[\s\S]*?<\/no-repro>/g, '')

// ---------- 线上错误的特征 ----------

export interface Signature {
  type?: string // 异常类名，如 TypeError、NullPointerException
  core?: string // 归一化后的错误信息
  frame?: string // 最深一层业务代码帧的文件名（不含扩展名）
}

// 引号里的值（键名、用户输入等）线上和测试里不一定一样
const QUOTED = /'[^'\n]{0,200}'|"[^"\n]{0,200}"|`[^`\n]{0,200}`/g
const norm = (s: string) => normalizeMessage(s.replace(QUOTED, '<s>')).toLowerCase()

const SOURCE_FILE = /(?:^|[\s(/\\"'@])((?:[\w.-]+[/\\])*([\w-]+(?:\.[\w-]+)*)\.(?:java|kt|kts|scala|groovy|ts|tsx|js|jsx|mjs|cjs|py|go|rb|php|cs|rs|swift|ex|exs|dart))(?=:\d|", line \d|\)|\s|$)/gm
const THIRD_PARTY = /node_modules|site-packages|dist-packages|vendor[/\\]|[/\\]usr[/\\]lib|^internal[/\\]|[/\\]\.m2[/\\]|gems[/\\]|^node:/

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (v && typeof v === 'object') Object.values(v).forEach(x => strings(x, out))
  return out
}

export function signatureOf(message: string, payload: string): Signature {
  const sig: Signature = {}
  const first = message.split('\n')[0].trim().slice(0, 300)
  const t = first.match(/^(?:Uncaught\s+)?(?:[\w$]+\.)*([A-Z][\w$]*(?:Error|Exception))\b/)
  if (t) sig.type = t[1]
  const rest = t ? first.slice(first.indexOf(t[1]) + t[1].length).replace(/^\s*:\s*/, '') : first
  const core = norm(rest)
  // 去掉占位符后太短的信息（比如 KeyError: 'sku'）没有比对价值
  if (core.replace(/<\w+>/g, '').replace(/[^\p{L}]/gu, '').length >= 8) sig.core = core

  let parsed: unknown = payload
  try { parsed = JSON.parse(payload) } catch { /* 非 JSON 当纯文本 */ }
  const candidates = strings(parsed).filter(s => s.includes('\n'))
  const stack = candidates.sort((a, b) => b.length - a.length).find(s => (s.match(SOURCE_FILE) ?? []).length >= 1)
  if (stack) {
    const frames = [...stack.matchAll(SOURCE_FILE)].filter(m => !THIRD_PARTY.test(m[1])).map(m => m[2])
    // Python 的 traceback 最近的调用在最后，其他语言在最前
    const deepest = /most recent call last/i.test(stack) ? frames[frames.length - 1] : frames[0]
    if (deepest) sig.frame = deepest
  }
  return sig
}

// GitHub Issue 是人写的，标题不是错误信息：从正文里找用户贴的异常（第一行像 XxxError: … 的），
// 堆栈帧也从正文里取。正文里没有贴异常时没有可比对的特征
export function issueSignature(body: string): Signature {
  const line = body.split('\n').map(l => l.replace(/^[\s>]+/, '').trim())
    .find(l => /^(?:Uncaught\s+)?(?:[\w$]+\.)*[A-Z][\w$]*(?:Error|Exception)\b/.test(l)) ?? ''
  return signatureOf(line, body)
}

// 特征的文字说明。中文用「、」连接，英文用逗号
const SIG_TEXT = {
  zh: { type: (t: string) => `异常类型 ${t}`, core: (c: string) => `错误信息「${c}」`, frame: (f: string) => `出错文件 ${f}`, sep: '、' },
  en: { type: (t: string) => `exception type ${t}`, core: (c: string) => `error message "${c}"`, frame: (f: string) => `failing file ${f}`, sep: ', ' }
}

export function describeSignature(sig: Signature): string {
  const w = L(SIG_TEXT)
  return [sig.type && w.type(sig.type), sig.core && w.core(sig.core), sig.frame && w.frame(sig.frame)].filter(Boolean).join(w.sep)
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// 失败输出里是否出现了线上错误的全部可用特征；返回没对上的那些
export function unmatched(sig: Signature, output: string): string[] {
  const w = L(SIG_TEXT)
  const missing: string[] = []
  if (sig.type && !new RegExp(`\\b${sig.type}\\b`).test(output)) missing.push(w.type(sig.type))
  if (sig.core) {
    // 输出不替换引号：测试框架常把整条错误信息放在引号里（node --test 的 error: "…"）。
    // 线上信息里被替换成 <s> 的位置，在输出里匹配任意一段引号内容
    const pattern = new RegExp(sig.core.split('<s>').map(escapeRe).join(`(?:'[^'\\n]*'|"[^"\\n]*"|\`[^\`\\n]*\`)`))
    const lines = output.split('\n').map(l => normalizeMessage(l).toLowerCase())
    if (!lines.some(l => pattern.test(l))) missing.push(w.core(sig.core))
  }
  if (sig.frame && !new RegExp(`\\b${escapeRe(sig.frame)}\\.\\w+`).test(output)) missing.push(w.frame(sig.frame))
  return missing
}

export function label(r: Repro): string {
  if (r.status === 'reproduced') return L({ zh: '已复现', en: 'Reproduced' })
  if (r.status === 'skipped') return L({ zh: '未复现（AI 判断无法用测试复现）', en: 'Not reproduced (the AI judged it can’t be reproduced with a test)' })
  return L({ zh: '未复现', en: 'Not reproduced' })
}
