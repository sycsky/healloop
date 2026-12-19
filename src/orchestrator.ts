import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import picomatch from 'picomatch'
import {
  audit, bumpRepoFailure, claimByStatus, eventsForIncident, getIncident, getRepo,
  getSetting, insertRun, listIncidents, listRepos, runsForIncident, updateIncident, updateRun,
  deleteQuestion, getQuestion, saveQuestion
} from './db.js'
import { clearRunLog, emitIncident, runLog, runLogBuffer } from './bus.js'
import * as git from './git.js'
import { currentEngine, engineLabel, runFix, skillsDir } from './engine.js'
import { runVerify } from './verify.js'
import { upgrading } from './upgrade.js'
import { FORGE_LABEL, forgeOf, openPullRequest, prNoun, repoToken } from './forge.js'
import { triage, matchRepo } from './triage.js'
import { materializeSkills } from './skills.js'
import { execShell, now as ts, scanSecrets, tail, uid } from './util.js'
import { ASK_INSTRUCTIONS, MAX_QUESTIONS, parseAsk, type Ask } from './ask.js'
import { parseVerdict, reviewPrompt, type Verdict } from './review.js'
import { describeSignature, label as reproLabel, MISSING_DECLARATION, parseDeclaration, REPRO_INSTRUCTIONS, reworkPrompt, signatureOf, stripTags, unmatched, type Declaration, type Repro } from './repro.js'
import { attackLabel, attackSection, runAttack, stripAttackTags, type Attack } from './attack.js'
import { rulesBlock } from './learn.js'
import { ACTIVE_STATUSES, DIRECT_PUSH_NOTE, SELFTEST_REPO_ID } from './types.js'
import type { EngineName, Incident, IncidentStatus, Repo, Run } from './types.js'

let active = 0
let triaging = 0
let ticking = false

async function runTriage(inc: Incident): Promise<void> {
  audit(inc.id, 'triage_start')
  try {
    await triage(inc)
  } catch (e) {
    setStatus(inc.id, 'escalated', `分诊异常: ${e instanceof Error ? e.message : String(e)}`)
  }
}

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
      deleteQuestion(inc.id)
      setStatus(inc.id, 'failed', note)
    }
  }
}

async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    if (getSetting('kill_switch') === '1' || upgrading()) return
    const max = Math.max(1, Number(getSetting('max_concurrent')) || 2)
    // 编码引擎分诊要读代码，一次可能几分钟，和修复一样放到后台并发跑，不卡住主循环
    for (const inc of claimByStatus('received', 'triaging', Math.max(0, max - triaging))) {
      triaging++
      void runTriage(inc).finally(() => { triaging-- })
    }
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

const SUMMARY_FORMAT = '完成后用中文做总结，写给没看代码的人，分三行：「原因：为什么会出这个错」「改动：改了什么、对功能有什么影响」「预防：以后怎样避免同类问题（如加校验、补测试、改流程），想不到就写无」'

// 取引擎回复里的总结部分，用于通知
function summaryOf(text: string): string {
  const clean = stripAttackTags(stripTags(text)).replace(/\*\*/g, '').trim()
  const at = clean.lastIndexOf('原因：')
  return at >= 0 ? clean.slice(at, at + 800) : tail(clean, 600)
}

// 复现需要测试框架；自检的演示项目禁止改测试，不做复现
const reproActive = (repo: Repo) => getSetting('repro_enabled') === '1' && !!repo.test_cmd.trim() && repo.id !== SELFTEST_REPO_ID
const attackActive = (repo: Repo) => getSetting('attack_enabled') === '1' && !!repo.test_cmd.trim() && repo.id !== SELFTEST_REPO_ID

function buildPrompt(inc: Incident, repo: Repo, engine: EngineName, canAsk: boolean): string {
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
    reproActive(repo) ? `\n${REPRO_INSTRUCTIONS}` : '',
    rulesBlock(repo) ? `\n${rulesBlock(repo)}` : '',
    '',
    '## 要求',
    '1. 最小改动修复根因，不做无关重构，不新增依赖',
    '2. 禁止执行任何 git 写操作（commit/push/reset/checkout/add/branch/stash 等），git 完全由外部系统管理，你只负责改代码和跑测试',
    repo.test_cmd ? `3. 修复后运行 \`${repo.test_cmd}\` 确认通过` : '3. 尽量自行验证改动正确性',
    repo.deny_paths.length ? `4. 禁止修改这些路径: ${repo.deny_paths.join(', ')}` : '',
    `5. ${SUMMARY_FORMAT}`,
    `6. ${NO_CHANGE_HINT}`,
    canAsk ? `\n${ASK_INSTRUCTIONS}` : ''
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

// 引擎停下来提问时抛出，中断当前流程但保留 worktree 和会话
class NeedDecision extends Error {
  constructor(public ask: Ask, public sessionId: string) { super('等待人工选择') }
}

// 审查出任何问题都算不通过，宁可多让人看一眼
async function reviewChange(inc: Incident, repo: Repo, engine: EngineName, wt: string, diff: string, run: Run, repro: Repro | null, attack: Attack | null): Promise<Verdict> {
  const e = eventsForIncident(inc.id, 1)[0]
  try {
    const before = await git.snapshot(wt)
    const r = await runFix(engine, {
      worktree: wt, runId: run.id, incidentId: inc.id, readOnly: true,
      model: getSetting('review_model').trim() || undefined,
      effort: getSetting('review_effort').trim() || getSetting('fix_effort').trim() || undefined,
      timeoutSec: Number(getSetting('fix_timeout_sec')) || 1800,
      title: `review ${inc.service} ${inc.id.slice(-8)}`,
      prompt: reviewPrompt({ error: e?.message ?? inc.title, payload: e?.payload ?? '', diff, testCmd: repo.test_cmd, repro, attack, rules: rulesBlock(repo) })
    })
    run.cost += r.cost
    run.tokens += r.tokens
    updateRun(run.id, { cost: run.cost, tokens: run.tokens })
    if (await git.snapshot(wt) !== before) {
      return { pass: false, errored: true, summary: '审查期间代码被改动，结论作废', issues: [] }
    }
    return parseVerdict(r.text)
  } catch (err) {
    return { pass: false, errored: true, summary: `审查调用失败: ${err instanceof Error ? err.message : String(err)}`.slice(0, 600), issues: [] }
  }
}

// 对抗测试：攻击者另开会话（新会话，不带修复思路），只许新建测试文件
async function attackChange(ctx: {
  inc: Incident; repo: Repo; engine: EngineName; wt: string; diff: string; run: Run; repro: Repro | null
  timeoutSec: number; log: (l: string) => void
  fixer: (prompt: string) => Promise<{ text: string }>
}): Promise<Attack> {
  const { inc, repo, engine, wt, run } = ctx
  const e = eventsForIncident(inc.id, 1)[0]
  return runAttack({
    wt, diff: ctx.diff, error: e?.message ?? inc.title, payload: e?.payload ?? '', testCmd: repo.test_cmd,
    repro: ctx.repro, rules: rulesBlock(repo), denyPaths: repo.deny_paths, timeoutSec: ctx.timeoutSec, log: ctx.log,
    attacker: async prompt => {
      const r = await runFix(engine, {
        worktree: wt, runId: run.id, incidentId: inc.id, prompt,
        model: getSetting('review_model').trim() || undefined,
        effort: getSetting('review_effort').trim() || getSetting('fix_effort').trim() || undefined,
        timeoutSec: Number(getSetting('fix_timeout_sec')) || 1800,
        title: `attack ${inc.service} ${inc.id.slice(-8)}`
      })
      run.cost += r.cost
      run.tokens += r.tokens
      updateRun(run.id, { cost: run.cost, tokens: run.tokens })
      return r
    },
    fixer: prompt => ctx.fixer(`${prompt}\n${SUMMARY_FORMAT}。`)
  })
}

const NO_CHANGE_HINT = '如果核实后确认当前代码不需要修改（例如已经修复过，或问题出在配置、数据、环境上），不要硬改，在回复末尾输出 <no-change>依据</no-change>。'

// 引擎核实后认为不用改代码，交给人确认，不算修复失败
class NoChange extends Error {}
class EmptyDiff extends Error {}

// 独立核实 AI 声明的复现测试：修复后必须通过；业务代码换回修复前、只保留测试文件时必须失败，且失败方式与线上一致
export async function checkRepro(inc: Incident, wt: string, decl: Declaration | null, changed: string[], timeoutSec: number, log: (l: string) => void): Promise<Repro> {
  if (!decl) return { status: 'not_reproduced', reason: 'AI 没有说明复现情况' }
  if (decl.kind === 'no-repro') return { status: 'skipped', reason: decl.reason }
  if (decl.kind === 'invalid') return { status: 'not_reproduced', reason: decl.reason }
  const base = { command: decl.command, files: decl.files }
  if (!decl.files.some(f => changed.includes(f))) {
    return { ...base, status: 'not_reproduced', reason: `声明的测试文件不在这次的改动里：${decl.files.join(', ')}` }
  }
  const e = eventsForIncident(inc.id, 1)[0]
  const sig = signatureOf(e?.message ?? inc.title, e?.payload ?? '')
  if (!sig.type && !sig.core) {
    return { ...base, status: 'not_reproduced', reason: '线上报错里没有可核对的异常类型或错误信息，无法确认测试复现的是同一个问题' }
  }
  log(`[repro] 修复后运行复现测试：${decl.command}`)
  const fixed = await execShell(decl.command, { cwd: wt, timeout: timeoutSec * 1000 })
  if (fixed.code === 127) return { ...base, status: 'not_reproduced', reason: '复现命令在服务器上找不到', output: tail(fixed.stdout + fixed.stderr, 6000) }
  if (fixed.code !== 0) return { ...base, status: 'not_reproduced', reason: `修复后复现测试仍然失败（退出码 ${fixed.code}）`, output: tail(fixed.stdout + fixed.stderr, 6000) }
  log('[repro] 业务代码换回修复前的版本，再运行一次…')
  const before = await git.withBaseSources(wt, decl.files, () => execShell(decl.command, { cwd: wt, timeout: timeoutSec * 1000 }))
  const output = tail(before.stdout + before.stderr, 20000)
  if (before.code === 0) return { ...base, status: 'not_reproduced', reason: '在修复前的代码上测试也能通过，没有复现出问题', output: tail(output, 6000) }
  const miss = unmatched(sig, output)
  if (miss.length) {
    return { ...base, status: 'not_reproduced', reason: `修复前测试失败了，但失败方式和线上不一致：输出里没有${miss.join('、')}`, output: tail(output, 6000) }
  }
  return { ...base, status: 'reproduced', reason: `修复前失败，${describeSignature(sig)}与线上一致；修复后通过`, output: tail(output, 6000) }
}

async function processFix(inc: Incident): Promise<void> {
  // 有已回答的问题且现场还在，就接着原来的运行和会话做
  const pending = getQuestion(inc.id)
  const prior = pending?.answer != null
    ? runsForIncident(inc.id).find(r => r.id === pending.run_id && r.worktree && existsSync(r.worktree))
    : undefined
  const resume = prior ? pending! : null
  const run: Run = prior ? { ...prior, status: 'running' } : {
    id: uid('run'), incident_id: inc.id, status: 'running', worktree: '', session_id: '',
    diff: '', test_output: '', log: '', cost: 0, tokens: 0, error: '', review: '', repro: '', attack: '',
    started_at: ts(), finished_at: null
  }
  if (prior) updateRun(run.id, { status: 'running', finished_at: null })
  else insertRun(run)
  const priorLog = prior?.log ?? ''
  const log = (line: string) => runLog(run.id, inc.id, line)
  let cache = ''
  let wt = ''
  let succeeded = false
  let paused = false
  let asked = resume?.round ?? 0
  // AI 最近一次的复现说明；后续返修的回复不一定会重复
  let declared: Declaration | null = null
  const repo = inc.repo_id ? getRepo(inc.repo_id) : null
  // 整个修复流程固定用同一引擎，中途改设置不影响会话续接
  const engine = resume?.engine ?? currentEngine()
  const label = engineLabel(engine)
  const excludes = (r: Repo) => ['.opencode/', '.devops-env.json', ...(engine === 'claude' ? (r.skills ?? []).map(s => `${skillsDir(engine)}/${s.name}/`) : [])]

  try {
    if (!repo) throw new Error('事件未绑定仓库')
    const token = repoToken(repo)
    const timeoutSec = Number(getSetting('fix_timeout_sec')) || 1800
    const canAsk = () => getSetting('allow_questions') === '1' && repo.id !== SELFTEST_REPO_ID && asked < MAX_QUESTIONS

    const callEngine = async (prompt: string, sessionId?: string) => {
      const r = await runFix(engine, {
        worktree: wt, prompt, sessionId, runId: run.id, incidentId: inc.id,
        timeoutSec, title: `autofix ${inc.service} ${inc.id.slice(-8)}`,
        effort: getSetting('fix_effort').trim() || undefined
      })
      run.cost += r.cost
      run.tokens += r.tokens
      run.session_id = r.sessionId
      updateRun(run.id, { cost: run.cost, tokens: run.tokens, session_id: r.sessionId })
      declared = parseDeclaration(r.text) ?? declared
      const ask = canAsk() ? parseAsk(r.text) : null
      if (ask) throw new NeedDecision(ask, r.sessionId)
      return r
    }

    let branch: string
    let result: Awaited<ReturnType<typeof callEngine>>
    if (resume) {
      cache = git.cachePath(repo.id)
      wt = run.worktree
      branch = inc.branch
      deleteQuestion(inc.id)
      setStatus(inc.id, 'fixing')
      log(`[fix] 收到选择「${resume.answer}」，${label} 继续修复…`)
      const reply = `问题：${resume.question}\n人工的决定：${resume.answer}\n请按这个决定完成修复（禁止执行任何 git 写操作）。${SUMMARY_FORMAT}。` +
        (canAsk() ? '' : '之后不要再提问，自行判断。')
      result = await callEngine(reply, run.session_id)
    } else {
      deleteQuestion(inc.id)
      log(`[prepare] 拉取 ${repo.name} 最新代码…`)
      cache = await git.ensureCache(repo, token)
      const created = await git.createWorktree(repo, cache, inc.id)
      wt = created.path
      branch = created.branch
      git.addExclude(cache, excludes(repo))
      materializeSkills(wt, repo, skillsDir(engine))
      updateRun(run.id, { worktree: wt })
      updateIncident(inc.id, { branch, updated_at: ts() })
      log(`[prepare] worktree: ${wt} 分支: ${branch}` + (repo.skills?.length ? `，物化 ${repo.skills.length} 个 skill` : ''))

      setStatus(inc.id, 'fixing')
      log(`[fix] 调用 ${label} 修复…`)
      result = await callEngine(buildPrompt(inc, repo, engine, canAsk()))
    }
    log(`[fix] ${label} 完成（tokens=${run.tokens} cost=$${run.cost.toFixed(4)}）`)

    const verifyTimeout = Number(getSetting('verify_timeout_sec')) || 900
    const maxAttempts = 3
    let attempt = 0
    let reworked = false
    let nudged = false
    let verdict: Verdict | null = null
    const reproOn = reproActive(repo)
    let repro: Repro | null = null
    let reproReworked = false
    const attackOn = attackActive(repo)
    let attack: Attack | null = null
    for (;;) {
      let staged: { diff: string; files: string[] }
      try {
        staged = await git.stageAndDiff(wt)
        if (!staged.diff.trim()) throw new EmptyDiff(`${label} 未产生任何代码改动`)
        checkGuardrails(staged.diff, staged.files, repo)
      } catch (ge) {
        if (ge instanceof EmptyDiff) {
          const why = [...result.text.matchAll(/<no-change>\s*([\s\S]*?)\s*<\/no-change>/g)].pop()?.[1]
          if (why) throw new NoChange(why.slice(0, 800))
          // 只中性地确认一次，反复催促会逼着引擎为改而改
          if (nudged) throw ge
          nudged = true
          log('[guard] 没有代码改动，向引擎确认')
          setStatus(inc.id, 'fixing')
          result = await callEngine(`没有检测到任何代码改动。需要修改就动手改（禁止执行任何 git 写操作）。${NO_CHANGE_HINT}`, result.sessionId)
          continue
        }
        const gmsg = ge instanceof Error ? ge.message : String(ge)
        // 对抗测试让改动超出护栏（行数上限、疑似密钥）时只是不提交这些测试，不让修复引擎为此返工
        const prev = attack as Attack | null
        if (prev?.files?.length && !/基线丢失|HEAD 无效/.test(gmsg)) {
          for (const f of prev.files) rmSync(join(wt, f), { force: true })
          attack = { ...prev, files: [], dropped: [...(prev.dropped ?? []), ...prev.files], reason: `${prev.reason}（测试没有提交：${gmsg}）` }
          updateRun(run.id, { attack: JSON.stringify(attack) })
          log(`[attack] 对抗测试触发护栏，不提交这些测试：${gmsg}`)
          continue
        }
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
          result = await callEngine(buildPrompt(inc, repo, engine, canAsk()))
          continue
        }
        log(`[guard] 护栏拒绝，第 ${attempt} 轮喂回 AI 返修：${gmsg}`)
        setStatus(inc.id, 'fixing')
        result = await callEngine(`你的改动被护栏拒绝，请修正代码（禁止执行任何 git 写操作，git 由外部系统管理）。${SUMMARY_FORMAT}。\n${gmsg}`, result.sessionId)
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
        if (reproOn) {
          try {
            repro = await checkRepro(inc, wt, declared, staged.files, verifyTimeout, log)
          } catch (re) {
            // 工作区没还原就不能再往下提交；其他错误（如 git 版本太旧）只是核实没做成
            if (re instanceof git.WorktreeNotRestored) throw re
            repro = { status: 'not_reproduced', reason: `复现核实出错：${re instanceof Error ? re.message : String(re)}`.slice(0, 600) }
          }
          updateRun(run.id, { repro: JSON.stringify(repro) })
          log(`[repro] ${reproLabel(repro)}：${repro.reason}`)
          // 核实不成立就让 AI 修正一次；它判断复现不了（skipped）就不再追问
          if (repro.status === 'not_reproduced' && !reproReworked) {
            reproReworked = true
            setStatus(inc.id, 'fixing')
            result = await callEngine(declared
              ? `${reworkPrompt(repro.reason, repro.output ?? '')}\n${SUMMARY_FORMAT}。`
              : `${MISSING_DECLARATION}${SUMMARY_FORMAT}。`, result.sessionId)
            continue
          }
        }
        // 对抗测试只做一轮；之后测试文件或补修的改动要重新过护栏和验证
        if (attackOn && !attack) {
          setStatus(inc.id, 'reviewing')
          log('[attack] 另开会话写对抗测试，专门找修复没覆盖到的情况…')
          try {
            attack = await attackChange({
              inc, repo, engine, wt, diff: staged.diff, run, repro, timeoutSec: verifyTimeout, log,
              fixer: async prompt => {
                setStatus(inc.id, 'fixing')
                result = await callEngine(prompt, result.sessionId)
                return result
              }
            })
          } catch (ae) {
            if (ae instanceof NeedDecision) throw ae
            attack = { status: 'errored', reason: `对抗测试出错：${ae instanceof Error ? ae.message : String(ae)}`.slice(0, 600) }
          }
          updateRun(run.id, { attack: JSON.stringify(attack) })
          log(`[attack] ${attackLabel(attack)}：${attack.reason}`)
          if (attack.status !== 'skipped') continue
        }
        if (getSetting('review_enabled') !== '1') break
        setStatus(inc.id, 'reviewing')
        log('[review] 另开会话审查改动…')
        verdict = await reviewChange(inc, repo, engine, wt, staged.diff, run, repro, attack)
        updateRun(run.id, { review: JSON.stringify(verdict) })
        log(`[review] ${verdict.pass ? '通过' : '未通过'}：${verdict.summary}${verdict.issues.map(i => `\n  - ${i}`).join('')}`)
        // 有具体意见就让修复引擎返工一次；审查本身出错则没什么可返工的
        if (verdict.pass || verdict.errored || reworked) break
        reworked = true
        setStatus(inc.id, 'fixing')
        result = await callEngine(`代码审查未通过，请据此修正（禁止执行任何 git 写操作）。如果认为某条意见不成立，保留原实现并说明理由。${SUMMARY_FORMAT}。\n${verdict.summary}\n${verdict.issues.map(i => `- ${i}`).join('\n')}`, result.sessionId)
        continue
      }
      // 缺命令是服务器环境问题，让引擎返修没有意义
      if (v.missing) throw new Error(`验证命令在服务器上跑不起来（找不到命令），请在服务器安装所需工具或修改验证命令。本次改动没有提交，可在下方「代码改动」查看。\n${tail(v.output, 600)}`)
      attempt++
      if (attempt > maxAttempts) throw new Error(`验证失败（已重试 ${maxAttempts} 轮）:\n${tail(v.output, 1500)}`)
      log(`[verify] 未通过，第 ${attempt} 轮喂回 AI 返修…`)
      setStatus(inc.id, 'fixing')
      result = await callEngine(`验证未通过，请继续修复直到通过（禁止执行任何 git 写操作）。${SUMMARY_FORMAT}。验证输出:\n${tail(v.output, 4000)}`, result.sessionId)
    }

    setStatus(inc.id, 'committing')
    const message = `fix(${inc.service}): ${inc.title.slice(0, 80)}\n\nautofix-incident: ${inc.id}\nevents: ${inc.event_count}`
    await git.commit(wt, message)
    log('[commit] 已提交')
    audit(inc.id, 'change_summary', { note: summaryOf(result.text), commit: await git.headSha(wt) })

    const forge = forgeOf(repo)
    const approved = !verdict || verdict.pass
    const reproduced = !reproOn || repro?.status === 'reproduced'
    const undisputed = attack?.status !== 'disputed'
    // 直推主分支要同时满足：审查通过、配了测试命令（否则没有任何自动化验证兜底）、开启复现时确实复现了、对抗测试没有争议
    const direct = repo.policy === 'direct' && approved && !!repo.test_cmd.trim() && reproduced && undisputed
    if (repo.policy === 'direct' && !direct) {
      const why = !approved ? 'AI 审查未通过' : !repo.test_cmd.trim() ? '仓库没有配置测试命令' : !reproduced ? '没有复现出线上错误' : '对抗测试有争议'
      audit(inc.id, 'direct_downgraded', { note: `${why}，没有推到主分支，改为提交分支待人工合并` })
      log(`[push] ${why}，不直推主分支`)
    }
    if (direct) {
      await git.push(wt, repo, token, repo.default_branch)
      log(`[push] 已直接推送到 ${repo.default_branch}`)
      updateIncident(inc.id, { pr_url: '', updated_at: ts() })
      setStatus(inc.id, 'pushed', DIRECT_PUSH_NOTE)
    } else {
      await git.push(wt, repo, token, branch)
      log(`[push] 已推送分支 ${branch}`)
      if (forge?.kind && token) {
        const url = await openPullRequest(forge, token, {
          title: `[autofix]${approved ? '' : '[审查未通过]'} ${inc.service}: ${inc.title.slice(0, 60)}`,
          head: branch,
          base: repo.default_branch,
          body: [
            `自动运维修复 incident \`${inc.id}\``,
            '',
            `- 服务: ${inc.service}`,
            `- 错误: ${inc.title}`,
            `- 累计事件: ${inc.event_count}`,
            inc.decision?.hypothesis ? `- 根因假设: ${inc.decision.hypothesis}` : '',
            `- ${label} 会话: ${result.sessionId}`,
            repro ? `\n## 复现：${reproLabel(repro)}\n${repro.reason}${repro.command ? `\n\n复现命令：\`${repro.command}\`` : ''}${repro.files?.length ? `\n测试文件：${repro.files.map(f => `\`${f}\``).join('、')}` : ''}` : '',
            attack ? attackSection(attack) : '',
            verdict ? `\n## AI 审查：${verdict.pass ? '通过' : '未通过'}\n${verdict.summary}${verdict.issues.map(i => `\n- ${i}`).join('')}` : '',
            '',
            repo.test_cmd.trim() ? '验证命令已通过。请人工审查后合并。' : '仓库没有配置测试命令，改动未经测试。请人工审查后合并。'
          ].filter(Boolean).join('\n')
        })
        updateIncident(inc.id, { pr_url: url, updated_at: ts() })
        setStatus(inc.id, 'pr_opened', url)
        log(`[pr] ${url}`)
      } else {
        setStatus(inc.id, 'pushed', forge?.kind
          ? `未配置 ${FORGE_LABEL[forge.kind]} 访问令牌，仅推送分支，没有开${prNoun(forge.kind)}`
          : '没有识别出代码平台（可在仓库设置里指定 GitHub / GitLab / Gitea），仅推送分支')
      }
    }
    bumpRepoFailure(repo.id, false)
    updateRun(run.id, { status: 'success' })
    succeeded = true
  } catch (e) {
    if (e instanceof NeedDecision) {
      paused = true
      saveQuestion({ incident_id: inc.id, run_id: run.id, engine, ...e.ask, answer: null, round: asked + 1 })
      log(`[ask] ${e.ask.question}\n${e.ask.options.map((o, i) => `  ${i + 1}. ${o}`).join('\n')}`)
      updateRun(run.id, { status: 'waiting', session_id: e.sessionId })
      return
    }
    if (e instanceof NoChange) {
      log(`[fix] ${label} 判断无需修改代码：${e.message}`)
      updateRun(run.id, { status: 'no_change' })
      setStatus(inc.id, 'escalated', `AI 判断无需修改代码，请确认后关闭事件。依据：${e.message}`)
      succeeded = true // 现场没有改动，可以清掉
      return
    }
    const cause = (e as any)?.cause?.message ?? (e as any)?.cause?.code
    const msg = (e instanceof Error ? e.message : String(e)) + (cause ? ` (${cause})` : '')
    log(`[failed] ${msg}`)
    updateRun(run.id, { status: 'failed', error: msg })
    setStatus(inc.id, 'failed', msg)
    if (repo) bumpRepoFailure(repo.id, true)
  } finally {
    updateRun(run.id, { finished_at: ts(), log: [priorLog, ...runLogBuffer(run.id)].filter(Boolean).join('\n') })
    if (succeeded && cache && wt) await git.removeWorktree(cache, wt)
    clearRunLog(run.id)
    // 日志和现场落库之后再切状态，人一收到通知就能回答
    if (paused) setStatus(inc.id, 'waiting', getQuestion(inc.id)?.question)
  }
}

export function manualFix(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || ['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing', 'waiting'].includes(inc.status)) return false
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
  if (!inc || [...ACTIVE_STATUSES, 'triaging'].includes(inc.status)) return false
  abandonQuestion(inc)
  setStatus(id, 'skipped', '人工跳过')
  return true
}

export function resolveIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || [...ACTIVE_STATUSES, 'triaging'].includes(inc.status)) return false
  abandonQuestion(inc)
  setStatus(id, 'resolved', '人工关闭')
  return true
}
export function answerQuestion(id: string, answer: string): boolean {
  const inc = getIncident(id)
  const q = getQuestion(id)
  if (!inc || inc.status !== 'waiting' || !q || !answer.trim()) return false
  saveQuestion({ ...q, answer: answer.trim().slice(0, 1000) })
  setStatus(id, 'queued', `人工选择：${answer.trim().slice(0, 200)}`)
  return true
}

// 不再回答了：丢弃问题和保留着的现场
export function abandonQuestion(inc: Incident): void {
  const q = getQuestion(inc.id)
  if (!q) return
  const run = runsForIncident(inc.id).find(r => r.id === q.run_id)
  if (run?.status === 'waiting') updateRun(run.id, { status: 'failed', error: '提问未回答，事件已被关闭' })
  if (run?.worktree && inc.repo_id) void git.removeWorktree(git.cachePath(inc.repo_id), run.worktree)
  deleteQuestion(inc.id)
}
