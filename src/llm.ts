import { getSetting } from './db.js'
import { L } from './i18n.js'
import type { Decision } from './types.js'

export function llmConfigured(): boolean {
  return !!(getSetting('llm_base_url') && getSetting('llm_api_key') && getSetting('llm_model'))
}

const SYSTEM = {
  zh: `你是自动运维系统的决策模型。根据线上错误日志判断是否需要自动修复代码。
只输出一个 JSON 对象，不要输出其他内容，格式：
{"action":"fix|skip|escalate","confidence":0到1,"severity":"P0|P1|P2|P3","suspected_files":["相对路径"],"hypothesis":"根因假设","reason":"判断理由"}
判断标准：
- fix：有明确堆栈/错误信息、大概率是代码缺陷（空指针、边界、类型、逻辑错误），且属于给定仓库的服务
- skip：瞬时网络抖动、依赖服务超时、流量类4xx、明显与代码无关的基础设施问题
- escalate：信息不足、疑似配置/数据问题、影响面大或没有把握
confidence 低于 0.6 时一律 escalate。`,
  en: `You are the triage model of an automated operations system. From a production error log, decide whether the code should be fixed automatically.
Output only one JSON object and nothing else, in this format:
{"action":"fix|skip|escalate","confidence":0 to 1,"severity":"P0|P1|P2|P3","suspected_files":["relative path"],"hypothesis":"root-cause hypothesis","reason":"why you decided this"}
Write hypothesis and reason in English.
Criteria:
- fix: a clear stack trace or error message, most likely a code bug (null reference, boundary, type or logic error), in a service of the given repository
- skip: a transient network blip, a dependency timeout, a traffic-related 4xx, or an infrastructure problem clearly unrelated to the code
- escalate: not enough information, a suspected config or data problem, a large impact, or you aren’t sure
Whenever confidence is below 0.6, escalate.`
}

export async function llmDecide(context: string): Promise<Decision> {
  const base = getSetting('llm_base_url').replace(/\/+$/, '')
  const key = getSetting('llm_api_key')
  const model = getSetting('llm_model')
  const body: Record<string, unknown> = {
    model,
    temperature: 0,
    messages: [
      { role: 'system', content: L(SYSTEM) },
      { role: 'user', content: context }
    ],
    response_format: { type: 'json_object' }
  }
  const call = async (payload: Record<string, unknown>) => {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000)
    })
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const json = await res.json() as any
    return json.choices?.[0]?.message?.content as string
  }
  let content: string
  try {
    content = await call(body)
  } catch (e) {
    delete body.response_format
    content = await call(body)
  }
  return parseDecision(content)
}

export function parseDecision(content: string): Decision {
  let raw: any
  try {
    raw = JSON.parse(content)
  } catch {
    const m = content.match(/\{[\s\S]*\}/)
    if (!m) throw new Error(L({ zh: '决策模型未返回 JSON', en: 'The triage model didn’t return JSON' }))
    raw = JSON.parse(m[0])
  }
  const action = ['fix', 'skip', 'escalate'].includes(raw.action) ? raw.action : 'escalate'
  return {
    action,
    confidence: typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : 0,
    severity: typeof raw.severity === 'string' ? raw.severity : 'P2',
    suspected_files: Array.isArray(raw.suspected_files) ? raw.suspected_files.filter((x: unknown) => typeof x === 'string') : [],
    hypothesis: String(raw.hypothesis ?? ''),
    reason: String(raw.reason ?? '')
  }
}