import { t, tServer } from '@/i18n'
export type ForgeKind = 'github' | 'gitlab' | 'gitea'

export interface Repo {
  id: string; name: string; url: string; forge: ForgeKind | ''; token: string; default_branch: string
  services: string[]; test_cmd: string; lint_cmd: string; build_cmd: string
  policy: 'notify' | 'pr' | 'direct'; deny_paths: string[]
  tools: { name: string; type: string; description: string; config: Record<string, any> }[]
  skills: { name: string; description: string; doc: string; script: string }[]
  rules: RepoRule[]
  env: Record<string, string>
  sandbox: RepoSandbox
  max_daily_fixes: number; enabled: number; consecutive_fails: number
  last_failed_at: string | null; created_at: string
}

// 沙箱里用什么镜像、怎么装依赖、给多少资源；image 为空时自动选
export interface RepoSandbox { image: string; setup: string; memory: number; cpus: number; hosts: string[] }
export interface SandboxStatus { on: boolean; docker: string; problems: string[]; warnings: string[] }
// 在默认分支上试装依赖、试跑验证命令；结果只记在内存里
export interface EnvTest { running: boolean; ok: boolean | null; image: string; log: string[]; started_at: string }

export interface RepoStats { incidents_30d: number; fixed_30d: number; attention: number; last_incident_at: string | null }
// 接口返回的仓库带近期统计；冷却中时 cooling_until 是结束时间
export interface RepoView extends Repo { stats: RepoStats; cooling_until: string | null }
export type Skill = Repo['skills'][number]

export interface RepoRule {
  id: string; text: string; why: string; status: 'pending' | 'active'
  incident_id: string; pr_url: string; created_at: string
}

export type SourceKind = 'generic' | 'sentry' | 'alertmanager' | 'otlp' | 'github' | 'ticket'

export interface Source {
  id: string; name: string; kind: SourceKind; token: string; secret: string
  mapping: Record<string, string>; repo_id: string | null; enabled: number; created_at: string
}

// 最近一次打到接入地址的请求（服务端只记在内存里，重启后清空）
export interface SourceRequest { at: string; ok: boolean; status: number; note: string; created: number; merged: number }
export interface SourceView extends Source {
  stats: { last_at: string | null; events_24h: number }
  last_request: SourceRequest | null
}
export interface SourceEvent {
  id: string; incident_id: string; service: string; level: string; message: string; received_at: string
  incident_title: string | null; incident_status: string | null; ticket_state: TicketState | null
}
export interface SourceDetail extends SourceView { events: SourceEvent[] }

// 工单日志源上配的按钮：处理到头时 AI 从里面选一个，回调通知业务系统
export interface TicketButton { id: string; name: string; hint: string; merged: boolean; confirm: boolean }

// picking：AI 正在选；choose：AI 没选出来，等人选；confirm：AI 选好了，等人确认；undelivered：回调没送达；
// linked：和之前的事件重复，等那边有结果再回复
export type TicketState = '' | 'picking' | 'choose' | 'confirm' | 'undelivered' | 'linked'

// 点下的一次按钮，也是发给业务系统的一次回调
export interface TicketClick {
  id: string; button: string; name: string; text: string; actor: 'ai' | 'human'
  status: 'sending' | 'delivered' | 'failed' | 'canceled'
  attempts: number; next_at: string; error: string; created_at: string; delivered_at: string | null
  // 这一轮点的；工单重新发来之后，之前的只作记录
  current: boolean
}

export interface TicketView {
  external_id: string; url: string; title: string; content: string
  // 业务系统带来的其他字段，JSON 文本
  extra: string
  round: number; state: TicketState
  pick: { button: string; text: string; why: string } | null
  // 这张工单能点的按钮；日志源删掉后为空
  buttons: TicketButton[]
  merged: boolean
  source: { id: string; name: string; callback: boolean } | null
  clicks: TicketClick[]
}

export interface Decision {
  action: string; confidence: number; severity: string
  suspected_files: string[]; hypothesis: string; reason: string
  // 和之前的哪个事件是同一个问题
  duplicate_of?: string
}

export interface Incident {
  id: string; fingerprint: string; service: string; repo_id: string | null
  // error：线上报错；task：人或 AI 助手提的需求，description 是需求原文
  title: string; kind: 'error' | 'task'; description: string
  status: string; severity: string; decision: Decision | null
  event_count: number; pr_url: string; branch: string
  // 来自 GitHub Issue 的事件：Issue 的网页地址
  issue_url: string
  created_at: string; updated_at: string
}

export interface Run {
  id: string; incident_id: string; status: string; worktree: string; session_id: string
  diff: string; test_output: string; log: string; cost: number; tokens: number
  error: string; review: string; repro: string; attack: string; started_at: string; finished_at: string | null
}

export interface EventRow {
  id: string; service: string; level: string; message: string; payload: string; received_at: string
}

export interface AuditRow { id: string; kind: string; detail: string; created_at: string }

export interface Stats {
  statusCounts: Record<string, number>
  attention: number
  eventsToday: number
  costToday: number
  recent: Incident[]
}

export interface Selftest {
  running: boolean; ok: boolean | null; incidentId: string; startedAt: string
  steps: { key: string; label: string; state: 'pending' | 'running' | 'ok' | 'warn' | 'fail'; detail: string; ms: number }[]
}

export const SELFTEST_REPO_ID = 'repo_selftest'

export interface UpgradeInfo {
  current: string; latest: string; available: boolean
  mode: string; restart: 'exit' | 'respawn' | null; reason: string; command: string
  running: boolean; error: string
}

export interface TelemetryInfo {
  // 空：还没表态，按开启算。blocked：设了 DO_NOT_TRACK。noticed：控制台显示过告知
  choice: '' | 'on' | 'off'; blocked: boolean; noticed: boolean
  sample: Record<string, string | number>
}

export type EngineName = 'opencode' | 'claude'
// managed：在用的是 healloop 装的那份时，它的版本号，path 是它的位置
export interface EngineInstallInfo { installed: boolean; managed: string; path: string; installing: boolean; error: string }

export interface Health {
  version: string
  git: string
  engine: { name: EngineName; running: boolean; port: number; log: string; version?: string; needsLogin?: boolean }
  engines: Record<EngineName, EngineInstallInfo>
  decisionProvider: 'engine' | 'llm' | 'jev'
  llmConfigured: boolean
  killSwitch: boolean
}

export interface AuthInfo { setup: boolean; container: boolean }
export interface AccessInfo { host: string; port: number; container: boolean }

export type IncidentGroup = 'attention' | 'active' | 'review' | 'done' | 'all'

export interface IncidentListItem extends Incident {
  run: { status: string; repro: string; attack: string; review: '' | 'pass' | 'fail' | 'error' } | null
  stage: string
  direct: boolean
  // 来自工单日志源的：工单号、要不要人来点按钮、这一轮点过的按钮名
  ticket: { external_id: string; state: TicketState; clicked: string; delivered: boolean } | null
}

export interface IncidentPage {
  items: IncidentListItem[]
  total: number
  counts: Record<IncidentGroup, number>
  services: string[]
}

export interface Question { question: string; options: string[] }

export interface DayOutcomes { date: string; fixed: number; active: number; attention: number; failed: number; skipped: number }

export interface PeriodStats { created: number; fixed: number; needFix: number; medianFixMs: number | null; cost: number }

export interface Overview {
  days: number
  series: DayOutcomes[]
  current: PeriodStats
  previous: PeriodStats | null
  // 预算按 UTC 日统计，和后端的限额口径一致
  today: { cost: number; budget: number }
  attention: { incident: IncidentListItem; reason: string }[]
  attentionTotal: number
  waiting: number
  active: { incident: IncidentListItem; since: string }[]
  running: number
  maxConcurrent: number
  // 最近交付的改动：at 是开出 PR 或推送的时间；landed 是进了主分支还是人工关闭的，还没有时为空
  recent: { incident: IncidentListItem; at: string; landed: Landing['kind'] | null; recurred: number }[]
  toMerge: number
  config: { repro: boolean; attack: boolean; review: boolean; mergeWebhook: boolean }
}

// 改动进了主分支（或者事件被人工关闭）的时间，以及从那之后同样的报错又来了几次
export interface Landing {
  // closed：人工关闭的，不知道改动有没有合并
  kind: 'merged' | 'direct' | 'closed'
  at: string; commit: string
  recurred: number; last_at: string; incident_id: string
}

export interface IncidentDetail {
  incident: Incident
  // 改动已经提交、只是推送失败，可以只重做推送
  repushable: boolean
  events: EventRow[]
  runs: Run[]
  audit: AuditRow[]
  landing: Landing | null
  live: Record<string, string[]>
  question: Question | null
  ticket: TicketView | null
}

export interface ClaudeAuth {
  loggedIn: boolean; method: string; email: string; plan: string
  expiresAt: string | null; envCredential: string; configDir: string
}

export interface ClaudeAuthInfo { auth: ClaudeAuth | null; authError: string; loginActive: boolean }

// AI 助手：回复由文字片段和工具调用组成，生成过程中同一个 id 的片段会被更新
export type ActionStatus = 'pending' | 'running' | 'done' | 'failed' | 'rejected' | 'expired'
// 助手请求的改动：pending 时显示确认按钮
export interface ActionPart {
  type: 'action'; id: string; tool: string; title: string; details?: string[]; danger?: boolean
  link?: string; status: ActionStatus; result?: string
}
export type ChatPart =
  | { type: 'text'; id: string; text: string }
  | { type: 'tool'; id: string; name?: string; detail?: string; output?: string; status: 'running' | 'done' | 'error' }
  | ActionPart
export interface ChatMessage {
  role: 'user' | 'assistant'
  // action_result：把改动结果交回给 AI 的消息，不是用户打的字
  kind?: 'action_result'
  text?: string
  // 发送时附带的页面上下文（事件、仓库）的标签
  context?: string
  ts?: string
  parts?: ChatPart[]
  status?: 'running' | 'done' | 'stopped' | 'error'
  error?: string
  tools?: string[] // 旧版本保存的消息
}
export interface ChatSessionMeta { id: string; title: string; count: number; updated_at: string }
export interface ChatSession { id: string; title: string; messages: ChatMessage[]; running: boolean; updated_at: string }

export async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    ...opts
  })
  if (res.status === 401) {
    window.dispatchEvent(new Event('ad-unauthorized'))
    // 登录接口密码错也是 401，要显示它带回来的原因，而不是笼统的「未登录」
    const j = await res.json().catch(() => ({})) as { error?: string }
    throw new Error(j.error ? tServer(j.error) : t('未登录'))
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({})) as { error?: string }
    // 后端报错是中文；英文界面对得上词典的就翻译
    throw new Error(j.error ? tServer(j.error) : `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

export const get = <T>(path: string) => req<T>(path)
export const post = <T>(path: string, body?: unknown) =>
  req<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) })
export const put = <T>(path: string, body?: unknown) =>
  req<T>(path, { method: 'PUT', body: JSON.stringify(body ?? {}) })
export const del = <T>(path: string) => req<T>(path, { method: 'DELETE' })

export const fmtTime = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}