import { audit, auditForIncident, getIncident, getRepo, getSetting, updateRepo } from './db.js'
import { clearRunLog } from './bus.js'
import * as git from './git.js'
import { currentEngine, runFix } from './engine.js'
import { prHeadRef, repoToken } from './forge.js'
import { notifyRulesLearned } from './notify.js'
import { now, tail, uid } from './util.js'
import { SELFTEST_REPO_ID, type Repo, type RepoRule } from './types.js'

// 从人工修改中学习：PR 合并后对比「AI 提交的版本」和「合并时的最终版本」，归纳出这个仓库的修复规范。
// 新规范先待确认，人确认后才进入提示词：规范会长期影响每次修复，不能让 AI 自己说了算

const MAX_RULES = 50
const MAX_ACTIVE_IN_PROMPT = 30
const MAX_HUMAN_DIFF_LINES = 600
export const MAX_RULE_LEN = 300

// 修复、审查、对抗测试的提示词里共用的规范段落
export function rulesBlock(repo: Pick<Repo, 'rules'>): string {
  const active = (repo.rules ?? []).filter(r => r.status === 'active').slice(-MAX_ACTIVE_IN_PROMPT)
  if (!active.length) return ''
  return [
    '## 本仓库的修复规范（维护者确认过，务必遵守）',
    ...active.map(r => `- ${r.text}`)
  ].join('\n')
}

export function learnPrompt(o: { service: string; title: string; ai: string; human: string; existing: RepoRule[] }): string {
  return [
    '你在帮一个自动修复系统从人工审查中总结经验。AI 为下面的线上错误提交了修复，维护者审查时在它的基础上做了修改，然后合并。',
    '请对比 AI 的版本和维护者的修改，总结以后在这个仓库修复问题时应当遵守的规范。当前目录是合并时的最终代码，需要时可以阅读来理解上下文。',
    '',
    `## 线上错误（服务 ${o.service}）`,
    o.title,
    '',
    '## AI 提交的改动',
    '```diff',
    tail(o.ai, 10000),
    '```',
    '',
    '## 维护者在 AI 版本基础上的修改',
    '```diff',
    tail(o.human, 12000),
    '```',
    o.existing.length ? ['', '## 已有的规范（不要重复）', ...o.existing.map(r => `- ${r.text}`)].join('\n') : '',
    '',
    '## 要求',
    '- 只总结维护者的修改里体现出来、以后修复别的问题时也适用的做法：错误怎么处理、该用哪个工具函数、日志怎么写、校验放在哪一层、测试怎么写等',
    '- 一次性的业务细节（具体数值、字段名、文案）不要；只是格式、空行、解决合并冲突、和这次修复无关的改动也不要',
    '- 每条一句话，写成可以直接照做的要求；why 写清维护者把什么改成了什么',
    '- 最多 3 条，宁缺毋滥；没有值得总结的就输出空数组',
    '- 只读代码，禁止修改文件，禁止执行 git 写操作',
    '',
    '回复末尾按以下格式输出：',
    '<rules>[{"rule": "规范", "why": "依据：维护者把…改成了…"}]</rules>'
  ].filter(Boolean).join('\n')
}

// 解析失败返回 null，没有规范返回空数组
export function parseRules(text: string): { text: string; why: string }[] | null {
  const m = [...text.matchAll(/<rules>\s*([\s\S]*?)\s*<\/rules>/g)].pop()
  if (!m) return null
  try {
    const raw = JSON.parse(m[1]) as unknown
    if (!Array.isArray(raw)) return null
    return raw
      .map(r => ({ text: String(r?.rule ?? '').trim().slice(0, MAX_RULE_LEN), why: String(r?.why ?? '').trim().slice(0, 400) }))
      .filter(r => r.text)
      .slice(0, 3)
  } catch {
    return null
  }
}

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

// 追加规范：去掉重复的；超过上限时先丢最早的待确认规范，丢完还满就不再加
export function addRules(repoId: string, items: { text: string; why: string }[], meta: { status: RepoRule['status']; incident_id: string; pr_url: string }): RepoRule[] {
  const repo = getRepo(repoId)
  if (!repo) return []
  const rules = [...(repo.rules ?? [])]
  const seen = new Set(rules.map(r => norm(r.text)))
  const added: RepoRule[] = []
  for (const it of items) {
    const key = norm(it.text)
    if (!key || seen.has(key)) continue
    if (rules.length >= MAX_RULES) {
      const oldest = rules.findIndex(r => r.status === 'pending')
      if (oldest < 0) break
      rules.splice(oldest, 1)
    }
    const rule: RepoRule = { id: uid('rule'), text: it.text, why: it.why, ...meta, created_at: now() }
    rules.push(rule)
    added.push(rule)
    seen.add(key)
  }
  if (added.length) updateRepo(repoId, { rules })
  return added
}

export function updateRule(repoId: string, ruleId: string, patch: Partial<Pick<RepoRule, 'text' | 'why' | 'status'>>): RepoRule | null {
  const repo = getRepo(repoId)
  const rule = repo?.rules.find(r => r.id === ruleId)
  if (!repo || !rule) return null
  Object.assign(rule, patch)
  updateRepo(repoId, { rules: repo.rules })
  return rule
}

export function deleteRule(repoId: string, ruleId: string): boolean {
  const repo = getRepo(repoId)
  if (!repo || !repo.rules.some(r => r.id === ruleId)) return false
  updateRepo(repoId, { rules: repo.rules.filter(r => r.id !== ruleId) })
  return true
}

const learning = new Set<string>()

// PR 合并后在后台运行，出错只记审计，不影响事件状态
export async function learnFromMerge(incidentId: string, prUrl: string, head: string): Promise<void> {
  if (getSetting('learn_enabled') !== '1' || learning.has(incidentId)) return
  const inc = getIncident(incidentId)
  const repo = inc?.repo_id ? getRepo(inc.repo_id) : null
  if (!inc || !repo || repo.id === SELFTEST_REPO_ID) return
  const change = auditForIncident(inc.id).filter(a => a.kind === 'change_summary').pop()
  const aiSha = change ? (JSON.parse(change.detail) as { commit?: string }).commit ?? '' : ''
  if (!aiSha) return
  learning.add(incidentId)
  const logId = `learn-${inc.id}`
  let cost = 0
  let cache = ''
  let wt = ''
  const done = (note: string, rules: RepoRule[] = []) => { audit(inc.id, 'learn', { note, cost, rules: rules.map(r => r.text) }) }
  try {
    if (aiSha === head) return done('维护者没有修改 AI 的改动，原样合并')
    const token = repoToken(repo)
    cache = await git.ensureCache(repo, token)
    const branchRef = inc.branch ? [`refs/heads/${inc.branch}`] : []
    if (!await git.ensureCommit(repo, cache, token, aiSha, branchRef)) return done('拉不到 AI 的提交，没有学习')
    if (!await git.ensureCommit(repo, cache, token, head, [prHeadRef(prUrl), ...branchRef].filter(Boolean))) return done('拉不到合并时的最终版本，没有学习')
    const { ai, human } = await git.humanEdits(cache, aiSha, head)
    if (!human.trim()) return done('维护者没有修改 AI 改过的代码')
    const lines = human.split('\n').length
    if (lines > MAX_HUMAN_DIFF_LINES) return done(`维护者的修改有 ${lines} 行，更像是重写而不是修正，没有总结`)
    wt = await git.createSnapshot(repo, cache, inc.id, head, 'learn')
    const r = await runFix(currentEngine(), {
      worktree: wt, runId: logId, incidentId: inc.id, readOnly: true,
      prompt: learnPrompt({ service: inc.service, title: inc.title, ai, human, existing: repo.rules ?? [] }),
      model: getSetting('review_model').trim() || undefined,
      effort: getSetting('review_effort').trim() || getSetting('fix_effort').trim() || undefined,
      timeoutSec: Number(getSetting('triage_timeout_sec')) || 600,
      title: `learn ${inc.service} ${inc.id.slice(-8)}`
    })
    cost = r.cost
    const found = parseRules(r.text)
    if (found === null) return done('总结结果无法解析')
    const added = addRules(repo.id, found, { status: 'pending', incident_id: inc.id, pr_url: prUrl })
    if (!added.length) return done('这次的修改没有总结出新的规范')
    done(`从维护者的修改中总结出 ${added.length} 条规范，等待确认`, added)
    await notifyRulesLearned(repo, inc, prUrl, added)
  } catch (e) {
    done(`学习出错：${e instanceof Error ? e.message : String(e)}`.slice(0, 600))
  } finally {
    learning.delete(incidentId)
    clearRunLog(logId)
    if (cache && wt) await git.removeWorktree(cache, wt)
  }
}
