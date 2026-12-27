import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { serveStatic } from '@hono/node-server/serve-static'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import {
  allSettings, audit, auditForIncident, bumpRepoFailure, countAttention, countEventsToday, costToday, deleteRepo, deleteSource,
  eventsForIncident, findDuplicateIncident, findIncidentByPrUrl, getIncident, getRepo,
  getQuestion, getSetting, getSource, getSourceByToken, recentSourceEvents, repoStats, sourceStats, insertEvent, insertIncident, insertRepo, insertSource,
  listIncidents, listRepos, listSources, queryIncidents, runsForIncident, setSetting, SETTING_DEFAULTS,
  statusCounts, updateIncident, updateRepo, updateSource, setRepoEnv, deleteIncident,
  listChatSessions, getChatSession, createChatSession, deleteChatSession, sandboxOn, SECRET_KEYS
} from './db.js'
import { authMiddleware, changePassword, INSTANCE_ID, INTERNAL_ENV, login, loginLockedMinutes, logout, recordLoginFailure, setup, signOutOthers } from './auth.js'
import { inContainer, VERSION } from './config.js'
import { inProgress, startUpgrade, upgradeInfo, upgrading } from './upgrade.js'
import { bus, emitIncident, runLogBuffer } from './bus.js'
import { fingerprint, now, uid } from './util.js'
import { checkTicketMapping, ISSUE_DEFAULTS, lastRequest, noteRequest, parseSource, rejectNote, SOURCE_KINDS, verifySource, type LogItem } from './sources.js'
import { gitVersion } from './git.js'
import { engineInstalls, engineStatus, restartEngine, startInstall, testEngine } from './engine.js'
import { cancelClaudeLogin, checkClaudeAuth, claudeAuthInfo, startClaudeLogin, submitClaudeLoginCode } from './claude.js'
import { isChatRunning, startChat, stopChat } from './chat.js'
import { callTool, decideAction, initAssistant, toolList } from './assistant.js'
import { COOLDOWN_MS, decisionConfigured, decisionProvider, triageLogId } from './triage.js'
import { FORGE_KINDS, mergedFromWebhook } from './forge.js'
import { abandonQuestion, answerQuestion, approveIncident, canRepush, createTask, manualFix, pressButton, repushIncident, resolveIncident, skipIncident } from './orchestrator.js'
import { ingestIssue } from './issues.js'
import { landingOf } from './landing.js'
import { ingestTicket, onTicketMerged, resendClick, ticketView } from './tickets.js'
import { ACTION_PAGE, runAction } from './actions.js'
import { executeTool, repoFromCwd, toolSchemas } from './tools.js'
import { runSkill } from './skills.js'
import { cleanSandbox, getEnvTest, sandboxStatus, startEnvTest } from './sandboxcheck.js'
import { dropRepoCache } from './sandbox.js'
import { rememberOrigin, testNotify } from './notify.js'
import { MIN_PASSWORD, verifyPassword } from './password.js'
import { addRules, deleteRule, learnFromMerge, MAX_RULE_LEN, updateRule } from './learn.js'
import { buildPostmortem } from './postmortem.js'
import { buildOverview } from './overview.js'
import { getSelftest, startSelftest } from './selftest.js'
import { noteNotice, setTelemetry, telemetryInfo } from './telemetry.js'
import { ACTIVE_STATUSES, SELFTEST_REPO_ID } from './types.js'
import type { AppConfig, EventRow, Incident, Repo, Source, SourceKind } from './types.js'

const maskRepo = (r: Repo): Repo => ({ ...r, token: r.token ? '***' : '' })
// 列表和详情带上近期统计和冷却结束时间（连续失败 2 次后冷却 30 分钟，期间新事件转人工）
const repoView = (r: Repo, stats = repoStats()) => {
  const until = r.consecutive_fails >= 2 && r.last_failed_at ? Date.parse(r.last_failed_at) + COOLDOWN_MS : 0
  return {
    ...maskRepo(r),
    stats: stats.get(r.id) ?? { incidents_30d: 0, fixed_30d: 0, attention: 0, last_incident_at: null },
    cooling_until: until > Date.now() ? new Date(until).toISOString() : null
  }
}
const sourceView = (s: Source) => ({ ...s, stats: sourceStats(s.id), last_request: lastRequest(s.id) })
const userRepos = () => listRepos().filter(r => r.id !== SELFTEST_REPO_ID)

function maskedSettings(): Record<string, string> {
  const all = allSettings()
  for (const k of SECRET_KEYS) {
    if (all[k]) all[k] = '***'
  }
  return all
}

export function createApp(cfg: AppConfig): Hono {
  const app = new Hono()
  app.use('*', authMiddleware(cfg))
  initAssistant(app)

  app.post('/api/login', async c => {
    const body = await c.req.json().catch(() => ({})) as { password?: string }
    // 检查和记录之间没有 await，并发请求无法绕过次数限制
    const wait = loginLockedMinutes(c)
    if (wait) return c.json({ error: `尝试次数过多，请 ${wait} 分钟后再试` }, 429)
    if (!body.password || !login(c, cfg, body.password)) {
      recordLoginFailure(c)
      return c.json({ error: '密码错误' }, 401)
    }
    rememberOrigin(c.req.header('origin'))
    return c.json({ ok: true })
  })
  app.post('/api/logout', c => { logout(c); return c.json({ ok: true }) })

  // 登录页用：还没设过密码时显示设置密码的表单
  app.get('/api/auth', c => c.json({ setup: !cfg.passwordHash, container: inContainer(), instance: INSTANCE_ID }))
  app.post('/api/setup', async c => {
    const body = await c.req.json().catch(() => ({})) as { token?: string; password?: string }
    const wait = loginLockedMinutes(c)
    if (wait) return c.json({ error: `尝试次数过多，请 ${wait} 分钟后再试` }, 429)
    if (cfg.passwordHash) return c.json({ error: '已经设过管理密码了，请直接登录' }, 409)
    const password = String(body.password ?? '')
    if (password.length < MIN_PASSWORD) return c.json({ error: `密码至少 ${MIN_PASSWORD} 位` }, 400)
    if (!setup(c, cfg, String(body.token ?? ''), password)) {
      recordLoginFailure(c)
      return c.json({ error: '设置码不对，请用终端里打印的那个' }, 403)
    }
    rememberOrigin(c.req.header('origin'))
    return c.json({ ok: true })
  })

  app.get('/api/access', c => c.json({ host: cfg.host, port: cfg.port, container: inContainer() }))
  app.post('/api/password', async c => {
    // AI 助手的工具走同一套路由，密码只能人来改
    if (c.env === INTERNAL_ENV) return c.json({ error: '只能由用户自己操作' }, 403)
    const body = await c.req.json().catch(() => ({})) as { current?: string; password?: string }
    const wait = loginLockedMinutes(c)
    if (wait) return c.json({ error: `尝试次数过多，请 ${wait} 分钟后再试` }, 429)
    const password = String(body.password ?? '')
    if (password.length < MIN_PASSWORD) return c.json({ error: `密码至少 ${MIN_PASSWORD} 位` }, 400)
    if (!verifyPassword(String(body.current ?? ''), cfg.passwordHash)) {
      recordLoginFailure(c)
      return c.json({ error: '当前密码不对' }, 403)
    }
    if (password === body.current) return c.json({ error: '新密码和现在的一样' }, 400)
    changePassword(c, cfg, password)
    return c.json({ ok: true })
  })
  app.post('/api/logout-others', c => {
    if (c.env === INTERNAL_ENV) return c.json({ error: '只能由用户自己操作' }, 403)
    signOutOthers(c, cfg)
    return c.json({ ok: true })
  })

  app.get('/api/health', async c => {
    return c.json({
      version: VERSION,
      git: await gitVersion(),
      engine: await engineStatus(),
      engines: engineInstalls(),
      decisionProvider: decisionProvider(),
      llmConfigured: decisionConfigured(),
      killSwitch: getSetting('kill_switch') === '1'
    })
  })

  app.get('/api/stats', c => {
    return c.json({
      statusCounts: statusCounts(),
      attention: countAttention(),
      eventsToday: countEventsToday(),
      costToday: costToday(),
      recent: listIncidents(null, 50).filter(i => i.repo_id !== SELFTEST_REPO_ID).slice(0, 8)
    })
  })

  // 概览：days 只接受 7 / 14 / 30；tz 是浏览器的 UTC 偏移（分钟，东八区为 480），按它切分「天」
  app.get('/api/overview', c => {
    const days = [7, 14, 30].includes(Number(c.req.query('days'))) ? Number(c.req.query('days')) : 14
    const tz = Math.max(-840, Math.min(840, Math.round(Number(c.req.query('tz')) || 0)))
    return c.json(buildOverview(days, tz))
  })

  app.get('/api/incidents', c => {
    // paged=1：收件箱用的分页查询，带分组计数和最近一次运行的结论；不带时保持原来的数组格式
    if (c.req.query('paged') === '1') {
      const text = (k: string) => (c.req.query(k) ?? '').trim().slice(0, 200)
      const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
      const offset = Math.max(0, Math.floor(Number(c.req.query('offset')) || 0))
      return c.json(queryIncidents({ q: text('q'), service: text('service'), repo: text('repo') }, text('group'), limit, offset))
    }
    const status = c.req.query('status') || null
    const limit = Math.min(500, Number(c.req.query('limit')) || 100)
    return c.json(listIncidents(status, limit))
  })

  // 复盘报告：tz 是浏览器的时区，时间按看报告的人的本地时间写
  app.get('/api/incidents/:id/postmortem', c => {
    const md = buildPostmortem(c.req.param('id'), (c.req.query('tz') ?? '').slice(0, 64))
    return md ? c.json({ markdown: md }) : c.json({ error: 'not found' }, 404)
  })
  app.get('/api/incidents/:id', c => {
    const inc = getIncident(c.req.param('id'))
    if (!inc) return c.json({ error: 'not found' }, 404)
    const runs = runsForIncident(inc.id)
    const audits = auditForIncident(inc.id)
    const live: Record<string, string[]> = {}
    for (const id of [triageLogId(inc.id), ...runs.map(r => r.id)]) {
      const buf = runLogBuffer(id)
      if (buf.length) live[id] = buf
    }
    return c.json({
      incident: inc,
      // 改动已经提交、只是推送失败，可以只重做推送
      repushable: canRepush(inc),
      events: eventsForIncident(inc.id),
      runs,
      audit: audits,
      // 改动有没有进主分支，之后同样的报错又来了几次
      landing: landingOf(inc, runs, audits),
      live,
      question: getQuestion(inc.id),
      // 来自工单日志源的事件：工单内容、能点的按钮和回调情况
      ticket: ticketView(inc)
    })
  })

  app.post('/api/tasks', async c => {
    const b = await c.req.json().catch(() => ({})) as { repo_id?: unknown; title?: unknown; description?: unknown }
    const r = createTask(String(b.repo_id ?? ''), String(b.title ?? ''), String(b.description ?? ''))
    return typeof r === 'string' ? c.json({ error: r }, 400) : c.json({ id: r.id })
  })
  app.post('/api/incidents/:id/fix', c => {
    return manualFix(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: '当前状态不可修复或未绑定仓库' }, 400)
  })
  app.post('/api/incidents/:id/repush', c => {
    return repushIncident(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: '没有可以重新推送的提交，请重新修复' }, 400)
  })
  app.post('/api/incidents/:id/approve', c => {
    return approveIncident(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: '当前状态不需要审批' }, 400)
  })
  app.post('/api/incidents/:id/skip', c => {
    return skipIncident(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: '当前状态不可跳过' }, 400)
  })
  app.post('/api/incidents/:id/resolve', c => {
    return resolveIncident(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: '当前状态不可关闭' }, 400)
  })
  app.post('/api/incidents/:id/answer', async c => {
    const b = await c.req.json().catch(() => ({})) as { answer?: string }
    return answerQuestion(c.req.param('id'), String(b.answer ?? '')) ? c.json({ ok: true }) : c.json({ error: '当前没有待回答的问题' }, 400)
  })
  // 工单：点按钮（或确认 AI 选好的）回调业务系统；没送达的可以重发
  app.post('/api/incidents/:id/button', async c => {
    const b = await c.req.json().catch(() => ({})) as { button?: unknown; text?: unknown }
    const error = pressButton(c.req.param('id'), String(b.button ?? ''), typeof b.text === 'string' ? b.text : '')
    return error ? c.json({ error }, 400) : c.json({ ok: true })
  })
  app.post('/api/incidents/:id/resend', c => {
    return resendClick(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: '没有需要重发的回调' }, 400)
  })
  // 通知卡片里的免登录链接，凭一次性 token 授权
  app.get('/api/act/:token', c => c.html(ACTION_PAGE()))
  app.post('/api/act/:token', c => c.json(runAction(c.req.param('token'), Number(c.req.query('c') ?? -1))))
  app.delete('/api/incidents/:id', c => {
    const id = c.req.param('id')
    const inc = getIncident(id)
    if (!inc) return c.json({ error: 'not found' }, 404)
    abandonQuestion(inc)
    deleteIncident(id)
    return c.json({ ok: true })
  })

  app.get('/api/upgrade', async c => c.json(await upgradeInfo(c.req.query('force') === '1')))
  app.post('/api/upgrade', async c => {
    const r = await startUpgrade()
    return r.ok ? c.json(r) : c.json({ error: r.error }, 409)
  })

  // 匿名统计：开不开只能由人来选，AI 助手不能代替
  app.get('/api/telemetry', c => c.json(telemetryInfo()))
  app.post('/api/telemetry', async c => {
    if (c.env === INTERNAL_ENV) return c.json({ error: '只能由用户自己操作' }, 403)
    const b = await c.req.json().catch(() => ({})) as { on?: unknown }
    if (typeof b.on !== 'boolean') return c.json({ error: 'on 必填' }, 400)
    setTelemetry(b.on)
    return c.json(telemetryInfo())
  })
  // 概览页显示了告知
  app.post('/api/telemetry/notice', c => {
    if (c.env === INTERNAL_ENV) return c.json({ error: '只能由用户自己操作' }, 403)
    noteNotice()
    return c.json(telemetryInfo())
  })

  app.get('/api/selftest', c => c.json(getSelftest()))
  app.post('/api/selftest', c => {
    return startSelftest(app) ? c.json(getSelftest()) : c.json({ error: '自检正在进行中' }, 409)
  })

  app.get('/api/repos', c => {
    const stats = repoStats()
    return c.json(userRepos().map(r => repoView(r, stats)))
  })
  app.get('/api/repos/:id', c => {
    const r = getRepo(c.req.param('id'))
    return r && r.id !== SELFTEST_REPO_ID ? c.json(repoView(r)) : c.json({ error: 'not found' }, 404)
  })
  // 提前结束冷却：问题已经排查好时不用干等 30 分钟
  app.post('/api/repos/:id/cooldown/reset', c => {
    if (!getRepo(c.req.param('id'))) return c.json({ error: 'not found' }, 404)
    bumpRepoFailure(c.req.param('id'), false)
    return c.json({ ok: true })
  })
  app.post('/api/repos', async c => {
    const b = await c.req.json().catch(() => ({})) as Partial<Repo>
    if (!b.name?.trim() || !b.url?.trim()) return c.json({ error: 'name 和 url 必填' }, 400)
    if (b.policy && !['notify', 'pr', 'direct'].includes(b.policy)) return c.json({ error: 'policy 非法' }, 400)
    if (b.forge && !FORGE_KINDS.includes(b.forge)) return c.json({ error: 'forge 非法' }, 400)
    const sandbox = cleanSandbox(c.env === INTERNAL_ENV ? {} : b.sandbox)
    if (typeof sandbox === 'string') return c.json({ error: sandbox }, 400)
    const repo: Repo = {
      id: uid('repo'), name: b.name.trim(), url: b.url.trim(),
      forge: b.forge || '', token: b.token && b.token !== '***' ? b.token.trim() : '',
      default_branch: b.default_branch?.trim() || 'main',
      services: Array.isArray(b.services) ? b.services.map(String) : [],
      test_cmd: b.test_cmd ?? '', lint_cmd: b.lint_cmd ?? '', build_cmd: b.build_cmd ?? '',
      policy: b.policy ?? 'pr',
      deny_paths: Array.isArray(b.deny_paths) ? b.deny_paths.map(String) : [],
      tools: Array.isArray(b.tools) ? b.tools : [],
      skills: Array.isArray(b.skills) ? b.skills : [],
      rules: [],
      env: b.env && typeof b.env === 'object' ? b.env : {},
      sandbox,
      max_daily_fixes: Number(b.max_daily_fixes) > 0 ? Number(b.max_daily_fixes) : 5,
      enabled: b.enabled === 0 ? 0 : 1,
      consecutive_fails: 0, last_failed_at: null, created_at: now()
    }
    insertRepo(repo)
    return c.json(maskRepo(repo))
  })
  app.put('/api/repos/:id', async c => {
    const id = c.req.param('id')
    if (!getRepo(id)) return c.json({ error: 'not found' }, 404)
    const b = await c.req.json().catch(() => ({})) as Partial<Repo>
    if (b.policy && !['notify', 'pr', 'direct'].includes(b.policy)) return c.json({ error: 'policy 非法' }, 400)
    if (b.forge && !FORGE_KINDS.includes(b.forge)) return c.json({ error: 'forge 非法' }, 400)
    // 列表里令牌显示为 ***，原样提交回来表示不改
    if (b.token === '***') delete b.token
    else if (typeof b.token === 'string') b.token = b.token.trim()
    // 规范只通过 /rules 接口改，避免编辑表单把刚学到的规范覆盖掉
    delete b.rules
    // 放行哪些域名、用什么镜像决定了沙箱有多严，助手不能改
    if (c.env === INTERNAL_ENV) delete b.sandbox
    if (b.sandbox !== undefined) {
      const sandbox = cleanSandbox(b.sandbox)
      if (typeof sandbox === 'string') return c.json({ error: sandbox }, 400)
      b.sandbox = sandbox
    }
    updateRepo(id, b)
    return c.json(maskRepo(getRepo(id)!))
  })
  app.delete('/api/repos/:id', c => {
    deleteRepo(c.req.param('id'))
    void dropRepoCache(c.req.param('id'))
    return c.json({ ok: true })
  })

  // 沙箱：能不能用；在默认分支上试装依赖、试跑验证命令
  app.get('/api/sandbox', async c => c.json(await sandboxStatus()))
  app.get('/api/repos/:id/envtest', c => c.json(getEnvTest(c.req.param('id'))))
  app.post('/api/repos/:id/envtest', c => {
    const id = c.req.param('id')
    if (!getRepo(id)) return c.json({ error: 'not found' }, 404)
    return startEnvTest(id) ? c.json(getEnvTest(id)) : c.json({ error: '环境测试正在进行中' }, 409)
  })

  // 修复规范：手动添加的直接生效；从人工修改中学到的待确认
  const ruleText = (v: unknown) => typeof v === 'string' ? v.trim().slice(0, MAX_RULE_LEN) : ''
  app.post('/api/repos/:id/rules', async c => {
    const id = c.req.param('id')
    if (!getRepo(id)) return c.json({ error: 'not found' }, 404)
    const b = await c.req.json().catch(() => ({})) as { text?: unknown; why?: unknown }
    const text = ruleText(b.text)
    if (!text) return c.json({ error: '规范内容必填' }, 400)
    const [rule] = addRules(id, [{ text, why: ruleText(b.why) }], { status: 'active', incident_id: '', pr_url: '' })
    return rule ? c.json(rule) : c.json({ error: '规范已存在，或已达到 50 条上限' }, 409)
  })
  app.put('/api/repos/:id/rules/:rid', async c => {
    const b = await c.req.json().catch(() => ({})) as { text?: unknown; why?: unknown; status?: unknown }
    const patch: Parameters<typeof updateRule>[2] = {}
    if (b.text !== undefined) {
      patch.text = ruleText(b.text)
      if (!patch.text) return c.json({ error: '规范内容不能为空' }, 400)
    }
    if (b.why !== undefined) patch.why = ruleText(b.why)
    if (b.status !== undefined) {
      if (b.status !== 'active' && b.status !== 'pending') return c.json({ error: 'status 非法' }, 400)
      patch.status = b.status
    }
    const rule = updateRule(c.req.param('id'), c.req.param('rid'), patch)
    return rule ? c.json(rule) : c.json({ error: 'not found' }, 404)
  })
  app.delete('/api/repos/:id/rules/:rid', c => {
    return deleteRule(c.req.param('id'), c.req.param('rid')) ? c.json({ ok: true }) : c.json({ error: 'not found' }, 404)
  })

  // 链路自检的临时日志源不列出来
  app.get('/api/sources', c => c.json(listSources().filter(s => s.repo_id !== SELFTEST_REPO_ID).map(sourceView)))
  app.get('/api/sources/:id', c => {
    const s = getSource(c.req.param('id'))
    if (!s || s.repo_id === SELFTEST_REPO_ID) return c.json({ error: 'not found' }, 404)
    return c.json({ ...sourceView(s), events: recentSourceEvents(s.id, 20) })
  })
  app.post('/api/sources', async c => {
    const b = await c.req.json().catch(() => ({})) as Partial<Source>
    if (!b.name?.trim()) return c.json({ error: 'name 必填' }, 400)
    if (b.kind && !SOURCE_KINDS.includes(b.kind)) return c.json({ error: 'kind 非法' }, 400)
    const kind = b.kind ?? 'generic'
    let mapping = b.mapping && typeof b.mapping === 'object' ? b.mapping : {}
    if (kind === 'ticket') {
      const checked = checkTicketMapping(mapping)
      if (typeof checked === 'string') return c.json({ error: checked }, 400)
      mapping = checked
    }
    const s: Source = {
      id: uid('src'), name: b.name.trim(), kind,
      token: randomBytes(16).toString('hex'),
      secret: b.secret ?? '',
      // GitHub Issues 的选项存在 mapping 里，建的时候补上默认值
      mapping: kind === 'github' ? { ...ISSUE_DEFAULTS, ...mapping } : mapping,
      repo_id: b.repo_id || null,
      enabled: 1, created_at: now()
    }
    insertSource(s)
    return c.json(s)
  })
  app.put('/api/sources/:id', async c => {
    const b = await c.req.json().catch(() => ({})) as Partial<Source>
    if (b.kind && !SOURCE_KINDS.includes(b.kind)) return c.json({ error: 'kind 非法' }, 400)
    const cur = getSource(c.req.param('id'))
    if (b.mapping !== undefined && (b.kind ?? cur?.kind) === 'ticket') {
      // 只传了一部分的（比如助手只改审批开关），其余保持原样；助手看到的回调地址隐去了参数，原样传回来表示不改
      const { callback_url, ...rest } = b.mapping ?? {}
      const checked = checkTicketMapping({
        ...(cur?.kind === 'ticket' ? cur.mapping : {}), ...rest,
        ...(callback_url !== undefined && !callback_url.endsWith('?***') ? { callback_url } : {})
      })
      if (typeof checked === 'string') return c.json({ error: checked }, 400)
      b.mapping = checked
    }
    updateSource(c.req.param('id'), {
      ...(b.name !== undefined ? { name: b.name } : {}),
      ...(b.kind ? { kind: b.kind as SourceKind } : {}),
      ...(b.secret !== undefined ? { secret: b.secret } : {}),
      ...(b.mapping !== undefined ? { mapping: b.mapping } : {}),
      ...(b.repo_id !== undefined ? { repo_id: b.repo_id || null } : {}),
      ...(b.enabled !== undefined ? { enabled: b.enabled ? 1 : 0 } : {})
    })
    return c.json({ ok: true })
  })
  app.post('/api/sources/:id/rotate', c => {
    updateSource(c.req.param('id'), { token: randomBytes(16).toString('hex') })
    return c.json({ ok: true })
  })
  app.delete('/api/sources/:id', c => { deleteSource(c.req.param('id')); return c.json({ ok: true }) })

  app.get('/api/settings', c => c.json(maskedSettings()))
  app.post('/api/engine/restart', async c => {
    try {
      await restartEngine()
      return c.json({ ok: true, running: (await engineStatus()).running })
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500)
    }
  })
  // 服务器上没有引擎时由 healloop 安装；装过的再调一次就是更新到最新版
  app.post('/api/engine/install', async c => {
    if (c.env === INTERNAL_ENV) return c.json({ error: '只能由用户自己操作' }, 403)
    const b = await c.req.json().catch(() => ({})) as { engine?: unknown }
    if (b.engine !== 'claude' && b.engine !== 'opencode') return c.json({ error: 'engine 必填' }, 400)
    const now = engineInstalls()[b.engine]
    if (now.installed && !now.managed) return c.json({ error: '服务器上已经装了，healloop 直接用它' }, 409)
    // 更新会换掉正在用的程序；升级 healloop 会重启，装到一半会断
    const blocked = () => now.managed ? inProgress() : ''
    const reason = upgrading() ? '正在升级 healloop，请等它完成' : blocked()
    if (reason) return c.json({ error: reason }, 409)
    return startInstall(b.engine, blocked) ? c.json({ ok: true }) : c.json({ error: '正在安装' }, 409)
  })
  app.post('/api/engine/test', async c => {
    return c.json(await testEngine())
  })

  // 在网页上重新登录服务器上的 Claude Code
  app.get('/api/claude/auth', async c => {
    await checkClaudeAuth()
    return c.json(claudeAuthInfo())
  })
  app.post('/api/claude/login', async c => {
    const b = await c.req.json().catch(() => ({})) as { method?: string }
    try {
      return c.json({ url: await startClaudeLogin(b.method === 'console' ? 'console' : 'claudeai') })
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400)
    }
  })
  app.post('/api/claude/login/code', async c => {
    const b = await c.req.json().catch(() => ({})) as { code?: string }
    try {
      return c.json({ ok: true, auth: await submitClaudeLoginCode(String(b.code ?? '')) })
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400)
    }
  })
  app.post('/api/claude/login/cancel', c => { cancelClaudeLogin(); return c.json({ ok: true }) })

  app.post('/api/notify/test', async c => {
    rememberOrigin(c.req.header('origin'))
    const b = await c.req.json().catch(() => ({})) as { channel?: string }
    return c.json(await testNotify(b.channel ?? 'feishu'))
  })

  app.get('/api/tools/resolve', c => {
    const cwd = c.req.query('cwd') ?? ''
    const repo = repoFromCwd(cwd)
    if (!repo) return c.json({ repoId: null, tools: [] })
    return c.json({ repoId: repo.id, tools: toolSchemas(repo.tools) })
  })
  app.post('/api/tools/call', async c => {
    const b = await c.req.json().catch(() => ({})) as { repoId?: string; name?: string; arguments?: any }
    const repo = b.repoId ? getRepo(b.repoId) : null
    if (!repo || !b.name) return c.json({ ok: false, output: '仓库或工具名缺失' }, 400)
    return c.json(await executeTool(repo, b.name, b.arguments ?? {}))
  })

  app.get('/api/author/env', c => {
    const repo = getRepo(c.req.query('repoId') ?? '')
    return c.json({ keys: repo ? Object.keys(repo.env) : [] })
  })
  app.post('/api/author/env', async c => {
    const b = await c.req.json().catch(() => ({})) as { repoId?: string; key?: string; value?: string }
    const repo = b.repoId ? getRepo(b.repoId) : null
    if (!repo || !b.key) return c.json({ error: '仓库或 key 缺失' }, 400)
    setRepoEnv(repo.id, { ...repo.env, [b.key]: b.value ?? '' })
    return c.json({ ok: true })
  })
  app.post('/api/author/register', async c => {
    const b = await c.req.json().catch(() => ({})) as { repoId?: string; name?: string; description?: string; doc?: string; script?: string }
    const repo = b.repoId ? getRepo(b.repoId) : null
    if (!repo || !b.name || !b.script) return c.json({ error: 'repoId/name/script 必填' }, 400)
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(b.name)) return c.json({ error: '技能名只能用字母/数字/下划线' }, 400)
    const skill = { name: b.name, description: b.description ?? '', doc: b.doc ?? '', script: b.script }
    const skills = [...repo.skills.filter(s => s.name !== b.name), skill]
    updateRepo(repo.id, { skills })
    return c.json({ ok: true, skill: { name: skill.name } })
  })
  // AI 助手的 healloop 工具：mcp-author 列工具、调工具都走这两个接口
  app.get('/api/author/tools', c => c.json({ tools: toolList() }))
  app.post('/api/author/call', async c => {
    const b = await c.req.json().catch(() => ({})) as { name?: unknown; arguments?: unknown; chat?: unknown }
    if (typeof b.name !== 'string' || !b.name) return c.json({ ok: false, text: '缺少工具名' }, 400)
    const args = b.arguments && typeof b.arguments === 'object' && !Array.isArray(b.arguments) ? b.arguments as Record<string, unknown> : {}
    return c.json(await callTool(b.name, args, typeof b.chat === 'string' ? b.chat : undefined))
  })
  app.post('/api/author/test', async c => {
    const b = await c.req.json().catch(() => ({})) as { repoId?: string; name?: string; arguments?: any }
    const repo = b.repoId ? getRepo(b.repoId) : null
    const skill = repo?.skills.find(s => s.name === b.name)
    if (!repo || !skill) return c.json({ ok: false, output: '仓库或技能不存在' }, 400)
    return c.json(await runSkill(repo, skill, b.arguments ?? {}))
  })

  app.get('/api/chat/sessions', c => c.json(listChatSessions()))
  app.get('/api/chat/sessions/:id', c => {
    const s = getChatSession(c.req.param('id'))
    return s ? c.json({ ...s, running: isChatRunning(s.id) }) : c.json({ error: 'not found' }, 404)
  })
  app.post('/api/chat/sessions', async c => {
    const b = await c.req.json().catch(() => ({})) as { title?: string }
    return c.json(createChatSession(b.title?.trim() || '新会话'))
  })
  app.delete('/api/chat/sessions/:id', c => {
    stopChat(c.req.param('id'))
    deleteChatSession(c.req.param('id'))
    return c.json({ ok: true })
  })
  app.post('/api/chat/sessions/:id/stop', c => { stopChat(c.req.param('id')); return c.json({ ok: true }) })
  // 确认或拒绝助手请求的改动
  app.post('/api/chat/sessions/:id/actions/:aid', async c => {
    const b = await c.req.json().catch(() => ({})) as { approve?: unknown }
    const r = await decideAction(c.req.param('id'), c.req.param('aid'), b.approve === true)
    return 'error' in r ? c.json({ error: r.error }, r.status) : c.json(r)
  })
  app.post('/api/chat', async c => {
    const b = await c.req.json().catch(() => ({})) as { sessionId?: string; message?: string; context?: { label?: unknown; prompt?: unknown } }
    if (!b.message?.trim()) return c.json({ error: '消息为空' }, 400)
    const ctx = b.context && typeof b.context.label === 'string' && typeof b.context.prompt === 'string' && b.context.prompt.trim()
      ? { label: b.context.label.slice(0, 120), prompt: b.context.prompt.slice(0, 6000) }
      : undefined
    const started = startChat(b.sessionId, b.message, ctx)
    return started ? c.json(started) : c.json({ error: '上一条还在回复中，请等待或先停止' }, 409)
  })
  app.put('/api/settings', async c => {
    const { sandbox, ...b } = await c.req.json().catch(() => ({})) as Record<string, string>
    const wasOn = sandboxOn()
    const on = typeof sandbox === 'string' ? sandbox === 'docker' : wasOn
    // 正在跑的修复一半在沙箱里、一半在外面，既不安全也接不上会话
    if (on !== wasOn && listIncidents(null, -1).some(i => ['triaging', ...ACTIVE_STATUSES].includes(i.status))) {
      return c.json({ error: '有事件正在处理，等它们处理完再开关沙箱' }, 409)
    }
    if (on && wasOn && typeof b.engine === 'string' && b.engine !== 'claude') return c.json({ error: '沙箱目前只支持 Claude Code，请先关掉沙箱再换引擎' }, 400)
    const before = allSettings()
    const saved: string[] = []
    for (const [k, v] of Object.entries(b)) {
      if (!(k in SETTING_DEFAULTS) || typeof v !== 'string' || v === '***') continue
      setSetting(k, k === 'kill_switch' ? (v === '1' ? '1' : '0') : k === 'language' ? (v === 'en' ? 'en' : 'zh') : k === 'cc_oauth_token' ? v.replace(/\s+/g, '') : v)
      saved.push(k)
    }
    if (on && !wasOn) {
      // 引擎和令牌可能和开关一起保存，所以先存再查；用不了就全部还原
      const { problems } = await sandboxStatus()
      if (problems.length) {
        for (const k of saved) setSetting(k, before[k])
        return c.json({ error: problems[0] }, 400)
      }
      // 助手不在沙箱里，又会读到外面来的报错内容，默认不再给它执行命令的权限
      if (b.assistant_shell === undefined) setSetting('assistant_shell', '0')
    }
    if (on !== wasOn) setSetting('sandbox', on ? 'docker' : 'off')
    rememberOrigin(c.req.header('origin'))
    return c.json(maskedSettings())
  })

  app.get('/api/stream', c => {
    return streamSSE(c, async stream => {
      const onIncident = (inc: Incident) => { void stream.writeSSE({ event: 'incident', data: JSON.stringify(inc) }) }
      const onLog = (entry: unknown) => { void stream.writeSSE({ event: 'run-log', data: JSON.stringify(entry) }) }
      const onHealth = () => { void stream.writeSSE({ event: 'health', data: '{}' }) }
      bus.on('incident', onIncident)
      bus.on('run-log', onLog)
      bus.on('health', onHealth)
      const ping = setInterval(() => { void stream.writeSSE({ event: 'ping', data: '' }) }, 15_000)
      stream.onAbort(() => {
        clearInterval(ping)
        bus.off('incident', onIncident)
        bus.off('run-log', onLog)
        bus.off('health', onHealth)
      })
      await stream.writeSSE({ event: 'hello', data: '{}' })
      await new Promise(() => {})
    })
  })

  const ingestOne = (source: Source, item: LogItem): { incidentId: string; deduped: boolean } => {
    const { service, message, level, stack } = item
    const payload = JSON.stringify(item.payload)
    const fp = fingerprint(service, message, stack)
    const windowSec = Number(getSetting('dedup_window_sec')) || 300
    // 链路自检每次都要新建事件
    const existing = source.repo_id === SELFTEST_REPO_ID ? null : findDuplicateIncident(fp, windowSec)
    const eventId = uid('evt')
    if (existing) {
      insertEvent({
        id: eventId, source_id: source.id, incident_id: existing.id, fingerprint: fp,
        service, level, message, payload, received_at: now()
      })
      updateIncident(existing.id, { event_count: existing.event_count + 1, updated_at: now() })
      audit(existing.id, 'event_merged', { eventId })
      const fresh = getIncident(existing.id)
      if (fresh) emitIncident(fresh)
      return { incidentId: existing.id, deduped: true }
    }
    const inc: Incident = {
      id: uid('inc'), fingerprint: fp, service, repo_id: source.repo_id || null,
      title: message.slice(0, 120), kind: 'error', description: '', status: 'received', severity: '', decision: null,
      event_count: 1, pr_url: '', branch: '', issue_url: '', created_at: now(), updated_at: now()
    }
    insertIncident(inc)
    insertEvent({
      id: eventId, source_id: source.id, incident_id: inc.id, fingerprint: fp,
      service, level, message, payload, received_at: now()
    })
    audit(inc.id, 'received', { source: source.name })
    emitIncident(inc)
    return { incidentId: inc.id, deduped: false }
  }

  const webhook = async (c: Context) => {
    const source = getSourceByToken(c.req.param('token') ?? '')
    if (!source) return c.json({ error: 'unknown source' }, 404)
    // 每个分支都记下这次请求的结果，接入页据此提示「到了没有、为什么没建事件」
    const reject = (status: 400 | 401 | 404 | 415, error: string, note: string) => {
      noteRequest(source.id, { ok: false, status, note })
      return c.json({ error }, status)
    }
    if (!source.enabled) return reject(404, 'unknown source', '日志源已停用，请求被拒绝')
    if ((c.req.header('content-type') ?? '').includes('protobuf')) {
      const msg = 'healloop 只接收 JSON，请在 OTel Collector 的 otlphttp 导出器里设置 encoding: json'
      return reject(415, msg, msg)
    }
    let raw: string
    try {
      const buf = Buffer.from(await c.req.arrayBuffer())
      // OTel Collector 默认 gzip 压缩请求体
      raw = /gzip/i.test(c.req.header('content-encoding') ?? '') ? gunzipSync(buf).toString('utf8') : buf.toString('utf8')
    } catch {
      return reject(400, '请求体解压失败', '请求体解压失败：声明了 gzip 但内容不是 gzip')
    }
    if (!verifySource(source, raw, n => c.req.header(n))) {
      return reject(401, source.kind === 'alertmanager' || source.kind === 'otlp' ? 'bad token' : 'bad signature', rejectNote(source.kind))
    }
    let body = raw
    // GitHub Webhook 的 Content type 默认是 form，JSON 放在 payload 字段里；签名按原始请求体算
    if (source.kind === 'github' && (c.req.header('content-type') ?? '').includes('application/x-www-form-urlencoded')) {
      body = new URLSearchParams(raw).get('payload') ?? ''
    }
    let payload: any
    try { payload = JSON.parse(body) } catch { return reject(400, 'invalid JSON', '请求体不是合法的 JSON') }
    const parsed = parseSource(source, payload, n => c.req.header(n))
    if (parsed.error) return reject(400, parsed.error, parsed.error)
    let ignored = parsed.ignored
    const results: { incidentId: string; deduped: boolean }[] = []
    for (const item of parsed.items) {
      if (!item.issue && !item.ticket) { results.push(ingestOne(source, item)); continue }
      const r = item.ticket ? ingestTicket(source, item) : ingestIssue(source, item)
      if ('ignored' in r) ignored = r.ignored
      else results.push(r)
    }
    const merged = results.filter(r => r.deduped).length
    noteRequest(source.id, { ok: true, status: 200, note: ignored ?? '', created: results.length - merged, merged })
    // OTLP 导出器按 ExportLogsServiceResponse 解析响应，多余字段可能被当成错误
    if (source.kind === 'otlp') return c.json({})
    return c.json({ ok: true, results, ...(ignored ? { ignored } : {}) })
  }
  app.post('/api/webhook/:token', webhook)
  // OTel Collector 只填 endpoint 时会在后面拼 /v1/logs
  app.post('/api/webhook/:token/v1/logs', webhook)

  // PR / 合并请求合并后关闭事件。GitHub、GitLab、Gitea 共用一个地址，按请求头区分平台
  const gitWebhook = async (c: Context) => {
    const secret = getSetting('github_webhook_secret')
    if (!secret) return c.json({ error: 'not configured' }, 404)
    const raw = await c.req.text()
    const merged = mergedFromWebhook(secret, raw, n => c.req.header(n))
    if (merged === null) return c.json({ error: 'bad signature' }, 401)
    const { url, head, commit } = merged
    if (url) {
      const inc = findIncidentByPrUrl(url)
      if (inc && inc.status !== 'resolved') {
        updateIncident(inc.id, { status: 'resolved', updated_at: now() })
        audit(inc.id, 'pr_merged', { url, head, commit })
        const fresh = getIncident(inc.id)
        if (fresh) emitIncident(fresh)
        // 平台等的是这个响应，给工单选按钮、学习都放到后台
        onTicketMerged(inc.id)
        if (head) void learnFromMerge(inc.id, url, head)
      }
    }
    return c.json({ ok: true })
  }
  app.post('/api/git/webhook', gitWebhook)
  app.post('/api/github/webhook', gitWebhook)

  const here = dirname(fileURLToPath(import.meta.url))
  const webDist = join(here, '..', 'web')
  if (existsSync(webDist)) {
    app.use('/*', serveStatic({ root: webDist }))
    app.get('/*', serveStatic({ root: webDist, path: 'index.html' }))
  } else {
    app.get('/*', c => c.text('Web UI 未构建。开发模式请访问 http://127.0.0.1:5173，或先运行 npm run build'))
  }

  return app
}