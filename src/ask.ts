// 编码引擎是无人值守调用的，没法弹出交互提问。约定一种输出格式让它停下来问人，回答后续接原会话

export const MAX_QUESTIONS = 3

export interface Ask {
  question: string
  options: string[]
}

export const ASK_INSTRUCTIONS = [
  '## 需要人工决定时',
  '只有当存在多种合理方案、选哪个取决于业务意图（例如金额、数据、权限该如何处理），并且代码、测试、日志里找不到依据时，才向人提问；能自己判断的不要问。',
  '提问时停止修改，并在回复末尾按以下格式输出（options 给 2~4 个，每个一句话说清做法）：',
  '<ask-human>{"question":"要决定的问题","options":["方案一","方案二"]}</ask-human>',
  '提问后立即结束本次回复，拿到答复后会在同一会话继续。'
].join('\n')

export function parseAsk(text: string): Ask | null {
  const m = [...text.matchAll(/<ask-human>\s*([\s\S]*?)\s*<\/ask-human>/g)].pop()
  if (!m) return null
  try {
    const raw = JSON.parse(m[1]) as { question?: unknown; options?: unknown }
    const options = Array.isArray(raw.options)
      ? raw.options.filter((o): o is string => typeof o === 'string' && !!o.trim()).slice(0, 4).map(o => o.slice(0, 300))
      : []
    if (typeof raw.question !== 'string' || !raw.question.trim() || options.length < 2) return null
    return { question: raw.question.slice(0, 1000), options }
  } catch {
    return null
  }
}
