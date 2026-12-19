import { getSetting } from './db.js'
import { tail } from './util.js'
import { L } from './i18n.js'
import type { Decision } from './types.js'

export function jevConfigured(): boolean {
  return !!(getSetting('jev_endpoint') && getSetting('jev_api_key') && getSetting('jev_model'))
}

const SEVERITY = ['P3', 'P2', 'P1', 'P0']
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function jevDecide(state: string): Promise<Decision> {
  const endpoint = getSetting('jev_endpoint')
  const key = getSetting('jev_api_key')
  const model = getSetting('jev_model')
  const q = L({
    zh: {
      action: '判断这条线上错误应如何处理',
      fix: '明确的代码缺陷（空指针/边界/类型/逻辑错误），有堆栈或明确错误信息，可自动修复',
      skip: '瞬时网络抖动、依赖服务超时、流量类4xx、基础设施问题，与代码无关',
      escalate: '信息不足、疑似配置或数据问题、影响面大或没有把握，需人工',
      bug: '该错误由本仓库代码缺陷引起',
      severity: '评估影响严重程度',
      levels: ['P3 轻微', 'P2 一般', 'P1 严重', 'P0 紧急']
    },
    en: {
      action: 'Decide how this production error should be handled',
      fix: 'A clear code bug (null reference, boundary, type or logic error) with a stack trace or a clear error message; can be fixed automatically',
      skip: 'A transient network blip, a dependency timeout, a traffic-related 4xx or an infrastructure problem; unrelated to the code',
      escalate: 'Not enough information, a suspected config or data problem, a large impact, or not sure; needs a human',
      bug: 'This error is caused by a bug in this repository’s code',
      severity: 'Rate how severe the impact is',
      levels: ['P3 minor', 'P2 moderate', 'P1 major', 'P0 critical']
    }
  })
  const body = {
    model,
    state,
    questions: {
      action: {
        type: 'choice',
        instructions: q.action,
        criteria: { fix: q.fix, skip: q.skip, escalate: q.escalate }
      },
      is_code_bug: { type: 'noul', instructions: q.bug },
      severity: { type: 'score', instructions: q.severity, criteria: q.levels }
    }
  }
  const json = await callWithRetry(endpoint, key, body)
  const a = json.answers ?? {}
  const action = ['fix', 'skip', 'escalate'].includes(a.action?.choice) ? a.action.choice : 'escalate'
  const confidence = typeof a.action?.confidence === 'number' ? Math.max(0, Math.min(1, a.action.confidence)) : 0
  const sevIdx = Math.max(0, Math.min(3, Math.round(Number(a.severity?.score ?? 1))))
  const bugProb = typeof a.is_code_bug?.noul === 'number' ? a.is_code_bug.noul : null
  const reason = L({
    zh: `Jev: action=${action}(置信${confidence.toFixed(2)})` +
      (bugProb != null ? `, 代码缺陷概率=${bugProb.toFixed(2)}` : '') +
      `, 严重度=${SEVERITY[sevIdx]}`,
    en: `Jev: action=${action} (confidence ${confidence.toFixed(2)})` +
      (bugProb != null ? `, code bug probability=${bugProb.toFixed(2)}` : '') +
      `, severity=${SEVERITY[sevIdx]}`
  })
  return { action, confidence, severity: SEVERITY[sevIdx], suspected_files: [], hypothesis: '', reason }
}

async function callWithRetry(endpoint: string, key: string, body: unknown): Promise<any> {
  const retryable = new Set([429, 529])
  let lastErr: Error = new Error(L({ zh: 'Jev 调用失败', en: 'The Jev call failed' }))
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000)
      })
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e))
      if (attempt < 3) { await sleep(1000 * 2 ** attempt + Math.random() * 300); continue }
      throw lastErr
    }
    if (res.ok) return await res.json()
    const text = await res.text()
    lastErr = new Error(`Jev HTTP ${res.status}: ${tail(text, 300)}`)
    if (retryable.has(res.status) && attempt < 3) {
      await sleep(1000 * 2 ** attempt + Math.random() * 300)
      continue
    }
    throw lastErr
  }
  throw lastErr
}