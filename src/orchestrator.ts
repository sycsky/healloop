import picomatch from 'picomatch'
import {
  audit, bumpRepoFailure, claimByStatus, eventsForIncident, getIncident, getRepo,
  getSetting, insertRun, listIncidents, listRepos, runsForIncident, updateIncident, updateRun
} from './db.js'
import { clearRunLog, emitIncident, runLog, runLogBuffer } from './bus.js'
import * as git from './git.js'
import { currentEngine, engineLabel, runFix, skillsDir } from './engine.js'
import { runVerify } from './verify.js'
import { createPR, parseGitHub } from './github.js'
import { triage, matchRepo } from './triage.js'
import { materializeSkills } from './skills.js'
import { now as ts, scanSecrets, tail, uid } from './util.js'
import { ACTIVE_STATUSES } from './types.js'
import type { EngineName, Incident, IncidentStatus, Repo, Run } from './types.js'

let active = 0
let ticking = false

export function startOrchestrator(): void {
  recoverInterrupted()
  setInterval(() => { void tick() }, 2000)
}

// 上次进程退出时还在处理中的事件不会再被任何循环领取，启动时收尾
function recoverInterrupted(): void {
  // 分诊没有副作用，直接重新分诊
  for (const inc of claimByStatus('triaging', 'received', -1)) audit(inc.id, 'recovered')
  // 修复流程可能中断在推送之后，不自动重跑，交给人工确认后重试
  for (const status of ACTIVE_STATUSES) {
    for (const inc of listIncidents(status, -1)) {
      const note = status === 'committing'
        ? '服务重启，提交/推送过程被中断。重试前请先检查远端分支和 PR'
        : '服务重启，修复被中断，可点击「手动修复」重试'
      for (const run of runsForIncident(inc.id)) {
        if (run.status === 'running') updateRun(run.id, { status: 'failed', error: note, finished_at: ts() })
      }
      setStatus(inc.id, 'failed', note)
    }
  }
}

async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    if (getSetting('kill_switch') === '1') return
    for (const inc of claimByStatus('received', 'triaging', 5)) {
      audit(inc.id, 'triage_start')
      try {
        await triage(inc)
      } catch (e) {
        setStatus(inc.id, 'escalated', `分诊异常: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const max = Math.max(1, Number(getSetting('max_concurrent')) || 2)
    const capacity = max - active
    if (capacity <= 0) return
    for (const inc of claimByStatus('queued', 'preparing', capacity)) {
      active++
      void processFix(inc).finally(() => { active-- })
    }
  } finally {
    ticking = false
  }
}

function setStatus(id: string, status: IncidentStatus, note?: string): void {
  updateIncident(id, { status, updated_at: ts() })
  audit(id, `status_${status}`, note ? { note } : {})
  const fresh = getIncident(id)
  if (fresh) emitIncident(fresh)
}

function buildPrompt(inc: Incident, repo: Repo, engine: EngineName): string {
  const events = eventsForIncident(inc.id, 3)
  const e = events[0]
  const d = inc.decision
  return [
    '你是自动运维修复 Agent，请修复以下线上错误对应的代码缺陷。',
    '',
    `## 线上错误（服务: ${inc.service}，累计 ${inc.event_count} 次）`,
    `错误信息: ${e?.message ?? inc.title}`,
    e?.payload ? `原始日志:\n${tail(e.payload, 3000)}` : '',
    d?.hypothesis ? `\n## 决策模型根因假设\n${d.hypothesis}` : '',
    d?.suspected_files?.length ? `疑似文件: ${d.suspected_files.join(', ')}` : '',
    repo.skills?.length ? `\n## 可用调查技能（先查线索再修复）\n${repo.skills.map(s => `- ${s.name}: ${s.description}`).join('\n')}\n这些技能位于 ${skillsDir(engine)}/，先阅读对应 SKILL.md 了解用法，按文档运行脚本核实根因（查数据、拉日志链路），不要仅凭单条报错猜测。脚本配置在 .devops-env.json。` : '',
    '',
    '## 要求',
    '1. 最小改动修复根因，不做无关重构，不新增依赖',
    '2. 禁止执行任何 git 写操作（commit/push/reset/checkout/add/branch/stash 等），git 完全由外部系统管理，你只负责改代码和跑测试',
    repo.test_cmd ? `3. 修复后运行 \`${repo.test_cmd}\` 确认通过` : '3. 尽量自行验证改动正确性',
    repo.deny_paths.length ? `4. 禁止修改这些路径: ${repo.deny_paths.join(', ')}` : '',
    '5. 完成后用一两句话总结改动内容和原因'
  ].filter(Boolean).join('\n')
}

function checkGuardrails(diff: string, files: string[], repo: Repo): void {
  const maxLines = Number(getSetting('max_diff_lines')) || 400
  if (diff.split('\n').length > maxLines) {
    throw new Error(`改动超过 ${maxLines} 行上限，转人工处理`)
  }
  for (const pattern of repo.deny_paths) {
    const isMatch = picomatch(pattern, { dot: true })
    const hit = files.find(f => isMatch(f))
    if (hit) throw new Error(`改动触及禁止路径 ${pattern}（文件 ${hit}）`)
  }
  const secrets = scanSecrets(diff)
  if (secrets.length) throw new Error(`diff 中检测到疑似密钥: ${secrets.join(', ')}，已阻止提交`)
}

async function processFix(inc: Incident): Promise<void> {
  const run: Run = {
    id: uid('run'), incident_id: inc.id, status: 'running', worktree: '', session_id: '',
    diff: '', test_output: '', log: '', cost: 0, tokens: 0, error: '',
    started_at: ts(), finished_at: null
  }
  insertRun(run)
  const log = (line: string) => runLog(run.id, inc.id, line)
  let cache = ''
  let wt = ''
  let succeeded = false
  const repo = inc.repo_id ? getRepo(inc.repo_id) : null
  // 整个修复流程固定用同一引擎，中途改设置不影响会话续接
  const engine = currentEngine()
  const label = engineLabel(engine)
  const excludes = (r: Repo) => ['.opencode/', '.devops-env.json', ...(engine === 'claude' ? (r.skills ?? []).map(s => `${skillsDir(engine)}/${s.name}/`) : [])]

  try {
    if (!repo) throw new Error('事件未绑定仓库')
    const token = getSetting('github_token')
    log(`[prepare] 拉取 ${repo.name} 最新代码…`)
    cache = await git.ensureCache(repo, token)
    const created = await git.createWorktree(repo, cache, inc.id)
    wt = created.path
    git.addExclude(cache, excludes(repo))
    materializeSkills(wt, repo, skillsDir(engine))
    updateRun(run.id, { worktree: wt })
    updateIncident(inc.id, { branch: created.branch, updated_at: ts() })
    log(`[prepare] worktree: ${wt} 分支: ${created.branch}` + (repo.skills?.length ? `，物化 ${repo.skills.length} 个 skill` : ''))

    setStatus(inc.id, 'fixing')
    log(`[fix] 调用 ${label} 修复…`)
    const timeoutSec = Number(getSetting('fix_timeout_sec')) || 1800
    let result = await runFix(engine, {
      worktree: wt, prompt: buildPrompt(inc, repo, engine), runId: run.id, incidentId: inc.id,
      timeoutSec, title: `autofix ${inc.service} ${inc.id.slice(-8)}`
    })
    updateRun(run.id, { session_id: result.sessionId, cost: result.cost, tokens: result.tokens })
    run.cost = result.cost
    run.tokens = result.tokens
    log(`[fix] ${label} 完成（tokens=${result.tokens} cost=$${result.cost.toFixed(4)}）`)

    const verifyTimeout = Number(getSetting('verify_timeout_sec')) || 900
    const maxAttempts = 3
    let attempt = 0
    const accum = (r: { cost: number; tokens: number; sessionId: string }) => {
      run.cost += r.cost
      run.tokens += r.tokens
      updateRun(run.id, { cost: run.cost, tokens: run.tokens, session_id: r.sessionId })
    }
    for (;;) {
      let staged: { diff: string; files: string[] }
      try {
        staged = await git.stageAndDiff(wt)
        if (!staged.diff.trim()) throw new Error(`${label} 未产生任何代码改动`)
        checkGuardrails(staged.diff, staged.files, repo)
      } catch (ge) {
        const gmsg = ge instanceof Error ? ge.message : String(ge)
        attempt++
        if (attempt > maxAttempts) throw ge
        if (/基线丢失|HEAD 无效/.test(gmsg)) {
          log(`[recover] git 基线被破坏，重建 worktree 重新修复（第 ${attempt} 轮）`)
          const rc = await git.createWorktree(repo, cache, inc.id)
          wt = rc.path
          git.addExclude(cache, excludes(repo))
          materializeSkills(wt, repo, skillsDir(engine))
          updateRun(run.id, { worktree: wt })
          setStatus(inc.id, 'fixing')
          result = await runFix(engine, { worktree: wt, prompt: buildPrompt(inc, repo, engine), runId: run.id, incidentId: inc.id, timeoutSec, title: `autofix ${inc.service} ${inc.id.slice(-8)}` })
          accum(result)
          continue
        }
        log(`[guard] 护栏拒绝，第 ${attempt} 轮喂回 AI 返修：${gmsg}`)
        setStatus(inc.id, 'fixing')
        result = await runFix(engine, { worktree: wt, runId: run.id, incidentId: inc.id, timeoutSec, sessionId: result.sessionId, prompt: `你的改动被护栏拒绝，请修正代码（禁止执行任何 git 写操作，git 由外部系统管理）：\n${gmsg}` })
        accum(result)
        continue
      }
      updateRun(run.id, { diff: staged.diff })
      log(`[guard] 改动 ${staged.files.length} 个文件，${staged.diff.split('\n').length} 行，护栏通过`)

      setStatus(inc.id, 'verifying')
      log('[verify] 运行验证命令…')
      const v = await runVerify(repo, wt, verifyTimeout)
      updateRun(run.id, { test_output: v.output })
      if (v.ok) {
        log('[verify] 验证通过')
        break
      }
      attempt++
      if (attempt > maxAttempts) throw new Error(`验证失败（已重试 ${maxAttempts} 轮）:\n${tail(v.output, 1500)}`)
      log(`[verify] 未通过，第 ${attempt} 轮喂回 AI 返修…`)
      setStatus(inc.id, 'fixing')
      result = await runFix(engine, { worktree: wt, runId: run.id, incidentId: inc.id, timeoutSec, sessionId: result.sessionId, prompt: `验证未通过，请继续修复直到通过（禁止执行任何 git 写操作）。验证输出:\n${tail(v.output, 4000)}` })
      accum(result)
    }

    setStatus(inc.id, 'committing')
    const message = `fix(${inc.service}): ${inc.title.slice(0, 80)}\n\nautofix-incident: ${inc.id}\nevents: ${inc.event_count}`
    await git.commit(wt, message)
    log('[commit] 已提交')

    const gh = parseGitHub(repo.url)
    if (repo.policy === 'direct') {
      await git.push(wt, repo, token, repo.default_branch)
      log(`[push] 已直接推送到 ${repo.default_branch}`)
      updateIncident(inc.id, { pr_url: '', updated_at: ts() })
      setStatus(inc.id, 'pushed', '直接推送主分支')
    } else {
      await git.push(wt, repo, token, created.branch)
      log(`[push] 已推送分支 ${created.branch}`)
      if (gh && token && repo.policy === 'pr') {
        const url = await createPR(token, gh, {
          title: `[autofix] ${inc.service}: ${inc.title.slice(0, 60)}`,
          head: created.branch,
          base: repo.default_branch,
          body: [
            `自动运维修复 incident \`${inc.id}\``,
            '',
            `- 服务: ${inc.service}`,
            `- 错误: ${inc.title}`,
            `- 累计事件: ${inc.event_count}`,
            inc.decision?.hypothesis ? `- 根因假设: ${inc.decision.hypothesis}` : '',
            `- ${label} 会话: ${result.sessionId}`,
            '',
            '验证命令已通过。请人工审查后合并。'
          ].filter(Boolean).join('\n')
        })
        updateIncident(inc.id, { pr_url: url, updated_at: ts() })
        setStatus(inc.id, 'pr_opened', url)
        log(`[pr] ${url}`)
      } else {
        setStatus(inc.id, 'pushed', gh ? '未配置 GitHub token，仅推送分支' : '非 GitHub 远端，仅推送分支')
      }
    }
    bumpRepoFailure(repo.id, false)
    updateRun(run.id, { status: 'success' })
    succeeded = true
  } catch (e) {
    const cause = (e as any)?.cause?.message ?? (e as any)?.cause?.code
    const msg = (e instanceof Error ? e.message : String(e)) + (cause ? ` (${cause})` : '')
    log(`[failed] ${msg}`)
    updateRun(run.id, { status: 'failed', error: msg })
    setStatus(inc.id, 'failed', msg)
    if (repo) bumpRepoFailure(repo.id, true)
  } finally {
    updateRun(run.id, { finished_at: ts(), log: runLogBuffer(run.id).join('\n') })
    if (succeeded && cache && wt) await git.removeWorktree(cache, wt)
    clearRunLog(run.id)
  }
}

export function manualFix(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || ['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'committing'].includes(inc.status)) return false
  if (!inc.repo_id) {
    const repo = matchRepo(inc.service, listRepos())
    if (!repo) return false
    updateIncident(id, { repo_id: repo.id, updated_at: ts() })
  }
  updateIncident(id, { status: 'queued', updated_at: ts() })
  audit(id, 'manual_fix')
  const fresh = getIncident(id)
  if (fresh) emitIncident(fresh)
  return true
}

export function skipIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || ['preparing', 'fixing', 'verifying', 'committing', 'triaging'].includes(inc.status)) return false
  setStatus(id, 'skipped', '人工跳过')
  return true
}

export function resolveIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || ['preparing', 'fixing', 'verifying', 'committing', 'triaging'].includes(inc.status)) return false
  setStatus(id, 'resolved', '人工关闭')
  return true
}