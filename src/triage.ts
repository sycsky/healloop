import {
  audit, costToday, countRunsToday, getIncident, getSetting, listRepos,
  updateIncident, eventsForIncident
} from './db.js'
import { emitIncident } from './bus.js'
import { repoToken } from './forge.js'
import { clearRunLog, runLog, runLogBuffer } from './bus.js'
import { llmConfigured, llmDecide, parseDecision } from './llm.js'
import { jevConfigured, jevDecide } from './jev.js'
import { currentEngine, engineLabel, runFix } from './engine.js'
import * as git from './git.js'
import { now, tail } from './util.js'
import { SELFTEST_REPO_ID } from './types.js'
import type { Decision, EventRow, Incident, Repo } from './types.js'

const ERROR_LEVELS = new Set(['error', 'fatal', 'critical', 'emergency', 'alert', 'err'])
export const COOLDOWN_MS = 30 * 60 * 1000

// engine：用当前编码引擎（Claude Code / OpenCode）拉仓库代码判断；llm / jev 只看日志
export function decisionProvider(): 'engine' | 'llm' | 'jev' {
  const p = getSetting('decision_provider')
  return p === 'llm' || p === 'jev' ? p : 'engine'
}

export function decisionConfigured(): boolean {
  const p = decisionProvider()
  return p === 'engine' ? true : p === 'jev' ? jevConfigured() : llmConfigured()
}

// 分诊过程的实时日志键，前端按这个键展示
export const triageLogId = (incidentId: string) => `triage_${incidentId}`

function decidePrompt(inc: Incident, repo: Repo, events: EventRow[], commits: string): string {
  return [
    '你是自动运维系统的分诊员。下面是一条线上错误，当前目录是对应仓库默认分支的最新代码。',
    '请阅读相关代码，判断这个事件该怎么处理。只做判断，不修复。',
    '',
    `## 线上错误（服务: ${inc.service}，仓库: ${repo.name}，累计 ${inc.event_count} 次）`,
    `最近 ${events.length} 条日志（新到旧）:`,
    ...events.map(e => `[${e.level}] ${tail(e.message, 1500)}\n${tail(e.payload, 2000)}`),
    commits ? `\n## 默认分支 ${repo.default_branch} 最近的提交\n${commits}` : '',
    '',
    '## 怎么判断',
    '先按堆栈、错误信息在代码里找到出错位置，看清楚出错的原因，再归类：',
    '- fix：是本仓库的代码缺陷（空指针、边界、类型、逻辑错误、漏处理异常等），能定位到具体代码，改代码就能解决',
    '- skip：不是代码缺陷，不需要改代码。例如瞬时网络抖动、依赖服务超时、调用方传错参数的正常 4xx、基础设施问题、日志本身就是预期行为，或者最新代码已经修复（线上只是还没部署）',
    '- escalate：需要人来判断。例如疑似配置或数据问题、找不到对应代码、信息不足、改动影响面大、涉及业务决策，或者你没有把握',
    '',
    '只读代码，禁止修改、创建、删除任何文件，禁止执行任何命令。',
    '回复末尾必须按以下格式给出结论（confidence 为 0 到 1，低于 0.6 会被当作 escalate）：',
    '<decision>{"action": "fix 或 skip 或 escalate", "confidence": 0.0, "severity": "P0|P1|P2|P3", "suspected_files": ["出错代码的相对路径"], "hypothesis": "根因：哪段代码在什么情况下出错", "reason": "为什么这样归类，写给没看代码的人"}</decision>'
  ].filter(Boolean).join('\n')
}

async function engineDecide(inc: Incident, repo: Repo, events: EventRow[]): Promise<Decision> {
  const engine = currentEngine()
  const logId = triageLogId(inc.id)
  const log = (line: string) => runLog(logId, inc.id, line)
  let cache = ''
  let wt = ''
  let cost = 0
  try {
    log(`[triage] 拉取 ${repo.name} 最新代码…`)
    cache = await git.ensureCache(repo, repoToken(repo))
    wt = await git.createSnapshot(repo, cache, inc.id)
    const commits = await git.recentCommits(cache, repo.default_branch, 15)
    log(`[triage] 调用 ${engineLabel(engine)} 阅读代码并判断…`)
    const r = await runFix(engine, {
      worktree: wt, runId: logId, incidentId: inc.id, readOnly: true,
      prompt: decidePrompt(inc, repo, events, commits),
      model: getSetting('triage_model').trim() || undefined,
      effort: getSetting('triage_effort').trim() || undefined,
      timeoutSec: Number(getSetting('triage_timeout_sec')) || 600,
      title: `triage ${inc.service} ${inc.id.slice(-8)}`
    })
    cost = r.cost
    log(`[triage] ${engineLabel(engine)} 完成（tokens=${r.tokens} cost=$${r.cost.toFixed(4)}）`)
    const m = [...r.text.matchAll(/<decision>\s*([\s\S]*?)\s*<\/decision>/g)].pop()
    return parseDecision(m ? m[1] : r.text)
  } finally {
    audit(inc.id, 'triage_log', { engine, cost, log: tail(runLogBuffer(logId).join('\n'), 20000) })
    clearRunLog(logId)
    if (cache && wt) await git.removeWorktree(cache, wt)
  }
}

export function matchRepo(service: string, repos: Repo[]): Repo | null {
  const s = service.toLowerCase()
  repos = repos.filter(r => r.id !== SELFTEST_REPO_ID)
  return repos.find(r => r.enabled && r.services.some(x => x.toLowerCase() === s))
    ?? repos.find(r => r.enabled && r.services.includes('*'))
    ?? null
}

function finish(inc: Incident, status: Incident['status'], reason: string, decision?: Decision): void {
  updateIncident(inc.id, {
    status,
    updated_at: now(),
    ...(decision ? { decision, severity: decision.severity } : {})
  })
  audit(inc.id, `triage_${status}`, { reason, decision })
  const fresh = getIncident(inc.id)
  if (fresh) emitIncident(fresh)
}

export async function triage(inc: Incident): Promise<void> {
  const repos = listRepos()
  const repo = (inc.repo_id ? repos.find(r => r.id === inc.repo_id) : undefined) ?? matchRepo(inc.service, repos)
  if (repo) updateIncident(inc.id, { repo_id: repo.id, updated_at: now() })

  if (getSetting('kill_switch') === '1') return finish(inc, 'skipped', '全局停机开关已开启')
  if (!repo) return finish(inc, 'escalated', `没有匹配服务 "${inc.service}" 的仓库，请在仓库配置中绑定服务名`)
  if (repo.policy === 'notify') return finish(inc, 'notified', '仓库策略为 notify，仅记录不修复')

  const events = eventsForIncident(inc.id, 5)
  const levels = events.map(e => e.level.toLowerCase())
  if (!levels.some(l => ERROR_LEVELS.has(l))) return finish(inc, 'skipped', '日志级别非 error，忽略')

  if (countRunsToday(repo.id) >= repo.max_daily_fixes) {
    return finish(inc, 'escalated', `仓库 ${repo.name} 今日修复次数已达上限 ${repo.max_daily_fixes}`)
  }
  if (repo.consecutive_fails >= 2 && repo.last_failed_at &&
      Date.now() - new Date(repo.last_failed_at).getTime() < COOLDOWN_MS) {
    return finish(inc, 'escalated', `仓库 ${repo.name} 连续失败冷却中`)
  }
  const budget = Number(getSetting('daily_cost_budget'))
  if (budget > 0 && costToday() >= budget) {
    return finish(inc, 'escalated', `今日成本已达预算上限 $${budget}`)
  }
  const provider = decisionProvider()
  if (!decisionConfigured()) {
    return finish(inc, 'escalated', '未配置决策模型（设置页填写），可手动点击“修复”跳过决策')
  }

  const context = [
    `服务: ${inc.service}`,
    `仓库: ${repo.name} (${repo.url})`,
    `最近 ${events.length} 条日志（新到旧）:`,
    ...events.map(e => `[${e.level}] ${tail(e.message, 1500)}\n${tail(e.payload, 800)}`)
  ].join('\n\n')

  let decision: Decision
  try {
    decision = provider === 'engine' ? await engineDecide(inc, repo, events)
      : provider === 'jev' ? await jevDecide(context) : await llmDecide(context)
  } catch (e) {
    return finish(inc, 'escalated', `决策模型调用失败: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (decision.action === 'fix' && decision.confidence < 0.6) {
    decision = { ...decision, action: 'escalate', reason: `置信度 ${decision.confidence} 过低，转人工。${decision.reason}` }
  }
  if (decision.action === 'fix') return finish(inc, 'queued', decision.reason, decision)
  if (decision.action === 'skip') return finish(inc, 'skipped', decision.reason, decision)
  return finish(inc, 'escalated', decision.reason, decision)
}