import {
  audit, auditForIncident, findIncidentByIssueUrl, getIncident, getRepo, getSetting, insertEvent, insertIncident,
  listRepos, pushedDirectly, updateIncident
} from './db.js'
import { bus, emitIncident } from './bus.js'
import { closeIssue, closingRef, commitUrl, forgeOf, parseIssueUrl, repoToken, upsertIssueComment, type Forge } from './forge.js'
import { issueDescription, issueOptions, type IssueItem, type LogItem } from './sources.js'
import { now, scanSecrets, uid } from './util.js'
import { L } from './i18n.js'
import { warn } from './term.js'
import { ACTIVE_STATUSES, SELFTEST_REPO_ID } from './types.js'
import type { Incident, IncidentStatus, Repo, Source } from './types.js'

// GitHub Issue 日志源：按 Issue 建事件（一个 Issue 对应一个事件），并把处理进展写回 Issue。
// 写回只维护一条状态评论、原地修改；修好了（直推主分支、PR 合并）关闭 Issue，跳过只评论不关闭

export type IngestResult = { incidentId: string; deduped: boolean } | { ignored: string }

// 还在等审批时 Issue 在 GitHub 上被关掉：事件跳过，不再去 Issue 下评论
export const ISSUE_CLOSED_NOTE = 'Issue 已在 GitHub 上关闭'

// 正在处理、等人处理或修复等合并的，重复触发不理会
const HANDLING: IncidentStatus[] = ['pending', 'received', 'triaging', 'queued', ...ACTIVE_STATUSES, 'waiting', 'pr_opened']

function emit(id: string): void {
  const fresh = getIncident(id)
  if (fresh) emitIncident(fresh)
}

// 日志源绑了仓库就用它，否则按 Issue 所在的仓库找地址对得上的
function matchIssueRepo(source: Source, issue: IssueItem): Repo | null {
  if (source.repo_id) return getRepo(source.repo_id)
  return listRepos().find(r => {
    if (!r.enabled || r.id === SELFTEST_REPO_ID) return false
    const f = forgeOf(r)
    return !!f && f.host.toLowerCase() === issue.host && f.path.toLowerCase() === issue.repo.toLowerCase()
  }) ?? null
}

export function ingestIssue(source: Source, item: LogItem): IngestResult {
  const issue = item.issue!
  const ref = `#${issue.number}`
  const existing = findIncidentByIssueUrl(issue.url)
  const addEvent = (inc: Pick<Incident, 'id' | 'fingerprint' | 'service'>) => insertEvent({
    id: uid('evt'), source_id: source.id, incident_id: inc.id, fingerprint: inc.fingerprint, service: inc.service,
    level: item.level, message: item.message, payload: JSON.stringify(item.payload), received_at: now()
  })

  if (issue.action === 'closed') {
    if (existing?.status !== 'pending') return { ignored: `Issue ${ref} 关闭了` }
    updateIncident(existing.id, { status: 'skipped', updated_at: now() })
    audit(existing.id, 'status_skipped', { note: ISSUE_CLOSED_NOTE })
    emit(existing.id)
    return { incidentId: existing.id, deduped: true }
  }

  const opts = issueOptions(source)
  const start: IncidentStatus = opts.approval ? 'pending' : 'received'
  if (existing) {
    const merging = existing.status === 'pushed' && !pushedDirectly(existing.id)
    if (HANDLING.includes(existing.status) || merging) return { ignored: `Issue ${ref} 已经有事件在处理` }
    // 没有触发标签时，打标签只是补上类型，已经有结果的不重新处理
    if (issue.action === 'labeled' && !opts.label) return { ignored: `Issue ${ref} 已经处理过，加标签不会重新处理` }
    addEvent(existing)
    updateIncident(existing.id, {
      status: start, decision: null, event_count: existing.event_count + 1, updated_at: now(),
      ...(existing.kind === 'task' ? { description: issueDescription(issue) } : {})
    })
    audit(existing.id, 'issue_retriggered', { note: issue.action })
    if (start === 'pending') audit(existing.id, 'status_pending')
    emit(existing.id)
    return { incidentId: existing.id, deduped: true }
  }

  const repo = matchIssueRepo(source, issue)
  // 功能需求和其他类型按需求做：照 Issue 实现，总是开 PR
  const task = issue.type === 'feature' || issue.type === 'other'
  const at = now()
  const inc: Incident = {
    id: uid('inc'), fingerprint: `issue:${issue.repo}#${issue.number}`,
    service: repo ? repo.services.find(s => s !== '*') || repo.name : issue.repo,
    repo_id: repo?.id ?? null, title: item.message.slice(0, 120),
    kind: task ? 'task' : 'error', description: task ? issueDescription(issue) : '',
    status: start, severity: '', decision: null, event_count: 1, pr_url: '', branch: '', issue_url: issue.url,
    created_at: at, updated_at: at
  }
  insertIncident(inc)
  addEvent(inc)
  audit(inc.id, 'received', { source: source.name, issue: true })
  if (start === 'pending') audit(inc.id, 'status_pending')
  emitIncident(inc)
  return { incidentId: inc.id, deduped: false }
}

// ---------- 写回 Issue ----------

interface Update {
  text: string
  // 没有状态评论时要不要新建：只是补充说明的（比如人工关闭）不单独发
  create: boolean
  close: boolean
}

// 回写 GitHub 用的令牌：事件的仓库、地址对得上的仓库、同一个 GitHub 上的其他仓库，最后是设置页的全局 Token
function issueToken(f: Forge, inc: Incident): string {
  const host = f.host.toLowerCase()
  const repos = listRepos().filter(r => r.id !== SELFTEST_REPO_ID)
  const own = inc.repo_id ? repos.find(r => r.id === inc.repo_id) : undefined
  const samePath = repos.filter(r => forgeOf(r)?.path.toLowerCase() === f.path.toLowerCase())
  for (const r of [own, ...samePath, ...repos]) {
    const g = r && forgeOf(r)
    if (r && g?.kind === 'github' && g.host.toLowerCase() === host && repoToken(r)) return repoToken(r)
  }
  return host === 'github.com' ? getSetting('github_token') : ''
}

const lastDetail = (inc: Incident, kind: string): Record<string, any> | null => {
  const row = auditForIncident(inc.id).filter(a => a.kind === kind).pop()
  return row ? JSON.parse(row.detail) : null
}

// 写到 Issue 里的说明：只用分诊 AI 写给人看的理由（带 decision 的 triage_* 记录）。
// 系统出错、额度用完等说明里可能有服务器路径和内部信息，不往公开的 Issue 里写；太长截断，疑似带密钥的不写
function publicReason(inc: Incident): string {
  const row = auditForIncident(inc.id).filter(a => a.kind === `triage_${inc.status}` || a.kind === `status_${inc.status}`).pop()
  const d = row?.kind.startsWith('triage_') ? JSON.parse(row.detail) as { reason?: string; decision?: { duplicate_of?: string } } : null
  // 理由里有别的事件的标题，可能来自内部日志或别人的工单
  if (d?.decision?.duplicate_of) {
    return inc.status === 'skipped' ? L({ zh: '和另一个已经收到的问题重复。', en: 'It duplicates another problem that has already been reported.' })
      : L({ zh: '可能和另一个已经收到的问题重复。', en: 'It may duplicate another problem that has already been reported.' })
  }
  const r = d?.decision ? String(d.reason ?? '').replace(/\s+/g, ' ').trim() : ''
  if (!r || scanSecrets(r).length) return ''
  return r.length > 500 ? `${r.slice(0, 500)}…` : r
}

function updateFor(inc: Incident): Update | null {
  const task = inc.kind === 'task'
  const repo = inc.repo_id ? getRepo(inc.repo_id) : null
  const quote = (text: string) => text ? `\n\n> ${text}` : ''
  switch (inc.status) {
    case 'queued': case 'preparing': case 'fixing': case 'verifying': case 'reviewing': case 'committing':
      return {
        text: task ? L({ zh: '🔧 AI 正在处理这个 Issue。', en: '🔧 An AI is working on this issue.' }) : L({ zh: '🔧 AI 正在修复这个 Issue。', en: '🔧 An AI is fixing this issue.' }),
        create: true, close: false
      }
    case 'waiting':
      return { text: L({ zh: '💬 AI 需要维护者做个选择，回答后会继续。', en: '💬 The AI needs a maintainer to make a choice. It continues once they answer.' }), create: true, close: false }
    case 'escalated':
      return { text: L({ zh: '✋ 没有自动处理，交给维护者来看。', en: '✋ Not handled automatically; a maintainer will take a look.' }) + quote(publicReason(inc)), create: true, close: false }
    case 'failed':
      return { text: L({ zh: '❌ 自动处理没有成功，已交给维护者。', en: '❌ Automatic handling didn’t succeed, so it’s been handed to a maintainer.' }), create: true, close: false }
    case 'skipped': {
      // 跳过可能来自分诊（triage_skipped）或人和 GitHub（status_skipped），看最近的一次
      const last = auditForIncident(inc.id).filter(a => a.kind === 'status_skipped' || a.kind === 'triage_skipped').pop()
      if (last?.kind === 'status_skipped') {
        if (JSON.parse(last.detail).note === ISSUE_CLOSED_NOTE) return null
        return { text: L({ zh: '⏭️ 维护者选择不让 healloop 自动处理这个 Issue。', en: '⏭️ A maintainer chose not to have healloop handle this issue automatically.' }), create: true, close: false }
      }
      return { text: L({ zh: '⏭️ healloop 不会自动处理这个 Issue。', en: '⏭️ healloop won’t handle this issue automatically.' }) + quote(publicReason(inc)), create: true, close: false }
    }
    case 'pr_opened': {
      const autoClose = !!repo && !!closingRef(inc.issue_url, repo)
      return {
        text: (task
          ? L({ zh: `✅ 改动已提交，等维护者审查合并：${inc.pr_url}`, en: `✅ Change submitted for review: ${inc.pr_url}` })
          : L({ zh: `✅ 修复已提交，等维护者审查合并：${inc.pr_url}`, en: `✅ Fix submitted for review: ${inc.pr_url}` }))
          + (autoClose ? L({ zh: '\n\n合并后这个 Issue 会自动关闭。', en: '\n\nThis issue closes automatically when it’s merged.' }) : ''),
        create: true, close: false
      }
    }
    case 'pushed': {
      if (!pushedDirectly(inc.id)) {
        return { text: L({ zh: `⬆️ 改动已推送到分支 \`${inc.branch}\`，等维护者合并。`, en: `⬆️ The change is pushed to branch \`${inc.branch}\`, waiting for a maintainer to merge it.` }), create: true, close: false }
      }
      const sha: string = lastDetail(inc, 'rebased')?.commit || lastDetail(inc, 'change_summary')?.commit || ''
      const f = repo ? forgeOf(repo) : null
      const commit = sha ? (f?.kind ? `[${sha.slice(0, 7)}](${commitUrl(f, sha)})` : `\`${sha.slice(0, 7)}\``) : ''
      const branch = repo?.default_branch ?? 'main'
      return {
        text: commit
          ? L({ zh: `✅ 已修复，改动直接推送到了 \`${branch}\`（提交 ${commit}）。`, en: `✅ Fixed. The change was pushed straight to \`${branch}\` (commit ${commit}).` })
          : L({ zh: `✅ 已修复，改动直接推送到了 \`${branch}\`。`, en: `✅ Fixed. The change was pushed straight to \`${branch}\`.` }),
        create: true, close: true
      }
    }
    case 'resolved': {
      const merged = lastDetail(inc, 'pr_merged')
      if (merged) {
        return {
          text: task ? L({ zh: `✅ 已完成，${merged.url} 已合并。`, en: `✅ Done: ${merged.url} is merged.` }) : L({ zh: `✅ 已修复，${merged.url} 已合并。`, en: `✅ Fixed: ${merged.url} is merged.` }),
          create: true, close: true
        }
      }
      return { text: L({ zh: '☑️ 维护者已在 healloop 里把它标为已解决。', en: '☑️ A maintainer marked this as resolved in healloop.' }), create: false, close: false }
    }
    default:
      return null
  }
}

function commentBody(inc: Incident, text: string): string {
  return [
    `<!-- healloop:${inc.id} -->`,
    `**healloop** · ${text}`,
    '',
    `<sub>${L({ zh: '这条评论由 healloop 自动维护，处理有进展时会更新。', en: 'healloop maintains this comment and updates it as things progress.' })}</sub>`
  ].join('\n')
}

// 每个事件最后写回的内容，没变就不再调接口。只在内存里，重启后第一次状态变化会再写一次（原地修改，不会重复评论）
const written = new Map<string, string>()
const chains = new Map<string, Promise<void>>()

async function syncIssue(id: string): Promise<void> {
  const inc = getIncident(id)
  if (!inc?.issue_url) return
  const update = updateFor(inc)
  if (!update) return
  const key = `${update.text}|${update.close}`
  if (written.get(id) === key) return
  written.set(id, key)
  const commentId: number | undefined = lastDetail(inc, 'issue_comment')?.id
  if (!commentId && !update.create) return
  const target = parseIssueUrl(inc.issue_url)
  if (!target) return
  const token = issueToken(target.forge, inc)
  try {
    if (!token) {
      throw new Error(L({
        zh: '没有能访问这个 Issue 的 GitHub 令牌：在设置页填全局 GitHub Token，或在仓库里填访问令牌',
        en: 'No GitHub token can reach this issue. Set the global GitHub token in Settings, or an access token on the repository.'
      }))
    }
    const newId = await upsertIssueComment(target.forge, token, target.number, commentBody(inc, update.text), commentId)
    if (newId !== commentId) audit(id, 'issue_comment', { id: newId, note: L({ zh: '在 Issue 下留了状态评论', en: 'Posted a status comment on the issue' }) })
    // Issue 重新打开、再处理之后修好了，要再关一次
    const closedAlready = auditForIncident(id).filter(a => a.kind === 'issue_closed' || a.kind === 'issue_retriggered').pop()?.kind === 'issue_closed'
    if (update.close && !closedAlready) {
      await closeIssue(target.forge, token, target.number)
      audit(id, 'issue_closed', { note: L({ zh: '已关闭 GitHub Issue', en: 'Closed the GitHub issue' }) })
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    warn(`回写 Issue 失败 ${inc.issue_url}: ${msg}`, `Updating the issue failed ${inc.issue_url}: ${msg}`)
    audit(id, 'issue_sync_failed', { note: msg.slice(0, 500) })
  }
}

export function initIssueSync(): void {
  bus.on('incident', (inc: Incident) => {
    if (!inc.issue_url || inc.repo_id === SELFTEST_REPO_ID) return
    // 同一个事件的写回排队做，避免两次同时新建评论
    const next = (chains.get(inc.id) ?? Promise.resolve()).then(() => syncIssue(inc.id))
      .catch(e => warn(`回写 Issue 出错: ${e instanceof Error ? e.message : e}`, `Issue update error: ${e instanceof Error ? e.message : e}`))
    chains.set(inc.id, next)
    void next.finally(() => { if (chains.get(inc.id) === next) chains.delete(inc.id) })
  })
}
