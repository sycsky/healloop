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
  max_daily_fixes: number; enabled: number; consecutive_fails: number
  last_failed_at: string | null; created_at: string
}

export interface RepoStats { incidents_30d: number; fixed_30d: number; attention: number; last_incident_at: string | null }
// 接口返回的仓库带近期统计；冷却中时 cooling_until 是结束时间
export interface RepoView extends Repo { stats: RepoStats; cooling_until: string | null }
export type Skill = Repo['skills'][number]

export interface RepoRule {
  id: string; text: string; why: string; status: 'pending' | 'active'
  incident_id: string; pr_url: string; created_at: string
}

export type SourceKind = 'generic' | 'sentry' | 'alertmanager' | 'otlp' | 'github'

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
  incident_title: string | null; incident_status: string | null
}
export interface SourceDetail extends SourceView { events: SourceEvent[] }

export interface Decision {
  action: string; confidence: number; severity: string
  suspected_files: string[]; hypothesis: string; reason: string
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

export interface Health {
  version: string
  git: string
  engine: { name: 'opencode' | 'claude'; running: boolean; port: number; log: string; version?: string; needsLogin?: boolean }
  decisionProvider: 'engine' | 'llm' | 'jev'
  llmConfigured: boolean
  killSwitch: boolean
}

export type IncidentGroup = 'attention' | 'active' | 'review' | 'done' | 'all'

export interface IncidentListItem extends Incident {
  run: { status: string; repro: string; attack: string; review: '' | 'pass' | 'fail' | 'error' } | null
  stage: string
  direct: boolean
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
  config: { repro: boolean; attack: boolean; review: boolean; mergeWebhook: boolean }
}

export interface IncidentDetail {
  incident: Incident
  // 改动已经提交、只是推送失败，可以只重做推送
  repushable: boolean
  events: EventRow[]
  runs: Run[]
  audit: AuditRow[]
  live: Record<string, string[]>
  question: Question | null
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