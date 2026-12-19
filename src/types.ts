// 链路自检用的内置演示仓库：不出现在仓库列表里，事件不计入仪表盘统计
export const SELFTEST_REPO_ID = 'repo_selftest'

// 直接推到主分支时记在时间线上的说明，用来区分它和推到分支等待合并
export const DIRECT_PUSH_NOTE = '直接推送主分支'

export type Policy = 'notify' | 'pr' | 'direct'

export type EngineName = 'opencode' | 'claude'

export type ForgeKind = 'github' | 'gitlab' | 'gitea'

// pending：来自 GitHub Issue、要人先批准才进入流程
export type IncidentStatus =
  | 'pending' | 'received' | 'triaging' | 'queued' | 'skipped' | 'escalated' | 'notified'
  | 'preparing' | 'fixing' | 'verifying' | 'reviewing' | 'committing' | 'waiting'
  | 'pr_opened' | 'pushed' | 'resolved' | 'failed'

export const ACTIVE_STATUSES: IncidentStatus[] = ['preparing', 'fixing', 'verifying', 'reviewing', 'committing']
export const TERMINAL_STATUSES: IncidentStatus[] = ['skipped', 'resolved', 'failed']

export interface Repo {
  id: string
  name: string
  url: string
  // 代码平台，空串表示按地址自动识别
  forge: ForgeKind | ''
  // 该仓库专用的访问令牌，GitHub 仓库留空时用设置页的全局 Token
  token: string
  default_branch: string
  services: string[]
  test_cmd: string
  lint_cmd: string
  build_cmd: string
  policy: Policy
  deny_paths: string[]
  tools: ToolDef[]
  skills: Skill[]
  // 从人工修改中归纳的修复规范
  rules: RepoRule[]
  env: Record<string, string>
  max_daily_fixes: number
  enabled: number
  consecutive_fails: number
  last_failed_at: string | null
  created_at: string
}

// generic：自定义 JSON；github：GitHub Issues 的 webhook；其余为监控平台的原生 webhook 格式
export type SourceKind = 'generic' | 'sentry' | 'alertmanager' | 'otlp' | 'github'

// GitHub Issue 的类型：缺陷、功能需求、其他（文档、提问、重构等）
export type IssueType = 'bug' | 'feature' | 'other'
export const ISSUE_TYPES: IssueType[] = ['bug', 'feature', 'other']

export interface RepoRule {
  id: string
  text: string
  why: string
  // pending：AI 归纳出来、等人确认；active：进入修复提示词
  status: 'pending' | 'active'
  incident_id: string
  pr_url: string
  created_at: string
}

export interface Source {
  id: string
  name: string
  kind: SourceKind
  token: string
  secret: string
  // 字段映射；github 类型存的是 Issue 选项（见 sources.ts 的 issueOptions）
  mapping: Record<string, string>
  repo_id: string | null
  enabled: number
  created_at: string
}

export interface Decision {
  action: 'fix' | 'skip' | 'escalate'
  confidence: number
  severity: string
  suspected_files: string[]
  hypothesis: string
  reason: string
  // 来自 GitHub Issue 的事件：AI 判断的 Issue 类型
  issue_type?: IssueType
}

// error：线上报错进来的；task：人或 AI 助手提的需求，跳过分诊直接排队，做完总是开 PR
export type IncidentKind = 'error' | 'task'

export interface Incident {
  id: string
  fingerprint: string
  service: string
  repo_id: string | null
  title: string
  kind: IncidentKind
  // 需求的完整描述；报错事件为空，报错内容在 events 里
  description: string
  status: IncidentStatus
  severity: string
  decision: Decision | null
  event_count: number
  pr_url: string
  branch: string
  // 来自 GitHub Issue 的事件：Issue 的网页地址；其他事件为空
  issue_url: string
  created_at: string
  updated_at: string
}

export interface Run {
  id: string
  incident_id: string
  status: string
  worktree: string
  session_id: string
  diff: string
  test_output: string
  log: string
  cost: number
  tokens: number
  error: string
  // AI 审查结论（JSON），未审查为空
  review: string
  // 复现核实结论（JSON），未开启或未核实为空
  repro: string
  // 对抗测试结论（JSON）
  attack: string
  started_at: string
  finished_at: string | null
}

// AI 修复中途向人提的问题；answer 为空表示还在等回答
export interface Question {
  incident_id: string
  run_id: string
  engine: EngineName
  question: string
  options: string[]
  answer: string | null
  round: number
}

export interface EventRow {
  id: string
  source_id: string
  incident_id: string
  fingerprint: string
  service: string
  level: string
  message: string
  payload: string
  received_at: string
}

export interface AppConfig {
  host: string
  port: number
  adminPassword: string
  secret: string
  internalToken: string
  opencode: { bin: string; port: number; password: string }
  claude?: { bin: string }
}

export type ToolType = 'db_query' | 'log_query' | 'http_probe' | 'custom'

export interface ToolDef {
  name: string
  type: ToolType
  description: string
  config: Record<string, any>
}

export interface Skill {
  name: string
  description: string
  doc: string
  script: string
}