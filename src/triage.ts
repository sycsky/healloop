import {
  audit, costToday, countRunsToday, getIncident, getSetting, getSource, listRepos,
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
import { L } from './i18n.js'
import { ISSUE_CAUTION, ISSUE_DEFAULTS, ISSUE_TYPE_LABEL, issueDescription, issueOptions, storedIssue, type StoredIssue } from './sources.js'
import { SELFTEST_REPO_ID } from './types.js'
import type { Decision, EventRow, Incident, IssueType, Repo } from './types.js'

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
  return L({
    zh: [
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
    ],
    en: [
      'You are the triage agent of an automated operations system. Below is a production error. The current directory holds the latest code on the default branch of the matching repository.',
      'Read the relevant code and decide how this incident should be handled. Only decide; don’t fix anything.',
      '',
      `## Production error (service: ${inc.service}, repository: ${repo.name}, ${inc.event_count} ${inc.event_count === 1 ? 'occurrence' : 'occurrences'} so far)`,
      events.length === 1 ? 'Latest log entry:' : `Latest ${events.length} log entries (newest first):`,
      ...events.map(e => `[${e.level}] ${tail(e.message, 1500)}\n${tail(e.payload, 2000)}`),
      commits ? `\n## Recent commits on the default branch ${repo.default_branch}\n${commits}` : '',
      '',
      '## How to decide',
      'First use the stack trace and error message to find where the error happens in the code and understand why, then classify it:',
      '- fix: a bug in this repository’s code (null reference, boundary, type or logic error, an unhandled exception, and so on) that you can trace to specific code and that a code change would solve',
      '- skip: not a code bug, so no code change is needed. For example a transient network blip, a dependency timeout, a normal 4xx caused by a caller sending bad input, an infrastructure problem, a log entry that describes expected behavior, or a bug the latest code already fixes (production just hasn’t deployed it yet)',
      '- escalate: a human needs to decide. For example a suspected config or data problem, no matching code, not enough information, a change with a large impact, a business decision, or you aren’t sure',
      '',
      'Only read code. Don’t modify, create or delete any file, and don’t run any command.',
      'Write hypothesis and reason in English.',
      'End your reply with your conclusion in this format (confidence is 0 to 1; below 0.6 counts as escalate):',
      '<decision>{"action": "fix or skip or escalate", "confidence": 0.0, "severity": "P0|P1|P2|P3", "suspected_files": ["relative path of the faulty code"], "hypothesis": "Root cause: which code fails under what conditions", "reason": "Why you classified it this way, written for someone who hasn’t read the code"}</decision>'
    ]
  }).filter(Boolean).join('\n')
}

// GitHub Issue：先分类型，再判断是否适合交给 AI。和报错一样要读代码
function decideIssuePrompt(issue: StoredIssue, repo: Repo, commits: string): string {
  return L({
    zh: [
      `你是自动运维系统的分诊员。下面是用户在 GitHub 上给仓库 ${repo.name} 提的一个 Issue，当前目录是这个仓库默认分支的最新代码。`,
      '请阅读相关代码，判断这个 Issue 的类型、是否适合交给 AI 自动处理。只做判断，不修复。',
      ISSUE_CAUTION(),
      '',
      `## GitHub Issue #${issue.number}（${issue.url}）`,
      `标题: ${issue.title}`,
      issue.labels.length ? `标签: ${issue.labels.join(', ')}` : '',
      `正文:\n${issue.body || '（没有正文）'}`,
      commits ? `\n## 默认分支 ${repo.default_branch} 最近的提交\n${commits}` : '',
      '',
      '## 先判断类型 issue_type',
      '- bug：现有功能出错、和预期行为不符',
      '- feature：新功能，或对现有功能的改进',
      '- other：文档、提问、讨论、重构等其他',
      '',
      '## 再判断怎么处理 action',
      '- fix：描述清楚、范围明确，能在代码里定位到要改的地方，改代码就能解决或实现',
      '- skip：不需要改代码。例如使用方式的提问、重复的 Issue、描述的其实是预期行为，或者最新代码已经解决',
      '- escalate：需要人来判断。例如信息不足、复现不出来、需求不明确、涉及产品决策、改动影响面大，或者你没有把握',
      '',
      '只读代码，禁止修改、创建、删除任何文件，禁止执行任何命令。',
      '回复末尾必须按以下格式给出结论（confidence 为 0 到 1，低于 0.6 会被当作 escalate）：',
      '<decision>{"issue_type": "bug 或 feature 或 other", "action": "fix 或 skip 或 escalate", "confidence": 0.0, "severity": "P0|P1|P2|P3", "suspected_files": ["要改的代码的相对路径"], "hypothesis": "缺陷的根因，或者需求的实现思路", "reason": "为什么这样归类，写给没看代码的人"}</decision>'
    ],
    en: [
      `You are the triage agent of an automated operations system. Below is an issue a user filed on GitHub against repository ${repo.name}. The current directory holds the latest code on its default branch.`,
      'Read the relevant code and decide what kind of issue this is and whether it’s suitable for an AI to handle automatically. Only decide; don’t fix anything.',
      ISSUE_CAUTION(),
      '',
      `## GitHub issue #${issue.number} (${issue.url})`,
      `Title: ${issue.title}`,
      issue.labels.length ? `Labels: ${issue.labels.join(', ')}` : '',
      `Description:\n${issue.body || '(no description)'}`,
      commits ? `\n## Recent commits on the default branch ${repo.default_branch}\n${commits}` : '',
      '',
      '## First decide the type (issue_type)',
      '- bug: existing behavior is broken or differs from what’s expected',
      '- feature: a new feature, or an improvement to an existing one',
      '- other: docs, a question, a discussion, refactoring and so on',
      '',
      '## Then decide how to handle it (action)',
      '- fix: clearly described and well scoped; you can find the code to change, and a code change would solve or implement it',
      '- skip: no code change is needed. For example a usage question, a duplicate issue, a report of what is actually expected behavior, or something the latest code already solves',
      '- escalate: a human needs to decide. For example not enough information, you can’t tell how to reproduce it, an unclear request, a product decision, a change with a large impact, or you aren’t sure',
      '',
      'Only read code. Don’t modify, create or delete any file, and don’t run any command.',
      'Write hypothesis and reason in English.',
      'End your reply with your conclusion in this format (confidence is 0 to 1; below 0.6 counts as escalate):',
      '<decision>{"issue_type": "bug or feature or other", "action": "fix or skip or escalate", "confidence": 0.0, "severity": "P0|P1|P2|P3", "suspected_files": ["relative path of the code to change"], "hypothesis": "The bug’s root cause, or how to implement the request", "reason": "Why you classified it this way, written for someone who hasn’t read the code"}</decision>'
    ]
  }).filter(Boolean).join('\n')
}

async function engineDecide(inc: Incident, repo: Repo, events: EventRow[], issue: StoredIssue | null): Promise<Decision> {
  const engine = currentEngine()
  const logId = triageLogId(inc.id)
  const log = (line: string) => runLog(logId, inc.id, line)
  let cache = ''
  let wt = ''
  let cost = 0
  try {
    log(L({ zh: `[triage] 拉取 ${repo.name} 最新代码…`, en: `[triage] Fetching the latest code of ${repo.name}…` }))
    cache = await git.ensureCache(repo, repoToken(repo))
    wt = await git.createSnapshot(repo, cache, inc.id)
    const commits = await git.recentCommits(cache, repo.default_branch, 15)
    log(L({ zh: `[triage] 调用 ${engineLabel(engine)} 阅读代码并判断…`, en: `[triage] ${engineLabel(engine)} is reading the code to decide…` }))
    const r = await runFix(engine, {
      worktree: wt, runId: logId, incidentId: inc.id, readOnly: true,
      prompt: issue ? decideIssuePrompt(issue, repo, commits) : decidePrompt(inc, repo, events, commits),
      model: getSetting('triage_model').trim() || undefined,
      effort: getSetting('triage_effort').trim() || undefined,
      timeoutSec: Number(getSetting('triage_timeout_sec')) || 600,
      title: `triage ${inc.service} ${inc.id.slice(-8)}`
    })
    cost = r.cost
    log(L({ zh: `[triage] ${engineLabel(engine)} 完成（tokens=${r.tokens} cost=$${r.cost.toFixed(4)}）`, en: `[triage] ${engineLabel(engine)} finished (tokens=${r.tokens} cost=$${r.cost.toFixed(4)})` }))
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

  if (getSetting('kill_switch') === '1') return finish(inc, 'skipped', L({ zh: '全局停机开关已开启', en: 'The global kill switch is on' }))
  if (!repo) {
    return finish(inc, 'escalated', L({
      zh: `没有匹配服务 "${inc.service}" 的仓库，请在仓库配置中绑定服务名`,
      en: `No repository matches the service "${inc.service}". Bind the service name in the repository settings.`
    }))
  }
  if (repo.policy === 'notify') {
    return finish(inc, 'notified', L({ zh: '仓库策略为 notify，仅记录不修复', en: 'The repository is set to notify only, so the error is recorded but not fixed' }))
  }

  const events = eventsForIncident(inc.id, 5)
  // Issue 只用最新一次触发时的快照
  const issue = inc.issue_url && events[0] ? storedIssue(events[0].payload) : null
  const levels = events.map(e => e.level.toLowerCase())
  if (!issue && !levels.some(l => ERROR_LEVELS.has(l))) return finish(inc, 'skipped', L({ zh: '日志级别非 error，忽略', en: 'The log level isn’t error, so it’s ignored' }))

  if (countRunsToday(repo.id) >= repo.max_daily_fixes) {
    return finish(inc, 'escalated', L({
      zh: `仓库 ${repo.name} 今日修复次数已达上限 ${repo.max_daily_fixes}`,
      en: `Repository ${repo.name} has reached its daily limit of ${repo.max_daily_fixes} fixes`
    }))
  }
  if (repo.consecutive_fails >= 2 && repo.last_failed_at &&
      Date.now() - new Date(repo.last_failed_at).getTime() < COOLDOWN_MS) {
    return finish(inc, 'escalated', L({ zh: `仓库 ${repo.name} 连续失败冷却中`, en: `Repository ${repo.name} is cooling down after repeated failures` }))
  }
  const budget = Number(getSetting('daily_cost_budget'))
  if (budget > 0 && costToday() >= budget) {
    return finish(inc, 'escalated', L({ zh: `今日成本已达预算上限 $${budget}`, en: `Today’s spend has reached the $${budget} budget` }))
  }
  const provider = decisionProvider()
  if (!decisionConfigured()) {
    return finish(inc, 'escalated', L({
      zh: '未配置决策模型（设置页填写），可手动点击“修复”跳过决策',
      en: 'No triage model is configured (set one in Settings). You can click “Fix” to skip triage.'
    }))
  }

  const logs = events.map(e => `[${e.level}] ${tail(e.message, 1500)}\n${tail(e.payload, 800)}`)
  const context = issue ? L({
    zh: [`仓库: ${repo.name} (${repo.url})`, `GitHub Issue #${issue.number}: ${issue.url}`, `标题: ${issue.title}`,
      issue.labels.length ? `标签: ${issue.labels.join(', ')}` : '', `正文:\n${issue.body || '（没有正文）'}`],
    en: [`Repository: ${repo.name} (${repo.url})`, `GitHub issue #${issue.number}: ${issue.url}`, `Title: ${issue.title}`,
      issue.labels.length ? `Labels: ${issue.labels.join(', ')}` : '', `Description:\n${issue.body || '(no description)'}`]
  }).filter(Boolean).join('\n\n') : L({
    zh: [
      `服务: ${inc.service}`,
      `仓库: ${repo.name} (${repo.url})`,
      `最近 ${events.length} 条日志（新到旧）:`,
      ...logs
    ],
    en: [
      `Service: ${inc.service}`,
      `Repository: ${repo.name} (${repo.url})`,
      events.length === 1 ? 'Latest log entry:' : `Latest ${events.length} log entries (newest first):`,
      ...logs
    ]
  }).join('\n\n')

  let decision: Decision
  try {
    decision = provider === 'engine' ? await engineDecide(inc, repo, events, issue)
      : provider === 'jev' ? await jevDecide(context, !!issue) : await llmDecide(context, !!issue)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return finish(inc, 'escalated', L({ zh: `决策模型调用失败: ${msg}`, en: `The triage model call failed: ${msg}` }))
  }
  if (decision.action === 'fix' && decision.confidence < 0.6) {
    decision = {
      ...decision,
      action: 'escalate',
      reason: L({
        zh: `置信度 ${decision.confidence} 过低，转人工。${decision.reason}`,
        en: `Confidence ${decision.confidence} is too low, so it was escalated. ${decision.reason}`
      })
    }
  }
  if (issue) {
    const gated = gateIssue(inc, issue, decision)
    if (gated) return finish(inc, gated.status, gated.reason, decision)
  }
  if (decision.action === 'fix') return finish(inc, 'queued', decision.reason, decision)
  if (decision.action === 'skip') return finish(inc, 'skipped', decision.reason, decision)
  return finish(inc, 'escalated', decision.reason, decision)
}
// Issue 的类型：标签认出来的优先，其次是 AI 判断的。不在日志源允许范围的跳过；
// 要修的功能需求和其他类型转成需求（照 Issue 实现、总是开 PR），缺陷按报错修
function gateIssue(inc: Incident, issue: StoredIssue, decision: Decision): { status: 'skipped' | 'escalated'; reason: string } | null {
  const source = getSource(eventsForIncident(inc.id, 1)[0]?.source_id ?? '')
  const allowed = issueOptions(source ?? { mapping: ISSUE_DEFAULTS }).types
  const type: IssueType | '' = issue.type || decision.issue_type || ''
  if (type && !allowed.includes(type)) {
    const list = allowed.map(ISSUE_TYPE_LABEL).join(L({ zh: '、', en: ', ' })) || L({ zh: '（没有）', en: '(none)' })
    return {
      status: 'skipped',
      reason: L({ zh: `这个 Issue 是${ISSUE_TYPE_LABEL(type)}，这里只自动处理：${list}`, en: `This issue is a ${ISSUE_TYPE_LABEL(type)}; only these are handled automatically here: ${list}` })
    }
  }
  if (decision.action !== 'fix') return null
  if (!type) {
    return { status: 'escalated', reason: L({ zh: '没能判断这个 Issue 是缺陷还是功能需求，请人工确认', en: 'Couldn’t tell whether this issue is a bug or a feature request. A human needs to confirm.' }) }
  }
  const task = type !== 'bug'
  if (task !== (inc.kind === 'task')) {
    updateIncident(inc.id, task ? { kind: 'task', description: issueDescription(issue) } : { kind: 'error', description: '' })
    audit(inc.id, 'issue_typed', {
      note: L({ zh: `按${ISSUE_TYPE_LABEL(type)}处理`, en: `Handled as a ${ISSUE_TYPE_LABEL(type)}` })
    })
  }
  return null
}
