import { existsSync } from 'node:fs'
import picomatch from 'picomatch'
import {
  audit, auditForIncident, bumpRepoFailure, claimByStatus, eventsForIncident, getIncident, getRepo,
  getSetting, insertIncident, insertRun, listIncidents, listRepos, runsForIncident, updateIncident, updateRun,
  deleteQuestion, getQuestion, pushedDirectly, sandboxOn, saveQuestion, ticketForIncident
} from './db.js'
import { clearRunLog, emitIncident, runLog, runLogBuffer } from './bus.js'
import * as git from './git.js'
import { currentEngine, engineLabel, runFix, skillsDir } from './engine.js'
import { runVerify } from './verify.js'
import { isPlainFile, readIn, removeIn } from './safefs.js'
import { dropBox, notFound, prepareWorktree, runCommand, SandboxError } from './sandbox.js'
import { upgrading } from './upgrade.js'
import { closingRef, FORGE_LABEL, forgeOf, openPullRequest, prNoun, repoToken } from './forge.js'
import { ISSUE_CAUTION, storedIssue, ticketText } from './sources.js'
import { chooseButton, holdTicket, noteCodeChecked, onTicketMerged, pressTicket, releaseTicket, resumeLinked, ticketButtons, ticketContent, type Choice } from './tickets.js'
import { triage, matchRepo } from './triage.js'
import { materializeSkills } from './skills.js'
import { now as ts, scanSecrets, tail, uid } from './util.js'
import { ASK_INSTRUCTIONS, MAX_QUESTIONS, parseAsk, type Ask } from './ask.js'
import { parseVerdict, reviewPrompt, type Verdict } from './review.js'
import { describeSignature, label as reproLabel, MISSING_DECLARATION, parseDeclaration, REPRO_INSTRUCTIONS, reworkPrompt, signatureOf, issueSignature, stripTags, unmatched, type Declaration, type Repro } from './repro.js'
import { attackLabel, attackSection, blockAttack, runAttack, stripAttackTags, type Attack } from './attack.js'
import { rulesBlock } from './learn.js'
import { L } from './i18n.js'
import { ACTIVE_STATUSES, DIRECT_PUSH_NOTE, SELFTEST_REPO_ID } from './types.js'
import type { EngineName, EventRow, Incident, IncidentStatus, Repo, Run } from './types.js'

let active = 0
let triaging = 0
let ticking = false

async function runTriage(inc: Incident): Promise<void> {
  audit(inc.id, 'triage_start')
  try {
    await triage(inc)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    setStatus(inc.id, 'escalated', L({ zh: `分诊异常: ${msg}`, en: `Triage error: ${msg}` }))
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
        ? L({
          zh: '服务重启，提交/推送过程被中断。重试前请先检查远端分支和 PR',
          en: 'The server restarted while committing or pushing. Check the remote branch and PR before retrying.'
        })
        : L({
          zh: '服务重启，修复被中断，可点击「手动修复」重试',
          en: 'The server restarted and interrupted the fix. Click “Fix again” to retry.'
        })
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
    resumeLinked()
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

// hold：工单留给人确认或选择的按钮，要在通知发出之前记下
function setStatus(id: string, status: IncidentStatus, note?: string, hold?: Choice | null): void {
  updateIncident(id, { status, updated_at: ts() })
  audit(id, `status_${status}`, note ? { note } : {})
  if (hold) holdTicket(id, hold)
  const fresh = getIncident(id)
  if (fresh) emitIncident(fresh)
}

// 需求的总结换一套标题，前端按这些标题分段显示
const summaryFormat = (task = false) => task ? L({
  zh: '完成后用中文做总结，写给没看代码的人，分三行：「实现：做了什么」「影响：对已有功能和使用方式有什么影响，没有就写无」「测试：补了哪些测试、怎么验证的」',
  en: 'When you’re done, write a summary in English for someone who hasn’t read the code, in exactly three lines: “Implemented: what you built”, “Impact: how it affects existing features and how people use them; write None if it doesn’t”, “Tests: which tests you added and how you checked the change”'
}) : L({
  zh: '完成后用中文做总结，写给没看代码的人，分三行：「原因：为什么会出这个错」「改动：改了什么、对功能有什么影响」「预防：以后怎样避免同类问题（如加校验、补测试、改流程），想不到就写无」',
  en: 'When you’re done, write a summary in English for someone who hasn’t read the code, in exactly three lines: “Cause: why this error happened”, “Change: what you changed and how it affects behavior”, “Prevention: how to avoid this kind of problem in future (for example add validation, add tests, change a process); write None if nothing comes to mind”'
})
// 接在别的要求后面时带句末标点
const summaryLine = (task = false) => summaryFormat(task) + L({ zh: '。', en: '.' })

// 取引擎回复里的总结部分，用于通知
function summaryOf(text: string): string {
  const clean = stripAttackTags(stripTags(text)).replace(/\*\*/g, '').trim()
  const at = Math.max(...['原因：', 'Cause:', '实现：', 'Implemented:'].map(h => clean.lastIndexOf(h)))
  return at >= 0 ? clean.slice(at, at + 800) : tail(clean, 600)
}

// 复现需要测试框架；自检的演示项目禁止改测试，不做复现
const reproActive = (repo: Repo) => getSetting('repro_enabled') === '1' && !!repo.test_cmd.trim() && repo.id !== SELFTEST_REPO_ID
const attackActive = (repo: Repo) => getSetting('attack_enabled') === '1' && !!repo.test_cmd.trim() && repo.id !== SELFTEST_REPO_ID

function buildPrompt(inc: Incident, repo: Repo, engine: EngineName, canAsk: boolean): string {
  const events = eventsForIncident(inc.id, 3)
  const e = events[0]
  const issue = inc.issue_url && e ? storedIssue(e.payload) : null
  const ticket = ticketContent(inc)
  const d = inc.decision
  const rules = rulesBlock(repo)
  const skills = repo.skills?.length ? repo.skills.map(s => `- ${s.name}: ${s.description}`).join('\n') : ''
  return L({
    zh: [
      ...(issue ? [
        '你是自动运维修复 Agent，请修复下面这个 GitHub Issue 报告的代码缺陷。',
        ISSUE_CAUTION(),
        '',
        `## GitHub Issue #${issue.number}（${issue.url}）`,
        `标题: ${issue.title}`,
        issue.labels.length ? `标签: ${issue.labels.join(', ')}` : '',
        `正文:\n${issue.body || '（没有正文）'}`
      ] : ticket ? [
        '你是自动运维修复 Agent，请修复下面这张用户工单反映的代码缺陷。',
        '',
        ticketText(ticket)
      ] : [
        '你是自动运维修复 Agent，请修复以下线上错误对应的代码缺陷。',
        '',
        `## 线上错误（服务: ${inc.service}，累计 ${inc.event_count} 次）`,
        `错误信息: ${e?.message ?? inc.title}`,
        e?.payload ? `原始日志:\n${tail(e.payload, 3000)}` : ''
      ]),
      d?.hypothesis ? `\n## 决策模型根因假设\n${d.hypothesis}` : '',
      d?.suspected_files?.length ? `疑似文件: ${d.suspected_files.join(', ')}` : '',
      skills ? `\n## 可用调查技能（先查线索再修复）\n${skills}\n这些技能位于 ${skillsDir(engine)}/，先阅读对应 SKILL.md 了解用法，按文档运行脚本核实根因（查数据、拉日志链路），不要仅凭单条报错猜测。${sandboxOn() ? '' : '脚本配置在 .devops-env.json。'}` : '',
      reproActive(repo) ? `\n${REPRO_INSTRUCTIONS()}` : '',
      rules ? `\n${rules}` : '',
      '',
      '## 要求',
      '1. 最小改动修复根因，不做无关重构，不新增依赖',
      '2. 禁止执行任何 git 写操作（commit/push/reset/checkout/add/branch/stash 等），git 完全由外部系统管理，你只负责改代码和跑测试',
      repo.test_cmd ? `3. 修复后运行 \`${repo.test_cmd}\` 确认通过` : '3. 尽量自行验证改动正确性',
      repo.deny_paths.length ? `4. 禁止修改这些路径: ${repo.deny_paths.join(', ')}` : '',
      `5. ${summaryFormat()}`,
      `6. ${noChangeHint()}`,
      canAsk ? `\n${ASK_INSTRUCTIONS()}` : ''
    ],
    en: [
      ...(issue ? [
        'You are an automated operations fixing agent. Fix the code defect reported in the GitHub issue below.',
        ISSUE_CAUTION(),
        '',
        `## GitHub issue #${issue.number} (${issue.url})`,
        `Title: ${issue.title}`,
        issue.labels.length ? `Labels: ${issue.labels.join(', ')}` : '',
        `Description:\n${issue.body || '(no description)'}`
      ] : ticket ? [
        'You are an automated operations fixing agent. Fix the code defect reported in the user ticket below.',
        '',
        ticketText(ticket)
      ] : [
        'You are an automated operations fixing agent. Fix the code defect behind the production error below.',
        '',
        `## Production error (service: ${inc.service}, ${inc.event_count} occurrence${inc.event_count === 1 ? '' : 's'} so far)`,
        `Error message: ${e?.message ?? inc.title}`,
        e?.payload ? `Raw log:\n${tail(e.payload, 3000)}` : ''
      ]),
      d?.hypothesis ? `\n## Root-cause hypothesis from the triage model\n${d.hypothesis}` : '',
      d?.suspected_files?.length ? `Suspected files: ${d.suspected_files.join(', ')}` : '',
      skills ? `\n## Investigation skills (gather evidence before fixing)\n${skills}\nThese skills live in ${skillsDir(engine)}/. Read each SKILL.md first, then run the scripts as documented to confirm the root cause (query data, follow the log trail). Don’t guess from a single error.${sandboxOn() ? '' : ' Script settings are in .devops-env.json.'}` : '',
      reproActive(repo) ? `\n${REPRO_INSTRUCTIONS()}` : '',
      rules ? `\n${rules}` : '',
      '',
      '## Requirements',
      '1. Fix the root cause with the smallest change. No unrelated refactoring, no new dependencies.',
      '2. Don’t run any git write commands (commit, push, reset, checkout, add, branch, stash and so on). git is managed entirely by an external system; you only change code and run tests.',
      repo.test_cmd ? `3. After fixing, run \`${repo.test_cmd}\` and make sure it passes` : '3. Verify the change yourself as well as you can',
      repo.deny_paths.length ? `4. Don’t modify these paths: ${repo.deny_paths.join(', ')}` : '',
      `5. ${summaryFormat()}`,
      `6. ${noChangeHint()}`,
      canAsk ? `\n${ASK_INSTRUCTIONS()}` : ''
    ]
  }).filter(Boolean).join('\n')
}

// 需求：没有线上报错可查，不做复现；要求给新行为补测试
function buildTaskPrompt(inc: Incident, repo: Repo, engine: EngineName, canAsk: boolean): string {
  const rules = rulesBlock(repo)
  const skills = repo.skills?.length ? repo.skills.map(s => `- ${s.name}: ${s.description}`).join('\n') : ''
  return L({
    zh: [
      '你是开发 Agent，请在这个仓库里实现下面的需求。',
      inc.issue_url ? `需求来自 GitHub Issue。${ISSUE_CAUTION()}` : '',
      '',
      `## 需求：${inc.title}`,
      inc.description,
      skills ? `\n## 可用调查技能（需要查数据或日志时用）\n${skills}\n这些技能位于 ${skillsDir(engine)}/，先阅读对应 SKILL.md 了解用法。${sandboxOn() ? '' : '脚本配置在 .devops-env.json。'}` : '',
      rules ? `\n${rules}` : '',
      '',
      '## 要求',
      '1. 先读懂相关代码再动手，按仓库现有的结构和写法实现；只改需求需要的部分，不做无关重构。确实需要新增依赖时，在总结里说明原因',
      '2. 禁止执行任何 git 写操作（commit/push/reset/checkout/add/branch/stash 等），git 完全由外部系统管理，你只负责改代码和跑测试',
      repo.test_cmd ? `3. 用仓库现有的测试框架为新行为补上测试，完成后运行 \`${repo.test_cmd}\` 确认通过` : '3. 仓库没有配置测试命令，尽量自行验证改动正确性',
      repo.deny_paths.length ? `4. 禁止修改这些路径: ${repo.deny_paths.join(', ')}` : '',
      `5. ${summaryFormat(true)}`,
      `6. ${noChangeHint(true)}`,
      canAsk ? `\n${ASK_INSTRUCTIONS()}` : ''
    ],
    en: [
      'You are a development agent. Implement the requirement below in this repository.',
      inc.issue_url ? `The requirement comes from a GitHub issue. ${ISSUE_CAUTION()}` : '',
      '',
      `## Requirement: ${inc.title}`,
      inc.description,
      skills ? `\n## Investigation skills (for when you need to look up data or logs)\n${skills}\nThese skills live in ${skillsDir(engine)}/. Read each SKILL.md first.${sandboxOn() ? '' : ' Script settings are in .devops-env.json.'}` : '',
      rules ? `\n${rules}` : '',
      '',
      '## Requirements',
      '1. Read the relevant code before you start, and follow the repository’s existing structure and style. Change only what the requirement needs; no unrelated refactoring. If you really need a new dependency, explain why in your summary.',
      '2. Don’t run any git write commands (commit, push, reset, checkout, add, branch, stash and so on). git is managed entirely by an external system; you only change code and run tests.',
      repo.test_cmd ? `3. Add tests for the new behavior using the repository’s existing test framework, then run \`${repo.test_cmd}\` and make sure it passes` : '3. The repository has no test command, so verify the change yourself as well as you can',
      repo.deny_paths.length ? `4. Don’t modify these paths: ${repo.deny_paths.join(', ')}` : '',
      `5. ${summaryFormat(true)}`,
      `6. ${noChangeHint(true)}`,
      canAsk ? `\n${ASK_INSTRUCTIONS()}` : ''
    ]
  }).filter(Boolean).join('\n')
}

const promptFor = (inc: Incident, repo: Repo, engine: EngineName, canAsk: boolean) =>
  inc.kind === 'task' ? buildTaskPrompt(inc, repo, engine, canAsk) : buildPrompt(inc, repo, engine, canAsk)

// 审查和对抗测试拿来对照的需求原文
const taskOf = (inc: Incident) => inc.kind === 'task' ? { title: inc.title, description: inc.description } : undefined

// 审查和对抗测试拿来对照的问题原文。工单是外部用户写的，用带提醒的那份
function problemOf(inc: Incident, e: EventRow | undefined): { error: string; payload: string } {
  const ticket = ticketContent(inc)
  return ticket ? { error: ticketText(ticket), payload: '' } : { error: e?.message ?? inc.title, payload: e?.payload ?? '' }
}

function checkGuardrails(diff: string, files: string[], repo: Repo, limitLines = true): void {
  const maxLines = Number(getSetting('max_diff_lines')) || 400
  if (limitLines && diff.split('\n').length > maxLines) {
    throw new Error(L({ zh: `改动超过 ${maxLines} 行上限，转人工处理`, en: `The change exceeds the ${maxLines}-line limit, so it was escalated` }))
  }
  for (const pattern of repo.deny_paths) {
    const isMatch = picomatch(pattern, { dot: true })
    const hit = files.find(f => isMatch(f))
    if (hit) throw new Error(L({ zh: `改动触及禁止路径 ${pattern}（文件 ${hit}）`, en: `The change touches the protected path ${pattern} (file ${hit})` }))
  }
  const secrets = scanSecrets(diff)
  if (secrets.length) throw new Error(L({ zh: `diff 中检测到疑似密钥: ${secrets.join(', ')}，已阻止提交`, en: `The diff looks like it contains secrets: ${secrets.join(', ')}. The commit was blocked.` }))
}

// 对抗测试文件触发了护栏（禁止路径、疑似密钥）
class AttackRejected extends Error {}

// 引擎停下来提问时抛出，中断当前流程但保留 worktree 和会话
class NeedDecision extends Error {
  constructor(public ask: Ask, public sessionId: string) { super(L({ zh: '等待人工选择', en: 'Waiting for a human to choose' })) }
}

// 审查出任何问题都算不通过，宁可多让人看一眼
async function reviewChange(inc: Incident, repo: Repo, engine: EngineName, wt: string, diff: string, run: Run, repro: Repro | null, attack: Attack | null): Promise<Verdict> {
  const e = eventsForIncident(inc.id, 1)[0]
  try {
    const before = await git.snapshot(wt)
    const r = await runFix(engine, {
      repo, worktree: wt, runId: run.id, incidentId: inc.id, readOnly: true,
      model: getSetting('review_model').trim() || undefined,
      effort: getSetting('review_effort').trim() || getSetting('fix_effort').trim() || undefined,
      timeoutSec: Number(getSetting('fix_timeout_sec')) || 1800,
      title: `review ${inc.service} ${inc.id.slice(-8)}`,
      prompt: reviewPrompt({ ...problemOf(inc, e), task: taskOf(inc), diff, testCmd: repo.test_cmd, repro, attack, rules: rulesBlock(repo) })
    })
    run.cost += r.cost
    run.tokens += r.tokens
    updateRun(run.id, { cost: run.cost, tokens: run.tokens })
    if (await git.snapshot(wt) !== before) {
      return { pass: false, errored: true, summary: L({ zh: '审查期间代码被改动，结论作废', en: 'The code changed during the review, so the verdict was discarded' }), issues: [] }
    }
    return parseVerdict(r.text)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { pass: false, errored: true, summary: L({ zh: `审查调用失败: ${msg}`, en: `The review call failed: ${msg}` }).slice(0, 600), issues: [] }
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
    wt, diff: ctx.diff, ...problemOf(inc, e), task: taskOf(inc), testCmd: repo.test_cmd,
    repro: ctx.repro, rules: rulesBlock(repo), denyPaths: repo.deny_paths, log: ctx.log,
    exec: command => runCommand(repo, command, { cwd: wt, timeout: ctx.timeoutSec * 1000, log: ctx.log }),
    attacker: async prompt => {
      const r = await runFix(engine, {
        repo, worktree: wt, runId: run.id, incidentId: inc.id, prompt,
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
    fixer: prompt => ctx.fixer(`${prompt}\n${summaryLine(inc.kind === 'task')}`)
  })
}

const noChangeHint = (task = false) => task ? L({
  zh: '如果核实后确认不需要改代码（例如仓库已经实现了这个需求，或者只需改配置、数据），不要硬改，在回复末尾输出 <no-change>依据</no-change>。',
  en: 'If after checking you’re sure no code change is needed (for example the repository already does this, or only configuration or data needs changing), don’t force a change. End your reply with <no-change>your evidence</no-change>.'
}) : L({
  zh: '如果核实后确认当前代码不需要修改（例如已经修复过，或问题出在配置、数据、环境上），不要硬改，在回复末尾输出 <no-change>依据</no-change>。',
  en: 'If after checking you’re sure the current code doesn’t need changing (for example it’s already fixed, or the problem is in configuration, data or the environment), don’t force a change. End your reply with <no-change>your evidence</no-change>.'
})

// 引擎核实后认为不用改代码，交给人确认，不算修复失败
class NoChange extends Error {}
class EmptyDiff extends Error {}

// 独立核实 AI 声明的复现测试：修复后必须通过；业务代码换回修复前、只保留测试文件时必须失败，且失败方式与线上一致
export async function checkRepro(inc: Incident, repo: Repo, wt: string, decl: Declaration | null, changed: string[], timeoutSec: number, log: (l: string) => void): Promise<Repro> {
  if (!decl) return { status: 'not_reproduced', reason: L({ zh: 'AI 没有说明复现情况', en: 'The AI didn’t report whether it reproduced the error' }) }
  if (decl.kind === 'no-repro') return { status: 'skipped', reason: decl.reason }
  if (decl.kind === 'invalid') return { status: 'not_reproduced', reason: decl.reason }
  const base = { command: decl.command, files: decl.files }
  if (!decl.files.some(f => changed.includes(f))) {
    return { ...base, status: 'not_reproduced', reason: L({ zh: `声明的测试文件不在这次的改动里：${decl.files.join(', ')}`, en: `The declared test files aren’t part of this change: ${decl.files.join(', ')}` }) }
  }
  const e = eventsForIncident(inc.id, 1)[0]
  const issue = inc.issue_url && e ? storedIssue(e.payload) : null
  const ticket = ticketContent(inc)
  // 工单和 Issue 都是人写的，从正文里找贴出来的异常
  const pasted = issue ? issue.body : ticket ? `${ticket.title}\n${ticket.content}` : null
  const from = issue ? L({ zh: ' Issue 里贴的', en: 'the issue describes' }) : ticket ? L({ zh: '工单里贴的', en: 'the ticket describes' }) : L({ zh: '线上', en: 'production does' })
  const sig = pasted != null ? issueSignature(pasted) : signatureOf(e?.message ?? inc.title, e?.payload ?? '')
  if (ticket && !sig.type && !sig.core) {
    // 用户提的工单多半不会贴异常，返修多少次也核对不了，不再追问
    return {
      ...base, status: 'not_reproduced', final: true, reason: L({
        zh: '工单里没有贴出异常类型或错误信息，无法核对测试复现的是不是同一个问题',
        en: 'The ticket doesn’t include an exception type or error message, so there’s no way to check the test reproduces the same problem'
      })
    }
  }
  if (!sig.type && !sig.core) {
    return {
      ...base, status: 'not_reproduced', reason: issue ? L({
        zh: 'Issue 里没有贴出异常类型或错误信息，无法确认测试复现的是同一个问题',
        en: 'The issue doesn’t include an exception type or error message, so there’s no way to confirm the test reproduces the same problem'
      }) : L({
        zh: '线上报错里没有可核对的异常类型或错误信息，无法确认测试复现的是同一个问题',
        en: 'The production error has no exception type or message to compare, so there’s no way to confirm the test reproduces the same problem'
      })
    }
  }
  log(L({ zh: `[repro] 修复后运行复现测试：${decl.command}`, en: `[repro] Running the reproduction test after the fix: ${decl.command}` }))
  const run = () => runCommand(repo, decl.command, { cwd: wt, timeout: timeoutSec * 1000, log })
  const fixed = await run()
  if (fixed.code === 127) return { ...base, status: 'not_reproduced', reason: notFound(L({ zh: '复现命令', en: 'The reproduction command' })), output: tail(fixed.stdout + fixed.stderr, 6000) }
  if (fixed.code !== 0) return { ...base, status: 'not_reproduced', reason: L({ zh: `修复后复现测试仍然失败（退出码 ${fixed.code}）`, en: `The reproduction test still fails after the fix (exit code ${fixed.code})` }), output: tail(fixed.stdout + fixed.stderr, 6000) }
  log(L({ zh: '[repro] 业务代码换回修复前的版本，再运行一次…', en: '[repro] Switching the application code back to before the fix and running it again…' }))
  const before = await git.withBaseSources(wt, decl.files, run)
  const output = tail(before.stdout + before.stderr, 20000)
  if (before.code === 0) return { ...base, status: 'not_reproduced', reason: L({ zh: '在修复前的代码上测试也能通过，没有复现出问题', en: 'The test also passes on the code before the fix, so the problem wasn’t reproduced' }), output: tail(output, 6000) }
  const miss = unmatched(sig, output)
  if (miss.length) {
    return {
      ...base, status: 'not_reproduced', output: tail(output, 6000), reason: L({
        zh: `修复前测试失败了，但失败方式和${from}不一致：输出里没有${miss.join('、')}`,
        en: `The test fails before the fix, but not the way ${from}: the output is missing ${miss.join(', ')}`
      })
    }
  }
  return {
    ...base, status: 'reproduced', output: tail(output, 6000), reason: L({
      zh: `修复前失败，${describeSignature(sig)}与${from}一致；修复后通过`,
      en: `Fails before the fix the same way ${from} (${describeSignature(sig)}); passes after the fix`
    })
  }
}

function prBody(o: { inc: Incident; repo: Repo; label: string; sessionId: string; repro: Repro | null; attack: Attack | null; verdict: Verdict | null; tested: boolean }): string {
  const closes = o.inc.issue_url ? closingRef(o.inc.issue_url, o.repo) : ''
  // 合并后 GitHub 按关键字关闭 Issue；代码不在同一个 GitHub 上时只附上链接
  const issueLine = o.inc.issue_url ? `\n${closes || L({ zh: `相关 Issue：${o.inc.issue_url}`, en: `Related issue: ${o.inc.issue_url}` })}` : ''
  return prText(o) + issueLine
}

function prText(o: { inc: Incident; label: string; sessionId: string; repro: Repro | null; attack: Attack | null; verdict: Verdict | null; tested: boolean }): string {
  const { inc, label, repro, attack, verdict } = o
  const ticket = ticketForIncident(inc.id)
  const issues = verdict ? verdict.issues.map(i => `\n- ${i}`).join('') : ''
  if (inc.kind === 'task') {
    return L({
      zh: [
        `healloop 需求 \`${inc.id}\``,
        `\n## 需求：${inc.title}`,
        inc.description,
        `\n- ${label} 会话: ${o.sessionId}`,
        attack ? attackSection(attack) : '',
        verdict ? `\n## AI 审查：${verdict.pass ? '通过' : '未通过'}\n${verdict.summary}${issues}` : '',
        `\n${o.tested ? '验证命令已通过。请人工审查后合并。' : '仓库没有配置测试命令，改动未经测试。请人工审查后合并。'}`
      ],
      en: [
        `healloop requirement \`${inc.id}\``,
        `\n## Requirement: ${inc.title}`,
        inc.description,
        `\n- ${label} session: ${o.sessionId}`,
        attack ? attackSection(attack) : '',
        verdict ? `\n## AI review: ${verdict.pass ? 'passed' : 'failed'}\n${verdict.summary}${issues}` : '',
        `\n${o.tested ? 'The check commands passed. Please review before merging.' : 'The repository has no test command, so this change is untested. Please review before merging.'}`
      ]
    }).filter(Boolean).join('\n')
  }
  return L({
    zh: [
      `自动运维修复 incident \`${inc.id}\``,
      '',
      `- 服务: ${inc.service}`,
      ...(ticket ? [`- 工单: ${ticket.external_id} ${inc.title}`] : [`- 错误: ${inc.title}`, `- 累计事件: ${inc.event_count}`]),
      inc.decision?.hypothesis ? `- 根因假设: ${inc.decision.hypothesis}` : '',
      `- ${label} 会话: ${o.sessionId}`,
      repro ? `\n## 复现：${reproLabel(repro)}\n${repro.reason}${repro.command ? `\n\n复现命令：\`${repro.command}\`` : ''}${repro.files?.length ? `\n测试文件：${repro.files.map(f => `\`${f}\``).join('、')}` : ''}` : '',
      attack ? attackSection(attack) : '',
      verdict ? `\n## AI 审查：${verdict.pass ? '通过' : '未通过'}\n${verdict.summary}${issues}` : '',
      '',
      o.tested ? '验证命令已通过。请人工审查后合并。' : '仓库没有配置测试命令，改动未经测试。请人工审查后合并。'
    ],
    en: [
      `Automated fix for incident \`${inc.id}\``,
      '',
      `- Service: ${inc.service}`,
      ...(ticket ? [`- Ticket: ${ticket.external_id} ${inc.title}`] : [`- Error: ${inc.title}`, `- Events so far: ${inc.event_count}`]),
      inc.decision?.hypothesis ? `- Suspected root cause: ${inc.decision.hypothesis}` : '',
      `- ${label} session: ${o.sessionId}`,
      repro ? `\n## Reproduction: ${reproLabel(repro)}\n${repro.reason}${repro.command ? `\n\nReproduction command: \`${repro.command}\`` : ''}${repro.files?.length ? `\nTest files: ${repro.files.map(f => `\`${f}\``).join(', ')}` : ''}` : '',
      attack ? attackSection(attack) : '',
      verdict ? `\n## AI review: ${verdict.pass ? 'passed' : 'failed'}\n${verdict.summary}${issues}` : '',
      '',
      o.tested ? 'The check commands passed. Please review before merging.' : 'The repository has no test command, so this change is untested. Please review before merging.'
    ]
  }).filter(Boolean).join('\n')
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
  const isTask = inc.kind === 'task'
  // 整个修复流程固定用同一引擎，中途改设置不影响会话续接
  const engine = resume?.engine ?? currentEngine()
  const label = engineLabel(engine)
  const excludes = (r: Repo) => ['.opencode/', '.devops-env.json', ...(engine === 'claude' ? (r.skills ?? []).map(s => `${skillsDir(engine)}/${s.name}/`) : [])]

  try {
    if (!repo) throw new Error(L({ zh: '事件未绑定仓库', en: 'The incident has no repository' }))
    const token = repoToken(repo)
    const timeoutSec = Number(getSetting('fix_timeout_sec')) || 1800
    const canAsk = () => getSetting('allow_questions') === '1' && repo.id !== SELFTEST_REPO_ID && asked < MAX_QUESTIONS

    const callEngine = async (prompt: string, sessionId?: string) => {
      const r = await runFix(engine, {
        repo, keepSession: true, worktree: wt, prompt, sessionId, runId: run.id, incidentId: inc.id,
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
      log(L({ zh: `[fix] 收到选择「${resume.answer}」，${label} 继续修复…`, en: `[fix] Got the choice “${resume.answer}”; ${label} carries on with the fix…` }))
      const reply = L({
        zh: `问题：${resume.question}\n人工的决定：${resume.answer}\n请按这个决定完成修复（禁止执行任何 git 写操作）。${summaryLine(isTask)}` +
          (canAsk() ? '' : '之后不要再提问，自行判断。'),
        en: `Question: ${resume.question}\nThe human’s decision: ${resume.answer}\nFinish the fix according to this decision (don’t run any git write commands). ${summaryLine(isTask)}` +
          (canAsk() ? '' : ' Don’t ask any more questions; decide for yourself.')
      })
      result = await callEngine(reply, run.session_id)
    } else {
      deleteQuestion(inc.id)
      log(L({ zh: `[prepare] 拉取 ${repo.name} 最新代码…`, en: `[prepare] Fetching the latest code of ${repo.name}…` }))
      cache = await git.ensureCache(repo, token)
      const created = await git.createWorktree(repo, cache, inc.id)
      wt = created.path
      branch = created.branch
      noteCodeChecked(inc.id, await git.headSha(wt))
      git.addExclude(cache, excludes(repo))
      updateRun(run.id, { worktree: wt })
      updateIncident(inc.id, { branch, updated_at: ts() })
      // 装依赖要赶在写入技能和 AI 动手之前：这时的代码就是默认分支上的
      await prepareWorktree(repo, wt, log)
      materializeSkills(wt, repo, skillsDir(engine))
      const nSkills = repo.skills?.length ?? 0
      log(L({
        zh: `[prepare] worktree: ${wt} 分支: ${branch}` + (nSkills ? `，物化 ${nSkills} 个 skill` : ''),
        en: `[prepare] worktree: ${wt} branch: ${branch}` + (nSkills ? `, ${nSkills} skill${nSkills === 1 ? '' : 's'} written out` : '')
      }))

      setStatus(inc.id, 'fixing')
      log(isTask
        ? L({ zh: `[fix] 调用 ${label} 实现需求…`, en: `[fix] Calling ${label} to implement the requirement…` })
        : L({ zh: `[fix] 调用 ${label} 修复…`, en: `[fix] Calling ${label} to fix…` }))
      result = await callEngine(promptFor(inc, repo, engine, canAsk()))
    }
    log(L({ zh: `[fix] ${label} 完成（tokens=${run.tokens} cost=$${run.cost.toFixed(4)}）`, en: `[fix] ${label} finished (tokens=${run.tokens} cost=$${run.cost.toFixed(4)})` }))

    const verifyTimeout = Number(getSetting('verify_timeout_sec')) || 900
    const maxAttempts = 3
    let attempt = 0
    let reworked = false
    let nudged = false
    let verdict: Verdict | null = null
    // 需求没有线上报错可以对照，不做复现
    const reproOn = reproActive(repo) && !isTask
    let repro: Repro | null = null
    let reproReworked = false
    const attackOn = attackActive(repo)
    let attack: Attack | null = null
    for (;;) {
      let staged: { diff: string; files: string[] }
      try {
        staged = await git.stageAndDiff(wt)
        if (!staged.diff.trim()) throw new EmptyDiff(L({ zh: `${label} 未产生任何代码改动`, en: `${label} made no code changes` }))
        // 对抗测试只新建测试文件，后面还有审查，不计入行数上限；它和修复分开查，免得一方触发护栏连累另一方
        const tests = (attack as Attack | null)?.files ?? []
        const fixDiff = tests.length ? await git.stagedDiffExcept(wt, tests) : staged.diff
        checkGuardrails(fixDiff, staged.files.filter(f => !tests.includes(f)), repo)
        if (tests.length) {
          try {
            checkGuardrails(staged.diff, tests, repo, false)
          } catch (te) {
            throw new AttackRejected(te instanceof Error ? te.message : String(te))
          }
        }
      } catch (ge) {
        if (ge instanceof EmptyDiff) {
          const why = [...result.text.matchAll(/<no-change>\s*([\s\S]*?)\s*<\/no-change>/g)].pop()?.[1]
          if (why) throw new NoChange(why.slice(0, 800))
          // 只中性地确认一次，反复催促会逼着引擎为改而改
          if (nudged) throw ge
          nudged = true
          log(L({ zh: '[guard] 没有代码改动，向引擎确认', en: '[guard] No code changes; asking the engine to confirm' }))
          setStatus(inc.id, 'fixing')
          result = await callEngine(L({
            zh: `没有检测到任何代码改动。需要修改就动手改（禁止执行任何 git 写操作）。${noChangeHint(isTask)}`,
            en: `No code changes were detected. If a change is needed, make it (don’t run any git write commands). ${noChangeHint(isTask)}`
          }), result.sessionId)
          continue
        }
        const gmsg = ge instanceof Error ? ge.message : String(ge)
        const baselineLost = ge instanceof git.BaselineLost
        // 对抗测试触发护栏时只是不提交这些测试，不让修复引擎为此返工
        const prev = attack as Attack | null
        if (ge instanceof AttackRejected && prev?.files?.length) {
          for (const f of prev.files) removeIn(wt, f)
          attack = blockAttack(prev, gmsg)
          updateRun(run.id, { attack: JSON.stringify(attack) })
          log(L({ zh: `[attack] 对抗测试触发护栏，不提交这些测试：${gmsg}`, en: `[attack] The adversarial tests tripped a guardrail, so they won’t be committed: ${gmsg}` }))
          continue
        }
        attempt++
        if (attempt > maxAttempts) throw ge
        if (baselineLost) {
          log(L({ zh: `[recover] git 基线被破坏，重建 worktree 重新修复（第 ${attempt} 轮）`, en: `[recover] The git baseline is broken; recreating the worktree and fixing again (round ${attempt})` }))
          const rc = await git.createWorktree(repo, cache, inc.id)
          wt = rc.path
          noteCodeChecked(inc.id, await git.headSha(wt))
          git.addExclude(cache, excludes(repo))
          updateRun(run.id, { worktree: wt })
          await prepareWorktree(repo, wt, log)
          materializeSkills(wt, repo, skillsDir(engine))
          setStatus(inc.id, 'fixing')
          result = await callEngine(promptFor(inc, repo, engine, canAsk()))
          continue
        }
        log(L({ zh: `[guard] 护栏拒绝，第 ${attempt} 轮喂回 AI 返修：${gmsg}`, en: `[guard] Rejected by a guardrail; sending it back to the AI (round ${attempt}): ${gmsg}` }))
        setStatus(inc.id, 'fixing')
        result = await callEngine(L({
          zh: `你的改动被护栏拒绝，请修正代码（禁止执行任何 git 写操作，git 由外部系统管理）。${summaryLine(isTask)}\n${gmsg}`,
          en: `Your change was rejected by a guardrail. Fix the code (don’t run any git write commands; git is managed by an external system). ${summaryLine(isTask)}\n${gmsg}`
        }), result.sessionId)
        continue
      }
      updateRun(run.id, { diff: staged.diff })
      const nFiles = staged.files.length
      const nLines = staged.diff.split('\n').length
      log(L({ zh: `[guard] 改动 ${nFiles} 个文件，${nLines} 行，护栏通过`, en: `[guard] ${nFiles} file${nFiles === 1 ? '' : 's'}, ${nLines} lines changed; guardrails passed` }))

      setStatus(inc.id, 'verifying')
      log(L({ zh: '[verify] 运行验证命令…', en: '[verify] Running the check commands…' }))
      const v = await runVerify(repo, wt, verifyTimeout, log)
      updateRun(run.id, { test_output: v.output })
      if (v.ok) {
        log(L({ zh: '[verify] 验证通过', en: '[verify] Checks passed' }))
        if (reproOn) {
          try {
            repro = await checkRepro(inc, repo, wt, declared, staged.files, verifyTimeout, log)
          } catch (re) {
            // 工作区没还原就不能再往下提交；其他错误（如 git 版本太旧）只是核实没做成
            if (re instanceof git.WorktreeNotRestored || re instanceof SandboxError) throw re
            const msg = re instanceof Error ? re.message : String(re)
            repro = { status: 'not_reproduced', reason: L({ zh: `复现核实出错：${msg}`, en: `Reproduction check failed: ${msg}` }).slice(0, 600) }
          }
          updateRun(run.id, { repro: JSON.stringify(repro) })
          log(`[repro] ${reproLabel(repro)}${L({ zh: '：', en: ': ' })}${repro.reason}`)
          // 核实不成立就让 AI 修正一次；它判断复现不了（skipped）就不再追问
          if (repro.status === 'not_reproduced' && !repro.final && !reproReworked) {
            reproReworked = true
            setStatus(inc.id, 'fixing')
            result = await callEngine(declared
              ? `${reworkPrompt(repro.reason, repro.output ?? '')}\n${summaryLine(isTask)}`
              : `${MISSING_DECLARATION()}${L({ zh: '', en: ' ' })}${summaryLine(isTask)}`, result.sessionId)
            continue
          }
        }
        // 对抗测试只做一轮；之后测试文件或补修的改动要重新过护栏和验证
        if (attackOn && !attack) {
          setStatus(inc.id, 'reviewing')
          log(L({ zh: '[attack] 另开会话写对抗测试，专门找修复没覆盖到的情况…', en: '[attack] Writing adversarial tests in a separate session to find cases the fix missed…' }))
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
            if (ae instanceof NeedDecision || ae instanceof SandboxError) throw ae
            const msg = ae instanceof Error ? ae.message : String(ae)
            attack = { status: 'errored', reason: L({ zh: `对抗测试出错：${msg}`, en: `Adversarial tests failed to run: ${msg}` }).slice(0, 600) }
          }
          updateRun(run.id, { attack: JSON.stringify(attack) })
          log(`[attack] ${attackLabel(attack)}${L({ zh: '：', en: ': ' })}${attack.reason}`)
          if (attack.status !== 'skipped') continue
        }
        if (getSetting('review_enabled') !== '1') break
        setStatus(inc.id, 'reviewing')
        log(L({ zh: '[review] 另开会话审查改动…', en: '[review] Reviewing the change in a separate session…' }))
        verdict = await reviewChange(inc, repo, engine, wt, staged.diff, run, repro, attack)
        updateRun(run.id, { review: JSON.stringify(verdict) })
        const verdictLabel = verdict.pass ? L({ zh: '通过', en: 'Passed' }) : L({ zh: '未通过', en: 'Failed' })
        log(`[review] ${verdictLabel}${L({ zh: '：', en: ': ' })}${verdict.summary}${verdict.issues.map(i => `\n  - ${i}`).join('')}`)
        // 有具体意见就让修复引擎返工一次；审查本身出错则没什么可返工的
        if (verdict.pass || verdict.errored || reworked) break
        reworked = true
        setStatus(inc.id, 'fixing')
        const findings = `${verdict.summary}\n${verdict.issues.map(i => `- ${i}`).join('\n')}`
        result = await callEngine(L({
          zh: `代码审查未通过，请据此修正（禁止执行任何 git 写操作）。如果认为某条意见不成立，保留原实现并说明理由。${summaryLine(isTask)}\n${findings}`,
          en: `The code review didn’t pass. Fix the code based on it (don’t run any git write commands). If you think a point is wrong, keep the original implementation and explain why. ${summaryLine(isTask)}\n${findings}`
        }), result.sessionId)
        continue
      }
      // 缺命令是服务器环境问题，让引擎返修没有意义
      if (v.missing) {
        throw new Error((sandboxOn() ? L({
          zh: '验证命令在沙箱里跑不起来（镜像里没有这个命令），请在仓库配置里换一个带有所需工具的镜像。',
          en: 'The check commands can’t run in the sandbox (the image doesn’t have the command). Choose an image with the tools they need in the repository settings. '
        }) : L({
          zh: '验证命令在服务器上跑不起来（找不到命令），请在服务器安装所需工具或修改验证命令。',
          en: 'The check commands can’t run on the server (command not found). Install the tools they need on the server, or change the check commands. '
        })) + L({
          zh: '本次改动没有提交，可在下方「代码改动」查看。',
          en: 'This change wasn’t committed; you can see it under “Code changes” below.'
        }) + `\n${tail(v.output, 600)}`)
      }
      attempt++
      if (attempt > maxAttempts) throw new Error(L({ zh: `验证失败（已重试 ${maxAttempts} 轮）:`, en: `Checks failed (after ${maxAttempts} retries):` }) + `\n${tail(v.output, 1500)}`)
      log(L({ zh: `[verify] 未通过，第 ${attempt} 轮喂回 AI 返修…`, en: `[verify] Checks failed; sending it back to the AI (round ${attempt})…` }))
      setStatus(inc.id, 'fixing')
      result = await callEngine(L({
        zh: `验证未通过，请继续修复直到通过（禁止执行任何 git 写操作）。${summaryLine(isTask)}验证输出:`,
        en: `The checks failed. Keep fixing until they pass (don’t run any git write commands). ${summaryLine(isTask)} Check output:`
      }) + `\n${tail(v.output, 4000)}`, result.sessionId)
    }

    setStatus(inc.id, 'committing')
    const closes = inc.issue_url ? closingRef(inc.issue_url, repo) : ''
    const message = (isTask
      ? `feat(${inc.service}): ${inc.title.slice(0, 80)}\n\nhealloop-task: ${inc.id}`
      : `fix(${inc.service}): ${inc.title.slice(0, 80)}\n\nautofix-incident: ${inc.id}\nevents: ${inc.event_count}`) + (closes ? `\n${closes}` : '')
    await git.commit(wt, message)
    log(L({ zh: '[commit] 已提交', en: '[commit] Committed' }))
    audit(inc.id, 'change_summary', { note: summaryOf(result.text), commit: await git.headSha(wt) })

    const merger = async (prompt: string) => {
      const r = await runFix(engine, {
        repo, worktree: wt, prompt, runId: run.id, incidentId: inc.id, timeoutSec,
        title: `merge ${inc.service} ${inc.id.slice(-8)}`, effort: getSetting('fix_effort').trim() || undefined
      })
      run.cost += r.cost
      run.tokens += r.tokens
      updateRun(run.id, { cost: run.cost, tokens: run.tokens })
      return r
    }
    await deliver({ inc, repo, wt, branch, token, label, sessionId: result.sessionId, verdict, repro, reproOn, attack, verifyTimeout, log, merger })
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
      log(L({ zh: `[fix] ${label} 判断无需修改代码：${e.message}`, en: `[fix] ${label} decided the code doesn’t need changing: ${e.message}` }))
      updateRun(run.id, { status: 'no_change' })
      // 工单：和分诊「要修」的判断矛盾，AI 先选好按钮、写好说明，等人确认
      const hold = ticketForIncident(inc.id) ? await chooseButton(inc, { kind: 'no_change', why: e.message }) : null
      setStatus(inc.id, 'escalated', isTask ? L({
        zh: `AI 判断这个需求不用改代码，请确认后关闭。依据：${e.message}`,
        en: `The AI decided this requirement needs no code change. Check, then close it. Evidence: ${e.message}`
      }) : L({
        zh: `AI 判断无需修改代码，请确认后关闭事件。依据：${e.message}`,
        en: `The AI decided the code doesn’t need changing. Check, then close the incident. Evidence: ${e.message}`
      }), hold)
      succeeded = true // 现场没有改动，可以清掉
      return
    }
    const cause = (e as any)?.cause?.message ?? (e as any)?.cause?.code
    const msg = (e instanceof Error ? e.message : String(e)) + (cause ? ` (${cause})` : '')
    log(`[failed] ${msg}`)
    updateRun(run.id, { status: 'failed', error: msg })
    setStatus(inc.id, 'failed', msg)
    // 沙箱起不来是环境问题，不算仓库连续修复失败
    if (repo && !(e instanceof SandboxError)) bumpRepoFailure(repo.id, true)
  } finally {
    updateRun(run.id, { finished_at: ts(), log: [priorLog, ...runLogBuffer(run.id)].filter(Boolean).join('\n') })
    if (!paused) await dropBox(wt, run.session_id)
    if (succeeded && cache && wt) await git.removeWorktree(cache, wt)
    clearRunLog(run.id)
    // 日志和现场落库之后再切状态，人一收到通知就能回答
    if (paused) setStatus(inc.id, 'waiting', getQuestion(inc.id)?.question)
  }
}

interface Delivery {
  inc: Incident; repo: Repo; wt: string; branch: string; token: string; label: string; sessionId: string
  verdict: Verdict | null; repro: Repro | null; reproOn: boolean; attack: Attack | null
  verifyTimeout: number; log: (l: string) => void
  // 直推时变基冲突，新开一个会话让 AI 合并
  merger: (prompt: string) => Promise<{ text: string }>
}

// 提交之后的推送：按策略直推主分支，或推分支开 PR
async function deliver(d: Delivery): Promise<void> {
  const { inc, repo, wt, branch, token, log } = d
  const isTask = inc.kind === 'task'
  const forge = forgeOf(repo)
  const approved = !d.verdict || d.verdict.pass
  const reproduced = !d.reproOn || d.repro?.status === 'reproduced'
  const undisputed = d.attack?.status !== 'disputed'
  const downgrade = (why: string) => {
    audit(inc.id, 'direct_downgraded', {
      note: L({ zh: `${why}，没有推到主分支，改为提交分支待人工合并`, en: `${why}, so nothing was pushed to the default branch. A branch was pushed for a human to merge instead.` })
    })
    log(L({ zh: `[push] ${why}，不直推主分支`, en: `[push] ${why}; not pushing to the default branch` }))
  }
  // 直推主分支要同时满足：审查通过、配了测试命令（否则没有任何自动化验证兜底）、开启复现时确实复现了、对抗测试没有争议
  // 需求是新功能，总是开 PR 等人合并
  const direct = !isTask && repo.policy === 'direct' && approved && !!repo.test_cmd.trim() && reproduced && undisputed
  if (isTask && repo.policy === 'direct') {
    log(L({ zh: '[push] 需求总是提交分支等人合并，不直推主分支', en: '[push] Requirements always go to a branch for a human to merge, never straight to the default branch' }))
  } else if (repo.policy === 'direct' && !direct) {
    downgrade(!approved ? L({ zh: 'AI 审查未通过', en: 'The AI review failed' })
      : !repo.test_cmd.trim() ? L({ zh: '仓库没有配置测试命令', en: 'The repository has no test command' })
        : !reproduced ? L({ zh: '没有复现出线上错误', en: 'The production error wasn’t reproduced' })
          : L({ zh: '对抗测试有争议', en: 'The adversarial tests are disputed' }))
  }
  if (direct) {
    const pushed = await pushDirect(d)
    if (pushed === true) {
      log(L({ zh: `[push] 已直接推送到 ${repo.default_branch}`, en: `[push] Pushed directly to ${repo.default_branch}` }))
      updateIncident(inc.id, { pr_url: '', updated_at: ts() })
      setStatus(inc.id, 'pushed', DIRECT_PUSH_NOTE)
      onTicketMerged(inc.id)
      return
    }
    downgrade(pushed)
  }
  await git.push(wt, repo, token, branch)
  log(L({ zh: `[push] 已推送分支 ${branch}`, en: `[push] Pushed branch ${branch}` }))
  if (forge?.kind && token) {
    const url = await openPullRequest(forge, token, {
      title: `[${isTask ? 'task' : 'autofix'}]${approved ? '' : L({ zh: '[审查未通过]', en: '[review failed]' })} ${isTask ? '' : `${inc.service}: `}${inc.title.slice(0, isTask ? 80 : 60)}`,
      head: branch,
      base: repo.default_branch,
      body: prBody({ inc, repo, label: d.label, sessionId: d.sessionId, repro: d.repro, attack: d.attack, verdict: d.verdict, tested: !!repo.test_cmd.trim() })
    })
    updateIncident(inc.id, { pr_url: url, updated_at: ts() })
    setStatus(inc.id, 'pr_opened', url)
    log(`[pr] ${url}`)
  } else {
    setStatus(inc.id, 'pushed', forge?.kind
      ? L({
        zh: `未配置 ${FORGE_LABEL[forge.kind]} 访问令牌，仅推送分支，没有开${prNoun(forge.kind)}`,
        en: `No ${FORGE_LABEL[forge.kind]} access token is configured, so only the branch was pushed and no ${prNoun(forge.kind)} was opened`
      })
      : L({
        zh: '没有识别出代码平台（可在仓库设置里指定 GitHub / GitLab / Gitea），仅推送分支',
        en: 'Couldn’t tell which code host this is (you can set GitHub, GitLab or Gitea in the repository settings), so only the branch was pushed'
      }))
  }
}

// 直推主分支。修复期间主分支有了新提交会被拒：拉最新代码，把这次的提交变基上去，重新跑验证命令再推。
// 冲突、验证不过、又被拒时返回原因，提交还原成验证过的那个，改为推分支开 PR
async function pushDirect(d: Delivery): Promise<true | string> {
  const { inc, repo, wt, token, log } = d
  try {
    await git.push(wt, repo, token, repo.default_branch)
    return true
  } catch (e) {
    if (!git.isOutdatedPush(e)) throw e
  }
  const original = await git.headSha(wt)
  const back = () => git.resetHard(wt, original)
  log(L({
    zh: `[push] ${repo.default_branch} 在修复期间有了新提交，推送被拒。拉取最新代码，把这次的提交变基上去…`,
    en: `[push] ${repo.default_branch} got new commits during the fix, so the push was rejected. Fetching the latest code and rebasing this commit onto it…`
  }))
  await git.ensureCache(repo, token)
  let conflicted: string[]
  try {
    conflicted = await git.startRebase(wt, repo.default_branch)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return L({ zh: `变基到 ${repo.default_branch} 的最新代码失败：${msg}`, en: `Rebasing onto the latest ${repo.default_branch} failed: ${msg}` }).slice(0, 600)
  }
  let merged: string | null = null
  if (conflicted.length) {
    const m = await mergeConflicts(d, original, conflicted)
    if ('reason' in m) return m.reason
    merged = m.note
  }
  log(merged != null
    ? L({ zh: '[push] AI 合并完成，重新运行验证命令…', en: '[push] The AI merged the conflicts; running the check commands again…' })
    : L({ zh: '[push] 变基完成，重新运行验证命令…', en: '[push] Rebased; running the check commands again…' }))
  const v = await runVerify(repo, wt, d.verifyTimeout, log)
  if (!v.ok) {
    log(`${L({ zh: '[push] 合入新提交后验证没通过：', en: '[push] The checks failed after rebasing onto the new commits:' })}\n${tail(v.output, 1500)}`)
    await back()
    return merged != null
      ? L({ zh: `${repo.default_branch} 的新提交和这次的改动冲突，AI 合并后验证没通过`, en: `New commits on ${repo.default_branch} conflicted with this change, and the checks failed after the AI merged them` })
      : L({ zh: `合入 ${repo.default_branch} 的新提交后验证没通过`, en: `The checks failed after rebasing onto the new commits on ${repo.default_branch}` })
  }
  try {
    await git.push(wt, repo, token, repo.default_branch)
  } catch (e) {
    if (!git.isOutdatedPush(e)) throw e
    await back()
    return L({ zh: `${repo.default_branch} 又有了新提交`, en: `${repo.default_branch} got new commits again` })
  }
  // 提交号变了，通知里「查看提交」要用新的
  audit(inc.id, 'rebased', {
    note: merged != null
      ? L({ zh: `和 ${repo.default_branch} 的新提交有冲突，AI 合并后重新验证通过。${merged}`, en: `Conflicted with new commits on ${repo.default_branch}; the AI merged them and the checks passed again. ${merged}` })
      : L({ zh: `变基到 ${repo.default_branch} 的最新代码，重新验证通过`, en: `Rebased onto the latest ${repo.default_branch}; the checks passed again` }),
    commit: await git.headSha(wt)
  })
  return true
}

const hasMarkers = (wt: string, file: string) => isPlainFile(wt, file) && /^(<{7}|>{7})( |$)/m.test(readIn(wt, file).toString('utf8'))

// 变基冲突交给 AI 合并：新开会话（不带修复时的长上下文），只解决冲突。
// 之后不重做复现、对抗测试和审查，只由调用方再跑一遍验证命令。合不了就放弃变基、回到验证过的原提交
async function mergeConflicts(d: Delivery, original: string, conflicted: string[]): Promise<{ note: string } | { reason: string }> {
  const { inc, repo, wt, log } = d
  const base = repo.default_branch
  const fail = async (reason: string) => {
    await git.abortRebase(wt)
    await git.resetHard(wt, original)
    log(`[merge] ${reason}`)
    return { reason: reason.slice(0, 600) }
  }
  log(L({
    zh: `[merge] 和 ${base} 的新提交有冲突（${conflicted.join(', ')}），交给 AI 合并…`,
    en: `[merge] Conflicts with new commits on ${base} (${conflicted.join(', ')}); handing them to the AI to merge…`
  }))
  const summary = auditForIncident(inc.id).filter(a => a.kind === 'change_summary').pop()
  const note = summary ? String((JSON.parse(summary.detail) as { note?: string }).note ?? '') : ''
  let text: string
  try {
    const { diff } = await git.commitDiff(wt, original)
    const upstream = await git.logRange(wt, `${original}~1`, base)
    text = (await d.merger(mergePrompt({ base, title: inc.title, note, diff, upstream, conflicted }))).text
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return fail(L({ zh: `AI 合并冲突出错：${msg}`, en: `The AI failed to merge the conflicts: ${msg}` }))
  }
  const refused = [...text.matchAll(/<no-merge>\s*([\s\S]*?)\s*<\/no-merge>/g)].pop()?.[1]
  if (refused != null) {
    return fail(L({ zh: `${base} 的新提交和这次的改动冲突，AI 认为需要人来判断：${refused}`, en: `New commits on ${base} conflict with this change, and the AI thinks a human should decide: ${refused}` }))
  }
  const left = conflicted.filter(f => hasMarkers(wt, f))
  if (left.length) {
    return fail(L({ zh: `${base} 的新提交和这次的改动冲突，AI 合并后仍有冲突标记：${left.join(', ')}`, en: `New commits on ${base} conflict with this change, and conflict markers remain after the AI merged: ${left.join(', ')}` }))
  }
  try {
    await git.continueRebase(wt)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return fail(L({ zh: `AI 合并后没能完成变基：${msg}`, en: `Couldn’t finish the rebase after the AI merged: ${msg}` }))
  }
  // 合并的结果同样不能碰禁改路径、不能带密钥
  try {
    const m = await git.commitDiff(wt, 'HEAD')
    checkGuardrails(m.diff, m.files, repo, false)
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e))
  }
  const said = stripAttackTags(stripTags(text)).replace(/\*\*/g, '').trim()
  const brief = said.length > 300 ? `${said.slice(0, 300)}…` : said
  log(L({ zh: `[merge] AI 合并完成：${brief}`, en: `[merge] The AI merged the conflicts: ${brief}` }))
  return { note: brief }
}

function mergePrompt(o: { base: string; title: string; note: string; diff: string; upstream: string; conflicted: string[] }): string {
  const files = o.conflicted.map(f => `- ${f}`).join('\n')
  return L({
    zh: [
      `你是合并冲突处理 Agent。healloop 为下面的问题做了修复并提交，推送到 ${o.base} 时发现 ${o.base} 在修复期间有了新提交。把这次的提交变基到最新的 ${o.base} 上时，下面的文件出现了冲突，请解决。`,
      '',
      `## 这次的修复：${o.title}`,
      o.note,
      '',
      `修复的改动（基于旧的 ${o.base}）：`,
      '```diff',
      tail(o.diff, 8000),
      '```',
      '',
      `## ${o.base} 上的新提交`,
      o.upstream || '（列不出来）',
      '',
      '## 有冲突的文件',
      files,
      `冲突标记里，<<<<<<< HEAD 到 ======= 是 ${o.base} 的新代码，======= 到 >>>>>>> 是这次的修复。`,
      '',
      '## 要求',
      `1. 解决这些文件里的全部冲突标记：以 ${o.base} 的新代码为基础，把修复的意图重新做上去，不要丢掉 ${o.base} 新提交的改动`,
      '2. 只解决冲突，不做别的改动',
      '3. 禁止执行任何 git 写操作（add、commit、rebase、checkout、reset 等），变基由外部系统完成',
      '4. 完成后用一两句话说明怎么合的。两边的改动确实无法兼容、需要人来判断时，不要硬合，在回复末尾输出 <no-merge>原因</no-merge>'
    ],
    en: [
      `You are a merge-conflict agent. healloop fixed the problem below and committed the fix, but when pushing to ${o.base} it found new commits on ${o.base} made during the fix. Rebasing the fix onto the latest ${o.base} left conflicts in the files below. Resolve them.`,
      '',
      `## The fix: ${o.title}`,
      o.note,
      '',
      `The fix (based on the old ${o.base}):`,
      '```diff',
      tail(o.diff, 8000),
      '```',
      '',
      `## New commits on ${o.base}`,
      o.upstream || '(couldn’t list them)',
      '',
      '## Files with conflicts',
      files,
      `In the conflict markers, <<<<<<< HEAD to ======= is the new code on ${o.base}, and ======= to >>>>>>> is the fix.`,
      '',
      '## Rules',
      `1. Resolve every conflict marker in these files: start from the new code on ${o.base} and reapply what the fix intends, without losing the changes from the new commits on ${o.base}`,
      '2. Only resolve the conflicts; make no other changes',
      '3. Don’t run any git write commands (add, commit, rebase, checkout, reset and so on); an external system finishes the rebase',
      '4. When you’re done, say in a sentence or two how you merged. If the two sides really can’t be reconciled and a human needs to decide, don’t force it: end your reply with <no-merge>reason</no-merge>'
    ]
  }).join('\n')
}

// 提交已经做好、只是推送或开 PR 失败的：现场还在就只重做推送，不用重新修复
export function canRepush(inc: Incident): boolean {
  if (inc.status !== 'failed' || !inc.repo_id) return false
  const run = runsForIncident(inc.id)[0]
  if (!run || run.status !== 'failed' || !run.worktree || !existsSync(run.worktree)) return false
  return auditForIncident(inc.id).some(a => a.kind === 'change_summary' && a.created_at >= run.started_at)
}

export function repushIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || !canRepush(inc)) return false
  audit(id, 'manual_repush')
  setStatus(id, 'committing')
  void repush(inc)
  return true
}

async function repush(inc: Incident): Promise<void> {
  const run = runsForIncident(inc.id)[0]
  const repo = getRepo(inc.repo_id!)!
  const log = (line: string) => runLog(run.id, inc.id, line)
  updateRun(run.id, { status: 'running', error: '', finished_at: null })
  let succeeded = false
  try {
    const wt = run.worktree
    // 现场必须还是这次修复的提交，防止推出去别的东西
    const msg = await git.headMessage(wt)
    if (!msg.includes(`autofix-incident: ${inc.id}`) && !msg.includes(`healloop-task: ${inc.id}`)) {
      throw new Error(L({ zh: '工作区里最新的提交不是这次修复的，没有推送。请重新修复', en: 'The latest commit in the worktree isn’t this fix’s, so nothing was pushed. Fix it again.' }))
    }
    if (await git.isDirty(wt)) {
      throw new Error(L({ zh: '工作区有没提交的改动，没有推送。请重新修复', en: 'The worktree has uncommitted changes, so nothing was pushed. Fix it again.' }))
    }
    log(L({ zh: '[push] 重新推送已有的提交…', en: '[push] Pushing the existing commit again…' }))
    const json = <T>(s: string): T | null => { try { return s ? JSON.parse(s) as T : null } catch { return null } }
    let cost = run.cost
    let tokens = run.tokens
    const merger = async (prompt: string) => {
      const r = await runFix(currentEngine(), {
        repo, worktree: wt, prompt, runId: run.id, incidentId: inc.id, timeoutSec: Number(getSetting('fix_timeout_sec')) || 1800,
        title: `merge ${inc.service} ${inc.id.slice(-8)}`, effort: getSetting('fix_effort').trim() || undefined
      })
      cost += r.cost
      tokens += r.tokens
      updateRun(run.id, { cost, tokens })
      return r
    }
    await deliver({
      inc, repo, wt, branch: inc.branch, token: repoToken(repo), label: engineLabel(currentEngine()), sessionId: run.session_id,
      verdict: json<Verdict>(run.review), repro: json<Repro>(run.repro), reproOn: !!run.repro, attack: json<Attack>(run.attack),
      verifyTimeout: Number(getSetting('verify_timeout_sec')) || 900, log, merger
    })
    bumpRepoFailure(repo.id, false)
    updateRun(run.id, { status: 'success' })
    succeeded = true
  } catch (e) {
    const cause = (e as any)?.cause?.message ?? (e as any)?.cause?.code
    const msg = (e instanceof Error ? e.message : String(e)) + (cause ? ` (${cause})` : '')
    log(`[failed] ${msg}`)
    updateRun(run.id, { status: 'failed', error: msg })
    setStatus(inc.id, 'failed', msg)
  } finally {
    updateRun(run.id, { finished_at: ts(), log: [run.log, ...runLogBuffer(run.id)].filter(Boolean).join('\n') })
    await dropBox(run.worktree)
    if (succeeded) await git.removeWorktree(git.cachePath(repo.id), run.worktree)
    clearRunLog(run.id)
  }
}

export const TASK_TITLE_MAX = 120
export const TASK_DESCRIPTION_MAX = 20000

// 人或 AI 助手提的需求：不经分诊直接排队。和手动修复一样是人明确要做的，不受每日次数、冷却和预算限制
export function createTask(repoId: string, title: string, description: string): Incident | string {
  const repo = getRepo(repoId)
  if (!repo || repo.id === SELFTEST_REPO_ID) return L({ zh: '仓库不存在', en: 'The repository doesn’t exist' })
  const t = title.trim()
  const d = description.trim()
  if (!t) return L({ zh: '请写需求标题', en: 'Give the requirement a title' })
  if (t.length > TASK_TITLE_MAX) return L({ zh: `标题最多 ${TASK_TITLE_MAX} 个字，细节写在描述里`, en: `The title can be at most ${TASK_TITLE_MAX} characters. Put the details in the description.` })
  if (d.length > TASK_DESCRIPTION_MAX) return L({ zh: `描述最多 ${TASK_DESCRIPTION_MAX} 个字`, en: `The description can be at most ${TASK_DESCRIPTION_MAX} characters` })
  const id = uid('inc')
  const at = ts()
  const inc: Incident = {
    id, fingerprint: `task:${id}`, service: repo.services[0] || repo.name, repo_id: repo.id,
    title: t, kind: 'task', description: d, status: 'queued', severity: '', decision: null,
    event_count: 0, pr_url: '', branch: '', issue_url: '', created_at: at, updated_at: at
  }
  insertIncident(inc)
  audit(id, 'task_created')
  emitIncident(inc)
  return inc
}

export function manualFix(id: string): boolean {
  const inc = getIncident(id)
  // 等审批的先批准或跳过，不直接修
  if (!inc || ['pending', 'received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing', 'waiting'].includes(inc.status)) return false
  if (!inc.repo_id) {
    const repo = matchRepo(inc.service, listRepos())
    if (!repo) return false
    updateIncident(id, { repo_id: repo.id, updated_at: ts() })
  }
  // 工单：要重新修复，之前选的按钮和没送达的回调都不算数了
  releaseTicket(id, true)
  updateIncident(id, { status: 'queued', updated_at: ts() })
  audit(id, 'manual_fix')
  const fresh = getIncident(id)
  if (fresh) emitIncident(fresh)
  return true
}

// 等着审批的事件。GitHub Issue 批准后才分诊；工单已经分诊过、判断要改代码，批准后直接开始修
export function approveIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || inc.status !== 'pending') return false
  setStatus(id, ticketForIncident(id) ? 'queued' : 'received', L({ zh: '人工批准', en: 'Approved by a human' }))
  return true
}

// 人在事件页点工单按钮，或者确认 AI 选好的：回调通知业务系统，事件到这里处理完。返回错误信息，null 表示成功。
// 「合并后才能点」只管 AI：人可能是在 healloop 之外修好的
export function pressButton(id: string, buttonId: string, text: string): string | null {
  const inc = getIncident(id)
  const ticket = ticketForIncident(id)
  if (!inc || !ticket) return '这个事件不是工单'
  if ([...ACTIVE_STATUSES, 'triaging'].includes(inc.status)) return '正在处理中，等处理完再点'
  const button = ticketButtons(ticket).find(b => b.id === buttonId)
  if (!button) return '没有这个按钮'
  if (scanSecrets(text).length) return '说明里疑似带有密钥，请去掉后再发'
  abandonQuestion(inc)
  pressTicket(id, button.id, text.trim(), 'human')
  // 代码已经合并的保持原状态；其余按点的按钮了结
  const settled = inc.status === 'resolved' || (inc.status === 'pushed' && pushedDirectly(id))
  const target: IncidentStatus = button.merged ? 'resolved' : 'skipped'
  if (settled || inc.status === target) emitIncident(getIncident(id)!)
  else setStatus(id, target, L({ zh: `人工点了「${button.name}」`, en: `A human pressed “${button.name}”` }))
  return null
}

export function skipIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || [...ACTIVE_STATUSES, 'triaging'].includes(inc.status)) return false
  abandonQuestion(inc)
  releaseTicket(id)
  setStatus(id, 'skipped', L({ zh: '人工跳过', en: 'Skipped by a human' }))
  return true
}

export function resolveIncident(id: string): boolean {
  const inc = getIncident(id)
  if (!inc || [...ACTIVE_STATUSES, 'triaging'].includes(inc.status)) return false
  abandonQuestion(inc)
  releaseTicket(id)
  setStatus(id, 'resolved', L({ zh: '人工关闭', en: 'Closed by a human' }))
  return true
}
export function answerQuestion(id: string, answer: string): boolean {
  const inc = getIncident(id)
  const q = getQuestion(id)
  if (!inc || inc.status !== 'waiting' || !q || !answer.trim()) return false
  saveQuestion({ ...q, answer: answer.trim().slice(0, 1000) })
  setStatus(id, 'queued', L({ zh: '人工选择：', en: 'Human choice: ' }) + answer.trim().slice(0, 200))
  return true
}

// 不再回答了：丢弃问题和保留着的现场
export function abandonQuestion(inc: Incident): void {
  const q = getQuestion(inc.id)
  if (!q) return
  const run = runsForIncident(inc.id).find(r => r.id === q.run_id)
  if (run?.status === 'waiting') updateRun(run.id, { status: 'failed', error: L({ zh: '提问未回答，事件已被关闭', en: 'The question went unanswered and the incident was closed' }) })
  if (run?.worktree && inc.repo_id) void git.removeWorktree(git.cachePath(inc.repo_id), run.worktree)
  if (run) void dropBox(run.worktree, run.session_id)
  deleteQuestion(inc.id)
}
