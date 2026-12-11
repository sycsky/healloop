import {
  audit, costToday, countRunsToday, getIncident, getSetting, listRepos,
  updateIncident, eventsForIncident
} from './db.js'
import { emitIncident } from './bus.js'
import { llmConfigured, llmDecide } from './llm.js'
import { jevConfigured, jevDecide } from './jev.js'
import { now, tail } from './util.js'
import { SELFTEST_REPO_ID } from './types.js'
import type { Decision, Incident, Repo } from './types.js'

const ERROR_LEVELS = new Set(['error', 'fatal', 'critical', 'emergency', 'alert', 'err'])
const COOLDOWN_MS = 30 * 60 * 1000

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
  const provider = getSetting('decision_provider')
  const configured = provider === 'jev' ? jevConfigured() : llmConfigured()
  if (!configured) {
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
    decision = provider === 'jev' ? await jevDecide(context) : await llmDecide(context)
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