import type { Hono } from 'hono'
import { INTERNAL_ENV } from './auth.js'
import { allSettings, audit, getChatSession, getIncident, getQuestion, getRepo, getSetting, getSource, SECRET_KEYS, SETTING_DEFAULTS, ticketForIncident, updateChatSession } from './db.js'
import { actionReport, isChatRunning, pushChatEvent, runningChats, startChat, type ActionPart } from './chat.js'
import { FORGE_KINDS } from './forge.js'
import { L } from './i18n.js'
import { SOURCE_KINDS } from './sources.js'
import { ACTIVE_STATUSES, type Incident, type Repo, type Source } from './types.js'
import { canRepush, TASK_DESCRIPTION_MAX, TASK_TITLE_MAX } from './orchestrator.js'
import { ticketButtons } from './tickets.js'
import { uid } from './util.js'

// AI 助手的 healloop 工具。查看类直接执行；改动类先在对话里放一张确认卡片，用户确认后才执行。
// 工具都走和网页同一套 HTTP 路由（进程内调用），助手能做的、校验规则都和用户在网页上一样。
// 密钥在交给模型之前抹掉：模型可能是第三方服务

let app: Hono | null = null
export function initAssistant(a: Hono): void { app = a }

interface Res { ok: boolean; status: number; data: any }

async function api(method: string, path: string, body?: unknown): Promise<Res> {
  if (!app) return { ok: false, status: 500, data: { error: 'assistant not initialised' } }
  const init: RequestInit = { method }
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const res = await app.request(path, init, INTERNAL_ENV)
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }
}

// 这些设置只能用户自己在设置页改：助手不能给自己放权限
const LOCKED_SETTINGS = new Set(['assistant_shell', 'assistant_confirm', 'sandbox', 'cc_oauth_token'])
const SECRET_FIELDS = new Set(['token', 'secret', 'password', 'api_key'])

// 抹掉密钥：设置里的密钥、仓库和日志源的令牌与签名密钥、环境变量的值
function scrub(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map(x => scrub(x))
  if (v && typeof v === 'object') {
    if (key === 'env') return Object.fromEntries(Object.keys(v).map(k => [k, '***']))
    // 工单的回调地址参数里可能带令牌
    if (key === 'mapping' && 'callback_url' in v) return { ...v, callback_url: String(v.callback_url).replace(/\?.*$/, '?***') }
    return Object.fromEntries(Object.entries(v).map(([k, x]) =>
      [k, (SECRET_FIELDS.has(k) || SECRET_KEYS.has(k)) && typeof x === 'string' ? (x ? '***' : '') : scrub(x, k)]))
  }
  return v
}

const MAX_OUT = 16000
const cut = (s: string, n: number) => s.length > n ? `${s.slice(0, n)}…` : s
const tailOf = (s: unknown, n: number) => { const t = String(s ?? ''); return t.length > n ? `…${t.slice(-n)}` : t }
const toText = (v: unknown) => cut(JSON.stringify(scrub(v), null, 1), MAX_OUT)

// ---- 参数描述

type Schema = Record<string, unknown>
const str = (zh: string, en: string): Schema => ({ type: 'string', description: L({ zh, en }) })
const num = (zh: string, en: string): Schema => ({ type: 'number', description: L({ zh, en }) })
const bool = (zh: string, en: string): Schema => ({ type: 'boolean', description: L({ zh, en }) })
const strs = (zh: string, en: string): Schema => ({ type: 'array', items: { type: 'string' }, description: L({ zh, en }) })
const pick = (values: readonly string[], zh: string, en: string): Schema => ({ type: 'string', enum: [...values], description: L({ zh, en }) })
const obj = (zh: string, en: string): Schema => ({ type: 'object', additionalProperties: { type: 'string' }, description: L({ zh, en }) })

// ---- 确认卡片上的文字

interface Prepared { title: string; details?: string[]; link?: string }

const quote = (s: string) => L({ zh: `「${s}」`, en: `“${s}”` })
const show = (v: unknown): string => {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return L({ zh: '（空）', en: '(empty)' })
  if (Array.isArray(v)) return cut(v.join(', '), 300)
  if (typeof v === 'object') return cut(JSON.stringify(v), 300)
  return cut(String(v), 300)
}
const change = (field: string, from: unknown, to: unknown) => `${field}: ${show(from)} → ${show(to)}`
const secretChange = (field: string, to: unknown) => `${field}: ${to ? L({ zh: '换成新的值（不显示）', en: 'replaced (hidden)' }) : L({ zh: '清除', en: 'cleared' })}`

function findIncident(id: unknown): Incident | string {
  const inc = typeof id === 'string' ? getIncident(id) : null
  return inc ?? L({ zh: `事件 ${String(id)} 不存在`, en: `Incident ${String(id)} doesn't exist` })
}
function findRepo(id: unknown): Repo | string {
  const r = typeof id === 'string' ? getRepo(id) : null
  return r && r.id !== 'repo_selftest' ? r : L({ zh: `仓库 ${String(id)} 不存在`, en: `Repository ${String(id)} doesn't exist` })
}
function findSource(id: unknown): Source | string {
  const s = typeof id === 'string' ? getSource(id) : null
  return s ?? L({ zh: `日志源 ${String(id)} 不存在`, en: `Log source ${String(id)} doesn't exist` })
}
const enc = encodeURIComponent

// 正在修复中的事件不能重新修复、跳过或关闭，和网页上的按钮一致
const BUSY = ['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing', 'waiting']
const busyText = (inc: Incident) => L({ zh: `事件正在处理中（状态 ${inc.status}），现在不能这样做`, en: `The incident is being worked on (status ${inc.status}), so this can't be done now` })

// 描述跟着内容语言走，要等数据库打开后再生成，所以是函数
const REPO_KEYS = ['name', 'url', 'forge', 'token', 'default_branch', 'services', 'test_cmd', 'lint_cmd', 'build_cmd', 'policy', 'deny_paths', 'max_daily_fixes']
const repoSchema = (): Record<string, Schema> => ({
  name: str('仓库名称', 'Repository name'),
  url: str('git 地址', 'Git URL'),
  forge: pick(['', ...FORGE_KINDS], '代码平台，空串表示按地址识别', 'Code host; empty means detect from the URL'),
  token: str('仓库专用的访问令牌（用户给了才填）', 'Access token for this repository (only if the user provided one)'),
  default_branch: str('默认分支', 'Default branch'),
  services: strs('对应的服务名，报错按服务名匹配仓库', 'Service names; errors are matched to repositories by service name'),
  test_cmd: str('测试命令', 'Test command'),
  lint_cmd: str('lint 命令', 'Lint command'),
  build_cmd: str('构建命令', 'Build command'),
  policy: pick(['notify', 'pr', 'direct'], '提交策略：notify 只通知、pr 开 PR、direct 直推主分支', 'Commit policy: notify only, open a PR, or push directly to the default branch'),
  deny_paths: strs('禁止 AI 修改的路径（glob）', 'Paths the AI must not change (globs)'),
  max_daily_fixes: num('每天最多修复几次', 'Maximum fixes per day')
})
const repoFields = (a: any) => Object.fromEntries(REPO_KEYS.filter(k => a[k] !== undefined).map(k => [k, a[k]]))

const SOURCE_KEYS = ['name', 'kind', 'repo_id', 'secret', 'mapping']
const sourceSchema = (): Record<string, Schema> => ({
  name: str('名称', 'Name'),
  kind: pick(SOURCE_KINDS, '格式：generic 自定义 JSON、sentry、alertmanager、otlp、github（GitHub Issues）、ticket（业务系统的工单或其他事项，处理完回调通知对方）', 'Format: generic (custom JSON), sentry, alertmanager, otlp, github (GitHub Issues) or ticket (tickets or other items from a business system, answered with a callback)'),
  repo_id: str('关联的仓库 id，空串表示按服务名匹配', 'Linked repository id; empty means match by service name'),
  secret: str('签名密钥（用户给了才填）', 'Signing secret (only if the user provided one)'),
  mapping: obj('generic 是字段映射：字段名 → JSON 路径。ticket 是工单选项，只传要改的：callback_url 回调地址；approval 改代码前要不要人批准，1 或 0；buttons 按钮，JSON 数组字符串，每项 {id, name, hint 写给 AI 的说明, merged 改动合并后才能点, confirm 要人确认}，改按钮时要传完整的列表',
    'For generic, a field mapping: field → JSON path. For ticket, the ticket options; pass only those to change: callback_url; approval, whether a human approves before code is changed (1 or 0); buttons, a JSON array string of {id, name, hint for the AI, merged = only after the change is merged, confirm = needs human confirmation}. To change buttons, pass the complete list')
})

// ---- 工具

type Kind = 'read' | 'write' | 'skill'
interface Tool {
  name: string
  kind: Kind
  danger?: boolean
  description: string
  props?: Record<string, Schema>
  required?: string[]
  // 改动类：先检查，返回确认卡片上的说明；返回字符串表示做不了，原因交给 AI
  prepare?: (a: any) => Prepared | string
  run: (a: any) => Promise<Res>
  // 结果交给模型前的整理
  view?: (data: any) => unknown
  // 执行后才知道的页面（新建的仓库、日志源）
  linkAfter?: (data: any) => string | undefined
}

const tz = () => -new Date().getTimezoneOffset()

function tools(): Tool[] {
  const id = (zh: string, en: string) => ({ id: str(zh, en) })
  const incId = id('事件 id', 'Incident id')
  const incidentWrite = (name: string, path: string, zh: string, en: string, danger = false): Tool => ({
    name, kind: 'write', danger, description: L({ zh, en }), props: incId, required: ['id'],
    prepare: a => {
      const inc = findIncident(a.id)
      if (typeof inc === 'string') return inc
      // 和 orchestrator 的判断一致：修复要求不在流水线里；跳过、关闭只要求不在修复中
      const ticket = ticketForIncident(inc.id)
      if (name === 'fix_incident' && inc.status === 'pending') {
        return ticket
          ? L({ zh: '这张工单还在等审批：用 approve_incident 批准修复，或用 press_ticket_button 直接回复', en: 'This ticket is awaiting approval: approve the fix with approve_incident, or answer it with press_ticket_button' })
          : L({ zh: '这个 GitHub Issue 还在等审批：用 approve_incident 批准，或用 skip_incident 跳过', en: 'This GitHub issue is awaiting approval: approve it with approve_incident, or skip it with skip_incident' })
      }
      if (name === 'approve_incident' && inc.status !== 'pending') {
        return L({ zh: `这个事件不在等审批（状态 ${inc.status}）`, en: `This incident isn't awaiting approval (status ${inc.status})` })
      }
      const blocked = name === 'fix_incident' ? BUSY.includes(inc.status)
        : name === 'delete_incident' || name === 'approve_incident' ? false
        : [...ACTIVE_STATUSES, 'triaging'].includes(inc.status)
      if (blocked) return busyText(inc)
      const titles: Record<string, { zh: string; en: string }> = {
        fix_incident: { zh: `修复事件${quote(inc.title)}`, en: `Fix incident ${quote(inc.title)}` },
        approve_incident: ticket ? { zh: `批准修复工单${quote(inc.title)}`, en: `Approve fixing ticket ${quote(inc.title)}` }
          : { zh: `批准 GitHub Issue ${quote(inc.title)}进入分诊和修复`, en: `Approve GitHub issue ${quote(inc.title)} for triage and fixing` },
        skip_incident: ticket ? { zh: `跳过工单${quote(inc.title)}，不回复业务系统`, en: `Skip ticket ${quote(inc.title)} without answering the business system` }
          : { zh: `跳过事件${quote(inc.title)}，不修复`, en: `Skip incident ${quote(inc.title)} without fixing it` },
        resolve_incident: ticket ? { zh: `把工单${quote(inc.title)}标为已解决，不回复业务系统`, en: `Mark ticket ${quote(inc.title)} as resolved without answering the business system` }
          : { zh: `把事件${quote(inc.title)}标为已解决`, en: `Mark incident ${quote(inc.title)} as resolved` },
        delete_incident: { zh: `删除事件${quote(inc.title)}和它的全部记录`, en: `Delete incident ${quote(inc.title)} and all its records` }
      }
      return { title: L(titles[name]), details: [L({ zh: `服务：${inc.service}，状态：${inc.status}`, en: `Service: ${inc.service}, status: ${inc.status}` })], link: name === 'delete_incident' ? undefined : `/incidents/${inc.id}` }
    },
    run: a => api(name === 'delete_incident' ? 'DELETE' : 'POST', `/api/incidents/${enc(a.id)}${path}`)
  })

  return [
    // ---- 查看
    {
      name: 'get_overview', kind: 'read',
      description: L({ zh: '总览：版本、编码引擎和决策模型状态、流水线是否暂停、各状态事件数、今天的花费，以及近几天的修复趋势', en: 'Overview: version, coding engine and triage model status, whether the pipeline is paused, incident counts by status, today\'s cost, and fix trends over recent days' }),
      props: { days: { type: 'number', enum: [7, 14, 30], description: L({ zh: '趋势看几天，默认 14', en: 'Days of trend, default 14' }) } },
      run: async a => {
        const [health, stats, overview] = await Promise.all([api('GET', '/api/health'), api('GET', '/api/stats'), api('GET', `/api/overview?days=${Number(a.days) || 14}&tz=${tz()}`)])
        const { recent, ...rest } = stats.data ?? {}
        return { ok: health.ok && stats.ok && overview.ok, status: 200, data: { health: health.data, stats: rest, overview: overview.data } }
      }
    },
    {
      name: 'list_incidents', kind: 'read',
      description: L({ zh: '查事件列表，最新的在前', en: 'List incidents, newest first' }),
      props: {
        group: pick(['attention', 'active', 'review', 'done'], 'attention 要人处理、active 处理中、review 等合并、done 已了结；不填是全部', 'attention: needs a human; active: in progress; review: awaiting merge; done: finished. Omit for all'),
        q: str('按标题、报错搜索', 'Search titles and errors'),
        repo: str('仓库 id', 'Repository id'),
        service: str('服务名', 'Service name'),
        limit: num('最多几条，默认 20，最多 50', 'How many, default 20, at most 50')
      },
      run: a => {
        const p = new URLSearchParams({ paged: '1', limit: String(Math.min(50, Number(a.limit) || 20)) })
        for (const k of ['group', 'q', 'repo', 'service']) if (typeof a[k] === 'string' && a[k]) p.set(k, a[k])
        return api('GET', `/api/incidents?${p}`)
      },
      view: d => ({ total: d.total, counts: d.counts, items: (d.items ?? []).map((i: any) => ({ id: i.id, kind: i.kind, title: i.title, service: i.service, repo_id: i.repo_id, status: i.status, stage: i.stage, event_count: i.event_count, pr_url: i.pr_url, ...(i.issue_url ? { issue_url: i.issue_url } : {}), ...(i.ticket ? { ticket: i.ticket } : {}), last_run: i.run, updated_at: i.updated_at })) })
    },
    {
      name: 'get_incident', kind: 'read',
      description: L({ zh: '事件详情：报错原文、分诊判断、每次修复的结果（改动、验证输出、审查结论）、活动记录、待回答的提问', en: 'Incident details: error text, triage decision, each fix run (diff, check output, review verdict), activity, and any open question' }),
      props: incId, required: ['id'],
      run: a => api('GET', `/api/incidents/${enc(a.id)}`),
      view: d => ({
        incident: d.incident,
        repushable: d.repushable,
        question: d.question,
        ...(d.ticket ? { ticket: { ...d.ticket, clicks: (d.ticket.clicks ?? []).slice(0, 5) } } : {}),
        events: (d.events ?? []).slice(0, 3).map((e: any) => ({ ...e, payload: tailOf(e.payload, 2000) })),
        runs: (d.runs ?? []).map((r: any) => ({
          id: r.id, status: r.status, started_at: r.started_at, finished_at: r.finished_at, cost: r.cost, error: tailOf(r.error, 800),
          diff: tailOf(r.diff, 3000), test_output: tailOf(r.test_output, 1500), review: tailOf(r.review, 1500), repro: tailOf(r.repro, 800), attack: tailOf(r.attack, 800), log: tailOf(r.log, 1500)
        })),
        audit: (d.audit ?? []).slice(-30).map((x: any) => ({ kind: x.kind, detail: cut(String(x.detail ?? ''), 300), at: x.created_at }))
      })
    },
    {
      name: 'get_postmortem', kind: 'read',
      description: L({ zh: '按事件的记录生成复盘报告（Markdown）', en: 'Build a postmortem from the incident\'s records (Markdown)' }),
      props: incId, required: ['id'],
      run: a => api('GET', `/api/incidents/${enc(a.id)}/postmortem`)
    },
    {
      name: 'list_repos', kind: 'read',
      description: L({ zh: '列出仓库：配置、技能、环境变量名、修复规范数量、近 30 天统计', en: 'List repositories: settings, skills, environment variable names, rule counts, 30-day stats' }),
      run: () => api('GET', '/api/repos'),
      view: d => (Array.isArray(d) ? d : []).map((r: any) => ({
        ...r, skills: (r.skills ?? []).map((s: any) => ({ name: s.name, description: s.description })), tools: undefined,
        rules: { active: (r.rules ?? []).filter((x: any) => x.status === 'active').length, pending: (r.rules ?? []).filter((x: any) => x.status === 'pending').length }
      }))
    },
    {
      name: 'get_repo', kind: 'read',
      description: L({ zh: '仓库详情：全部配置、技能的说明和脚本、修复规范（含待确认的）、环境变量名', en: 'Repository details: all settings, skill docs and scripts, fix rules (including pending ones), environment variable names' }),
      props: id('仓库 id', 'Repository id'), required: ['id'],
      run: a => api('GET', `/api/repos/${enc(a.id)}`)
    },
    {
      name: 'list_sources', kind: 'read',
      description: L({ zh: '列出日志源：格式、关联仓库、是否启用、最近一次请求的结果和统计', en: 'List log sources: format, linked repository, enabled, last request result and stats' }),
      run: () => api('GET', '/api/sources')
    },
    {
      name: 'get_source', kind: 'read',
      description: L({ zh: '日志源详情和最近收到的 20 条日志', en: 'Log source details and the last 20 entries received' }),
      props: id('日志源 id', 'Log source id'), required: ['id'],
      run: a => api('GET', `/api/sources/${enc(a.id)}`),
      view: d => ({ ...d, events: (d.events ?? []).map((e: any) => ({ ...e, payload: tailOf(e.payload, 600) })) })
    },
    {
      name: 'get_settings', kind: 'read',
      description: L({ zh: '全局设置（密钥显示为 ***）', en: 'Global settings (secrets shown as ***)' }),
      run: () => api('GET', '/api/settings'),
      view: d => ({ settings: d, locked: [...LOCKED_SETTINGS], note: L({ zh: 'locked 里的设置只能用户自己在设置页改', en: 'Settings listed in locked can only be changed by the user on the settings page' }) })
    },
    {
      name: 'get_selftest', kind: 'read',
      description: L({ zh: '链路自检的进度和结果', en: 'Progress and result of the end-to-end self-test' }),
      run: () => api('GET', '/api/selftest')
    },

    // ---- 技能（和以前一样直接执行）
    {
      name: 'get_env_keys', kind: 'skill',
      description: L({ zh: '查看某仓库已配置的环境变量名', en: 'List the environment variable names configured on a repository' }),
      props: { repoId: str('仓库 id', 'Repository id') }, required: ['repoId'],
      run: a => api('GET', `/api/author/env?repoId=${enc(String(a.repoId ?? ''))}`)
    },
    {
      name: 'set_env', kind: 'skill',
      description: L({ zh: '给仓库设置一个环境变量（技能参数如 URL/key）', en: 'Set an environment variable on a repository (skill parameters such as a URL or key)' }),
      props: { repoId: str('仓库 id', 'Repository id'), key: str('变量名', 'Name'), value: str('值', 'Value') }, required: ['repoId', 'key', 'value'],
      run: a => api('POST', '/api/author/env', { repoId: a.repoId, key: a.key, value: a.value })
    },
    {
      name: 'register_skill', kind: 'skill',
      description: L({ zh: '注册一个技能（skill = 说明文档 doc + 脚本 script），同名的会被替换', en: 'Register a skill (skill = a doc + a script); one with the same name is replaced' }),
      props: {
        repoId: str('仓库 id', 'Repository id'), name: str('技能名，字母、数字、下划线', 'Skill name: letters, digits and underscores'),
        description: str('一句话说明，用于技能发现', 'One-sentence summary, used to discover the skill'),
        doc: str('Markdown 文档：用途、用法、参数、所需环境变量、示例', 'Markdown doc: purpose, usage, parameters, required environment variables, example'),
        script: str('Node ESM 脚本', 'Node ESM script')
      },
      required: ['repoId', 'name', 'description', 'doc', 'script'],
      run: a => api('POST', '/api/author/register', { repoId: a.repoId, name: a.name, description: a.description, doc: a.doc, script: a.script })
    },
    {
      name: 'test_skill', kind: 'skill',
      description: L({ zh: '用参数试跑某仓库的技能脚本，验证是否可用', en: 'Run a repository\'s skill script with arguments to check that it works' }),
      props: { repoId: str('仓库 id', 'Repository id'), name: str('技能名', 'Skill name'), arguments: { type: 'object', description: L({ zh: '传给脚本的 JSON 参数', en: 'JSON arguments for the script' }) } },
      required: ['repoId', 'name'],
      run: a => api('POST', '/api/author/test', { repoId: a.repoId, name: a.name, arguments: a.arguments ?? {} })
    },

    // ---- 改动：事件
    {
      name: 'create_task', kind: 'write',
      description: L({
        zh: '给仓库提一个需求（新功能、改进、改 bug 都行），交给修复流水线去做：AI 写代码和测试、跑验证、对抗测试和审查，最后开 PR 等用户合并，不会直推主分支。描述要写清楚要什么、验收标准，别人不看对话也能照着做',
        en: 'File a requirement against a repository (a feature, an improvement or a bug fix) for the fix pipeline to build: an AI writes the code and tests, runs the checks, adversarial tests and review, then opens a PR for the user to merge. It never pushes to the default branch. Write the description so someone who hasn\'t seen this conversation can do it: what is wanted and how to tell it\'s done'
      }),
      props: {
        repo_id: str('仓库 id', 'Repository id'),
        title: str(`一句话标题，最多 ${TASK_TITLE_MAX} 字`, `A one-line title, at most ${TASK_TITLE_MAX} characters`),
        description: str('完整描述：要做什么、为什么、验收标准、要注意的地方', 'The full description: what to do, why, how to tell it\'s done, and anything to watch out for')
      },
      required: ['repo_id', 'title', 'description'],
      prepare: a => {
        const repo = findRepo(a.repo_id)
        if (typeof repo === 'string') return repo
        const title = String(a.title ?? '').trim()
        const description = String(a.description ?? '').trim()
        if (!title) return L({ zh: '需求标题不能为空', en: 'The requirement needs a title' })
        if (title.length > TASK_TITLE_MAX) return L({ zh: `标题最多 ${TASK_TITLE_MAX} 字，细节写进描述`, en: `The title can be at most ${TASK_TITLE_MAX} characters; put details in the description` })
        if (description.length > TASK_DESCRIPTION_MAX) return L({ zh: `描述最多 ${TASK_DESCRIPTION_MAX} 字`, en: `The description can be at most ${TASK_DESCRIPTION_MAX} characters` })
        return {
          title: L({ zh: `给仓库${quote(repo.name)}提需求${quote(title)}`, en: `File requirement ${quote(title)} against repository ${quote(repo.name)}` }),
          details: [
            ...(description ? [cut(description, 1500)] : []),
            L({ zh: '确认后 AI 会去写代码，做完开 PR 等你合并', en: 'Once approved, an AI writes the code and opens a PR for you to merge' })
          ]
        }
      },
      run: a => api('POST', '/api/tasks', { repo_id: a.repo_id, title: a.title, description: a.description ?? '' }),
      linkAfter: d => d?.id ? `/incidents/${d.id}` : undefined
    },
    incidentWrite('fix_incident', '/fix', '修复事件：转人工、失败、跳过或已关闭的事件重新排队修复', 'Fix an incident: queue an escalated, failed, skipped or closed incident for fixing'),
    {
      name: 'repush_incident', kind: 'write',
      description: L({
        zh: '改动已经提交、只是推送或开 PR 失败的事件（get_incident 里 repushable 为 true），只重做推送，不重新修复。这种事件不要用 fix_incident，那会丢掉已经做好的改动从头再修',
        en: 'For an incident whose change is committed but whose push or PR failed (repushable is true in get_incident): redo only the push, without fixing again. Don\'t use fix_incident for these; it throws away the finished change and starts over'
      }),
      props: incId, required: ['id'],
      prepare: a => {
        const inc = findIncident(a.id)
        if (typeof inc === 'string') return inc
        if (!canRepush(inc)) return L({ zh: '这个事件没有可以重新推送的提交', en: 'This incident has no commit to push again' })
        return { title: L({ zh: `重新推送事件${quote(inc.title)}已经做好的改动`, en: `Push the finished change for incident ${quote(inc.title)} again` }), link: `/incidents/${inc.id}` }
      },
      run: a => api('POST', `/api/incidents/${enc(a.id)}/repush`)
    },
    incidentWrite('approve_incident', '/approve', '批准等审批的事件（状态 pending）：GitHub Issue 批准后进入分诊和修复，工单批准后开始修复；不批准就用 skip_incident，工单用 press_ticket_button 回复', 'Approve an incident that is awaiting approval (status pending): a GitHub issue goes on to triage and fixing, a ticket goes straight to fixing. To reject it, use skip_incident, or answer a ticket with press_ticket_button'),
    incidentWrite('skip_incident', '/skip', '跳过事件，不修复。工单跳过后不会通知业务系统，要回复用 press_ticket_button', 'Skip an incident without fixing it. Skipping a ticket doesn\'t notify the business system; to answer it, use press_ticket_button'),
    incidentWrite('resolve_incident', '/resolve', '把事件标为已解决。工单不会通知业务系统，要回复用 press_ticket_button', 'Mark an incident as resolved. This doesn\'t notify the business system about a ticket; to answer it, use press_ticket_button'),
    {
      name: 'press_ticket_button', kind: 'write',
      description: L({
        zh: '回复工单：点一个按钮，把结果和说明回调给提单的业务系统。能点哪些按钮、AI 之前选了什么，在 get_incident 的 ticket 里',
        en: 'Answer a ticket: press a button to send the result and an explanation back to the business system that filed it. The available buttons and what the AI chose earlier are under ticket in get_incident'
      }),
      props: { ...incId, button: str('按钮标识', 'Button id'), text: str('写给提单人的说明，不要写内部信息', 'Explanation for the person who filed the ticket; leave out internal information') }, required: ['id', 'button'],
      prepare: a => {
        const inc = findIncident(a.id)
        if (typeof inc === 'string') return inc
        const ticket = ticketForIncident(inc.id)
        if (!ticket) return L({ zh: '这个事件不是工单，没有按钮可以点', en: 'This incident isn\'t a ticket, so there\'s no button to press' })
        if ([...ACTIVE_STATUSES, 'triaging'].includes(inc.status)) return busyText(inc)
        const buttons = ticketButtons(ticket)
        const b = buttons.find(x => x.id === a.button)
        if (!b) return L({ zh: `没有按钮 ${String(a.button)}，可以点的有：${buttons.map(x => `${x.id}（${x.name}）`).join('、')}`, en: `No button ${String(a.button)}. Available: ${buttons.map(x => `${x.id} (${x.name})`).join(', ')}` })
        return {
          title: L({ zh: `回复工单${quote(ticket.external_id)}：${b.name}`, en: `Answer ticket ${quote(ticket.external_id)}: ${b.name}` }),
          details: [L({ zh: '会立即回调业务系统', en: 'The business system is called right away' }), ...(a.text ? [cut(String(a.text), 1500)] : [])], link: `/incidents/${inc.id}`
        }
      },
      run: a => api('POST', `/api/incidents/${enc(a.id)}/button`, { button: a.button, text: a.text ?? '' })
    },
    incidentWrite('delete_incident', '', '删除事件和它的全部记录', 'Delete an incident and all its records', true),
    {
      name: 'answer_question', kind: 'write',
      description: L({ zh: '回答修复中途 AI 提的问题（事件状态为 waiting），修复会按回答继续', en: 'Answer the question the fixing AI asked (incident status waiting); the fix continues with the answer' }),
      props: { ...incId, answer: str('回答，最好是提问里给的某个选项的原文', 'The answer, ideally one of the offered options verbatim') }, required: ['id', 'answer'],
      prepare: a => {
        const inc = findIncident(a.id)
        if (typeof inc === 'string') return inc
        const q = getQuestion(inc.id)
        if (inc.status !== 'waiting' || !q) return L({ zh: '这个事件现在没有待回答的问题', en: 'This incident has no open question' })
        if (!String(a.answer ?? '').trim()) return L({ zh: '回答不能为空', en: 'The answer can\'t be empty' })
        return { title: L({ zh: `回答事件${quote(inc.title)}的提问`, en: `Answer the question on incident ${quote(inc.title)}` }), details: [cut(q.question, 300), L({ zh: `回答：${cut(String(a.answer), 300)}`, en: `Answer: ${cut(String(a.answer), 300)}` })], link: `/incidents/${inc.id}` }
      },
      run: a => api('POST', `/api/incidents/${enc(a.id)}/answer`, { answer: a.answer })
    },

    // ---- 改动：仓库
    {
      name: 'create_repo', kind: 'write',
      description: L({ zh: '新建仓库', en: 'Add a repository' }),
      props: repoSchema(), required: ['name', 'url'],
      prepare: a => {
        if (!String(a.name ?? '').trim() || !String(a.url ?? '').trim()) return L({ zh: 'name 和 url 必填', en: 'name and url are required' })
        const f = repoFields(a)
        return { title: L({ zh: `新建仓库${quote(String(a.name))}`, en: `Add repository ${quote(String(a.name))}` }), details: Object.entries(f).map(([k, v]) => k === 'token' ? secretChange(k, v) : `${k}: ${show(v)}`) }
      },
      run: a => api('POST', '/api/repos', repoFields(a)),
      linkAfter: d => d?.id ? `/repos/${d.id}` : undefined
    },
    {
      name: 'update_repo', kind: 'write',
      description: L({ zh: '修改仓库配置，只传要改的字段。技能用 register_skill，环境变量用 set_env，修复规范用规范相关的工具', en: 'Change repository settings; pass only the fields to change. Use register_skill for skills, set_env for environment variables, and the rule tools for fix rules' }),
      props: { ...id('仓库 id', 'Repository id'), ...repoSchema(), enabled: bool('是否启用', 'Enabled') }, required: ['id'],
      prepare: a => {
        const r = findRepo(a.id)
        if (typeof r === 'string') return r
        const next: Record<string, unknown> = { ...repoFields(a), ...(a.enabled !== undefined ? { enabled: a.enabled ? 1 : 0 } : {}) }
        const changed = Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((r as any)[k]))
        if (!changed.length) return L({ zh: '没有和现在不一样的地方，不用改', en: 'Nothing differs from the current settings' })
        return { title: L({ zh: `修改仓库${quote(r.name)}`, en: `Change repository ${quote(r.name)}` }), details: changed.map(([k, v]) => k === 'token' ? secretChange(k, v) : change(k, (r as any)[k], v)), link: `/repos/${r.id}` }
      },
      run: a => api('PUT', `/api/repos/${enc(a.id)}`, { ...repoFields(a), ...(a.enabled !== undefined ? { enabled: a.enabled ? 1 : 0 } : {}) })
    },
    {
      name: 'delete_repo', kind: 'write', danger: true,
      description: L({ zh: '删除仓库（技能、规范、环境变量一并删除）', en: 'Delete a repository (with its skills, rules and environment variables)' }),
      props: id('仓库 id', 'Repository id'), required: ['id'],
      prepare: a => {
        const r = findRepo(a.id)
        return typeof r === 'string' ? r : { title: L({ zh: `删除仓库${quote(r.name)}`, en: `Delete repository ${quote(r.name)}` }), details: [L({ zh: `技能 ${r.skills.length} 个、规范 ${r.rules.length} 条、环境变量 ${Object.keys(r.env).length} 个一并删除`, en: `Also deletes ${r.skills.length} skills, ${r.rules.length} rules and ${Object.keys(r.env).length} environment variables` })] }
      },
      run: a => api('DELETE', `/api/repos/${enc(a.id)}`)
    },
    {
      name: 'reset_repo_cooldown', kind: 'write',
      description: L({ zh: '提前结束仓库的冷却（连续失败 2 次后冷却 30 分钟，期间新事件转人工）', en: 'End a repository\'s cooldown early (after 2 failures in a row it cools down for 30 minutes and new incidents are escalated)' }),
      props: id('仓库 id', 'Repository id'), required: ['id'],
      prepare: a => {
        const r = findRepo(a.id)
        return typeof r === 'string' ? r : { title: L({ zh: `提前结束仓库${quote(r.name)}的冷却`, en: `End the cooldown of repository ${quote(r.name)}` }), link: `/repos/${r.id}` }
      },
      run: a => api('POST', `/api/repos/${enc(a.id)}/cooldown/reset`)
    },
    {
      name: 'add_rule', kind: 'write',
      description: L({ zh: '给仓库加一条修复规范（写进以后每次修复的提示词），直接生效', en: 'Add a fix rule to a repository (included in every later fix prompt); takes effect immediately' }),
      props: { repoId: str('仓库 id', 'Repository id'), text: str('规范内容', 'The rule'), why: str('为什么', 'Why') }, required: ['repoId', 'text'],
      prepare: a => {
        const r = findRepo(a.repoId)
        if (typeof r === 'string') return r
        if (!String(a.text ?? '').trim()) return L({ zh: '规范内容必填', en: 'The rule text is required' })
        return { title: L({ zh: `给仓库${quote(r.name)}加一条修复规范`, en: `Add a fix rule to repository ${quote(r.name)}` }), details: [cut(String(a.text), 300), ...(a.why ? [L({ zh: `原因：${cut(String(a.why), 300)}`, en: `Why: ${cut(String(a.why), 300)}` })] : [])], link: `/repos/${r.id}` }
      },
      run: a => api('POST', `/api/repos/${enc(a.repoId)}/rules`, { text: a.text, why: a.why ?? '' })
    },
    {
      name: 'update_rule', kind: 'write',
      description: L({ zh: '修改修复规范；status 设为 active 即确认一条待确认的规范', en: 'Change a fix rule; set status to active to approve a pending rule' }),
      props: { repoId: str('仓库 id', 'Repository id'), ruleId: str('规范 id', 'Rule id'), text: str('新内容', 'New text'), why: str('新原因', 'New reason'), status: pick(['active', 'pending'], 'active 生效、pending 待确认', 'active or pending') },
      required: ['repoId', 'ruleId'],
      prepare: a => {
        const r = findRepo(a.repoId)
        if (typeof r === 'string') return r
        const rule = r.rules.find(x => x.id === a.ruleId)
        if (!rule) return L({ zh: `规范 ${String(a.ruleId)} 不存在`, en: `Rule ${String(a.ruleId)} doesn't exist` })
        const changed = (['text', 'why', 'status'] as const).filter(k => a[k] !== undefined && a[k] !== rule[k])
        if (!changed.length) return L({ zh: '没有和现在不一样的地方，不用改', en: 'Nothing differs from the current rule' })
        const approve = changed.length === 1 && changed[0] === 'status' && a.status === 'active'
        return {
          title: approve ? L({ zh: `确认仓库${quote(r.name)}的一条规范`, en: `Approve a rule on repository ${quote(r.name)}` }) : L({ zh: `修改仓库${quote(r.name)}的一条规范`, en: `Change a rule on repository ${quote(r.name)}` }),
          details: approve ? [cut(rule.text, 300)] : changed.map(k => change(k, rule[k], a[k])), link: `/repos/${r.id}`
        }
      },
      run: a => api('PUT', `/api/repos/${enc(a.repoId)}/rules/${enc(a.ruleId)}`, Object.fromEntries(['text', 'why', 'status'].filter(k => a[k] !== undefined).map(k => [k, a[k]])))
    },
    {
      name: 'delete_rule', kind: 'write',
      description: L({ zh: '删除一条修复规范', en: 'Delete a fix rule' }),
      props: { repoId: str('仓库 id', 'Repository id'), ruleId: str('规范 id', 'Rule id') }, required: ['repoId', 'ruleId'],
      prepare: a => {
        const r = findRepo(a.repoId)
        if (typeof r === 'string') return r
        const rule = r.rules.find(x => x.id === a.ruleId)
        return rule ? { title: L({ zh: `删除仓库${quote(r.name)}的一条规范`, en: `Delete a rule on repository ${quote(r.name)}` }), details: [cut(rule.text, 300)], link: `/repos/${r.id}` } : L({ zh: `规范 ${String(a.ruleId)} 不存在`, en: `Rule ${String(a.ruleId)} doesn't exist` })
      },
      run: a => api('DELETE', `/api/repos/${enc(a.repoId)}/rules/${enc(a.ruleId)}`)
    },

    // ---- 改动：日志源
    {
      name: 'create_source', kind: 'write',
      description: L({ zh: '新建日志源。接入地址含令牌，不会给你，让用户到日志源页面复制', en: 'Add a log source. Its URL contains a token and isn\'t shown to you; tell the user to copy it from the log source page' }),
      props: sourceSchema(), required: ['name'],
      prepare: a => {
        if (!String(a.name ?? '').trim()) return L({ zh: 'name 必填', en: 'name is required' })
        if (a.repo_id && typeof findRepo(a.repo_id) === 'string') return findRepo(a.repo_id) as string
        return { title: L({ zh: `新建日志源${quote(String(a.name))}`, en: `Add log source ${quote(String(a.name))}` }), details: SOURCE_KEYS.filter(k => a[k] !== undefined).map(k => k === 'secret' ? secretChange(k, a[k]) : `${k}: ${show(a[k])}`) }
      },
      run: a => api('POST', '/api/sources', Object.fromEntries(SOURCE_KEYS.filter(k => a[k] !== undefined).map(k => [k, a[k]]))),
      linkAfter: d => d?.id ? `/sources/${d.id}` : undefined
    },
    {
      name: 'update_source', kind: 'write',
      description: L({ zh: '修改日志源，只传要改的字段', en: 'Change a log source; pass only the fields to change' }),
      props: { ...id('日志源 id', 'Log source id'), ...sourceSchema(), enabled: bool('是否启用', 'Enabled') }, required: ['id'],
      prepare: a => {
        const s = findSource(a.id)
        if (typeof s === 'string') return s
        if (a.repo_id && typeof findRepo(a.repo_id) === 'string') return findRepo(a.repo_id) as string
        const next: Record<string, unknown> = Object.fromEntries([...SOURCE_KEYS, 'enabled'].filter(k => a[k] !== undefined).map(k => [k, k === 'enabled' ? (a[k] ? 1 : 0) : a[k]]))
        const changed = Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((s as any)[k] ?? (k === 'repo_id' ? '' : undefined)))
        if (!changed.length) return L({ zh: '没有和现在不一样的地方，不用改', en: 'Nothing differs from the current settings' })
        return { title: L({ zh: `修改日志源${quote(s.name)}`, en: `Change log source ${quote(s.name)}` }), details: changed.map(([k, v]) => k === 'secret' ? secretChange(k, v) : change(k, (s as any)[k], v)), link: `/sources/${s.id}` }
      },
      run: a => api('PUT', `/api/sources/${enc(a.id)}`, Object.fromEntries([...SOURCE_KEYS, 'enabled'].filter(k => a[k] !== undefined).map(k => [k, a[k]])))
    },
    {
      name: 'rotate_source_token', kind: 'write', danger: true,
      description: L({ zh: '更换日志源的接入地址，旧地址立即失效，发送端要改成新地址', en: 'Replace a log source\'s URL. The old URL stops working at once, and senders must switch to the new one' }),
      props: id('日志源 id', 'Log source id'), required: ['id'],
      prepare: a => {
        const s = findSource(a.id)
        return typeof s === 'string' ? s : { title: L({ zh: `更换日志源${quote(s.name)}的接入地址`, en: `Replace the URL of log source ${quote(s.name)}` }), details: [L({ zh: '旧地址立即失效，正在用它发日志的服务要改成新地址', en: 'The old URL stops working at once; services sending to it must switch to the new one' })], link: `/sources/${s.id}` }
      },
      run: a => api('POST', `/api/sources/${enc(a.id)}/rotate`)
    },
    {
      name: 'delete_source', kind: 'write', danger: true,
      description: L({ zh: '删除日志源，它的接入地址随即失效', en: 'Delete a log source; its URL stops working' }),
      props: id('日志源 id', 'Log source id'), required: ['id'],
      prepare: a => {
        const s = findSource(a.id)
        return typeof s === 'string' ? s : { title: L({ zh: `删除日志源${quote(s.name)}`, en: `Delete log source ${quote(s.name)}` }), details: [L({ zh: '接入地址随即失效', en: 'Its URL stops working' })] }
      },
      run: a => api('DELETE', `/api/sources/${enc(a.id)}`)
    },

    // ---- 改动：设置和其他
    {
      name: 'update_settings', kind: 'write',
      description: L({ zh: '修改全局设置，values 里只放要改的键。kill_switch 设为 1 暂停整条流水线、0 恢复。AI 助手自己的权限设置不能改', en: 'Change global settings; put only the keys to change in values. kill_switch 1 pauses the whole pipeline, 0 resumes it. The assistant\'s own permission settings can\'t be changed' }),
      props: { values: obj('要改的设置：键 → 新值（字符串）', 'Settings to change: key → new value (string)') }, required: ['values'],
      prepare: a => {
        const values = a.values && typeof a.values === 'object' ? a.values as Record<string, unknown> : {}
        const cur = allSettings()
        const bad = Object.keys(values).filter(k => !(k in SETTING_DEFAULTS))
        if (bad.length) return L({ zh: `没有这些设置：${bad.join(', ')}`, en: `Unknown settings: ${bad.join(', ')}` })
        const locked = Object.keys(values).filter(k => LOCKED_SETTINGS.has(k))
        if (locked.length) return L({ zh: `${locked.join(', ')} 只能用户自己在设置页改`, en: `${locked.join(', ')} can only be changed by the user on the settings page` })
        const changed = Object.entries(values).map(([k, v]) => [k, String(v ?? '')] as const).filter(([k, v]) => v !== '***' && v !== (cur[k] ?? ''))
        if (!changed.length) return L({ zh: '没有和现在不一样的地方，不用改', en: 'Nothing differs from the current settings' })
        return { title: L({ zh: '修改设置', en: 'Change settings' }), details: changed.map(([k, v]) => SECRET_KEYS.has(k) ? secretChange(k, v) : change(k, cur[k], v)), link: '/settings' }
      },
      run: a => api('PUT', '/api/settings', Object.fromEntries(Object.entries(a.values ?? {}).map(([k, v]) => [k, String(v ?? '')]))),
      view: () => ({ ok: true })
    },
    {
      name: 'run_selftest', kind: 'write',
      description: L({ zh: '运行链路自检：生成一个带 bug 的演示项目，发一条模拟报错，走一遍真实的修复流水线（会花模型费用）', en: 'Run the end-to-end self-test: create a demo project with a bug, send a simulated error and run the real fix pipeline (costs model usage)' }),
      prepare: () => ({ title: L({ zh: '运行链路自检', en: 'Run the end-to-end self-test' }), details: [L({ zh: '走一遍真实的修复流水线，会花模型费用', en: 'Runs the real fix pipeline and costs model usage' })] }),
      run: () => api('POST', '/api/selftest')
    },
    {
      name: 'test_notify', kind: 'write',
      description: L({ zh: '按已保存的设置往一个通知渠道发一条测试消息', en: 'Send a test message to a notification channel using the saved settings' }),
      props: { channel: pick(['feishu', 'dingtalk', 'wecom', 'slack', 'discord'], '渠道', 'Channel') }, required: ['channel'],
      prepare: a => ({ title: L({ zh: `往 ${String(a.channel)} 发一条测试通知`, en: `Send a test notification to ${String(a.channel)}` }) }),
      run: async a => {
        const r = await api('POST', '/api/notify/test', { channel: a.channel })
        // 发送失败时接口仍是 200，结果在 ok 里
        return { ...r, ok: r.ok && r.data?.ok !== false, data: r.data?.ok === false ? { error: r.data.error } : r.data }
      }
    }
  ]
}

// mcp-author 列工具时用
export function toolList(): { name: string; description: string; inputSchema: Schema }[] {
  return tools().map(t => ({
    name: t.name,
    description: t.kind === 'write' ? `${t.description}${L({ zh: '（改动，可能要用户确认）', en: ' (a change; may need the user\'s approval)' })}` : t.description,
    inputSchema: { type: 'object', properties: t.props ?? {}, required: t.required ?? [] }
  }))
}

// created：新建出来的东西的 id，记活动用
interface Outcome { ok: boolean; text: string; brief: string; link?: string; created?: string }

async function execute(t: Tool, args: Record<string, unknown>): Promise<Outcome> {
  let r: Res
  try {
    r = await t.run(args)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, text: msg, brief: msg }
  }
  const error = r.ok ? '' : String(r.data?.error ?? `HTTP ${r.status}`)
  return {
    ok: r.ok,
    text: r.ok ? toText(t.view ? t.view(r.data) : r.data) : error,
    brief: r.ok ? L({ zh: '已完成', en: 'Done' }) : error,
    link: r.ok ? t.linkAfter?.(r.data) : undefined,
    created: r.ok && typeof r.data?.id === 'string' ? r.data.id : undefined
  }
}

// 事件相关的操作记到事件的活动里，看得出是经助手做的
function auditAction(t: Tool, args: Record<string, unknown>, title: string, confirmed: boolean, created?: string): void {
  if (['fix_incident', 'approve_incident', 'repush_incident', 'skip_incident', 'resolve_incident', 'answer_question', 'press_ticket_button'].includes(t.name) && typeof args.id === 'string') {
    audit(args.id, 'assistant', { note: title, confirmed })
  }
  if (t.name === 'create_task' && created) audit(created, 'assistant', { note: title, confirmed })
}

// 只有一个对话在回复时就是它；Claude Code 会带上对话 id，OpenCode 的工具进程是共用的，带不了
function chatFor(hint: string | undefined): string {
  if (hint && isChatRunning(hint)) return hint
  const all = runningChats()
  return all.length === 1 ? all[0] : ''
}

export async function callTool(name: string, args: Record<string, unknown>, chatHint?: string): Promise<{ ok: boolean; text: string }> {
  const t = tools().find(x => x.name === name)
  if (!t) return { ok: false, text: L({ zh: `没有工具 ${name}`, en: `No tool named ${name}` }) }
  if (t.kind !== 'write') {
    const r = await execute(t, args)
    return { ok: r.ok, text: r.text }
  }
  const chat = chatFor(chatHint)
  if (!chat) return { ok: false, text: L({ zh: '有好几个对话在同时回复，分不清是哪个发起的改动，没有执行。请用户等其他对话回复完再试。', en: 'Several conversations are replying at once, so it\'s unclear which one asked for this change. Nothing was done. Ask the user to try again once the others finish.' }) }
  const prep = t.prepare ? t.prepare(args) : { title: t.name }
  if (typeof prep === 'string') return { ok: false, text: prep }
  const part: ActionPart = { type: 'action', id: uid('act'), tool: t.name, args, title: prep.title, details: prep.details, danger: t.danger, link: prep.link, status: 'pending' }

  // 对话可能刚好停了：卡片放不进去就不能说「已请用户确认」
  const gone = { ok: false, text: L({ zh: '对话已经结束，没有执行', en: 'The conversation has ended. Nothing was done.' }) }
  if (getSetting('assistant_confirm') !== '0') {
    if (!pushChatEvent(chat, part)) return gone
    return {
      ok: true,
      text: L({
        zh: `已请用户确认：${prep.title}。还没有执行。现在用一两句话说明要做什么、为什么；互不依赖的其他改动可以一并提出，依赖这一步结果的等拿到结果再做。说明完就结束这次回复，用户处理后你会收到「[操作结果]」。`,
        en: `Asked the user to approve: ${prep.title}. It hasn't run yet. Now say in a sentence or two what you want to do and why. You may propose other independent changes too; anything that depends on this one waits for its result. Then end your reply. You'll get an "[Action results]" message once the user decides.`
      })
    }
  }
  // 不用确认：直接执行，对话里照样留一张卡片
  if (!pushChatEvent(chat, { ...part, status: 'running' })) return gone
  const r = await execute(t, args)
  pushChatEvent(chat, { ...part, status: r.ok ? 'done' : 'failed', result: r.brief, link: r.link ?? part.link, reported: true })
  if (r.ok) auditAction(t, args, part.title, false, r.created)
  return { ok: r.ok, text: r.text }
}

// ---- 用户在对话里确认或拒绝

function findAction(messages: any[], actionId: string): ActionPart | null {
  for (const m of messages) for (const p of m.parts ?? []) if (p.type === 'action' && p.id === actionId) return p
  return null
}

// 每次都重新读会话再改：执行期间用户可能发了新消息
function patchActions(chatId: string, ids: string[], patch: Partial<ActionPart>): void {
  const s = getChatSession(chatId)
  if (!s) return
  updateChatSession(chatId, {
    messages: s.messages.map(m => (m.parts ?? []).some((p: any) => p.type === 'action' && ids.includes(p.id))
      ? { ...m, parts: m.parts.map((p: any) => p.type === 'action' && ids.includes(p.id) ? { ...p, ...patch } : p) }
      : m)
  })
}

const deciding = new Set<string>()

export async function decideAction(chatId: string, actionId: string, approve: boolean): Promise<{ ok: true } | { error: string; status: 404 | 409 }> {
  const s = getChatSession(chatId)
  if (!s) return { error: 'not found', status: 404 }
  const part = findAction(s.messages, actionId)
  if (!part) return { error: '操作不存在', status: 404 }
  if (part.status !== 'pending' || deciding.has(actionId)) return { error: '这个操作已经处理过了', status: 409 }
  if (isChatRunning(chatId)) return { error: '等这条回复结束再处理', status: 409 }
  deciding.add(actionId)
  try {
    if (!approve) {
      patchActions(chatId, [actionId], { status: 'rejected' })
    } else {
      patchActions(chatId, [actionId], { status: 'running' })
      const t = tools().find(x => x.name === part.tool)
      const r: Outcome = t ? await execute(t, part.args) : { ok: false, text: '', brief: L({ zh: '这个操作已经不支持了', en: 'This action is no longer supported' }) }
      patchActions(chatId, [actionId], { status: r.ok ? 'done' : 'failed', result: r.brief, output: r.text, ...(r.link ? { link: r.link } : {}) })
      if (r.ok && t) auditAction(t, part.args, part.title, true, r.created)
    }
    continueAfter(chatId, actionId)
    return { ok: true }
  } finally {
    deciding.delete(actionId)
  }
}

// 同一条回复里的操作都处理完了，有执行过的，就把结果交回给 AI 接着做；全拒绝了就等用户说下一步
function continueAfter(chatId: string, actionId: string): void {
  const s = getChatSession(chatId)
  if (!s || isChatRunning(chatId)) return
  const msg = s.messages.find(m => (m.parts ?? []).some((p: any) => p.type === 'action' && p.id === actionId))
  const actions = (msg?.parts ?? []).filter((p: any) => p.type === 'action') as ActionPart[]
  if (actions.some(p => p.status === 'pending' || p.status === 'running')) return
  const fresh = actions.filter(p => !p.reported)
  if (!fresh.some(p => p.status === 'done' || p.status === 'failed')) return
  patchActions(chatId, fresh.map(p => p.id), { reported: true })
  startChat(chatId, actionReport(fresh, true), undefined, { actionResult: true })
}
