// 链路自检用的内置演示仓库：不出现在仓库列表里，事件不计入仪表盘统计
export const SELFTEST_REPO_ID = 'repo_selftest'

// 直接推到主分支时记在时间线上的说明，用来区分它和推到分支等待合并
export const DIRECT_PUSH_NOTE = '直接推送主分支'

export type Policy = 'notify' | 'pr' | 'direct'

export type EngineName = 'opencode' | 'claude'

export type ForgeKind = 'github' | 'gitlab' | 'gitea'

// pending：等人批准。GitHub Issue 是分诊之前批准，工单是分诊判断要改代码之后、动手之前批准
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
  sandbox: RepoSandbox
  max_daily_fixes: number
  enabled: number
  consecutive_fails: number
  last_failed_at: string | null
  created_at: string
}

// 这个仓库在沙箱里怎么跑。留空的用默认值
export interface RepoSandbox {
  // 空串表示按仓库里的文件自动选
  image: string
  // 装依赖的命令，在 AI 动手之前跑一次
  setup: string
  // 内存上限，单位 GB；CPU 核数上限
  memory: number
  cpus: number
  // 除了常用软件源，还允许访问的域名
  hosts: string[]
}
export const SANDBOX_DEFAULTS: RepoSandbox = { image: '', setup: '', memory: 4, cpus: 2, hosts: [] }

// generic：自定义 JSON；github：GitHub Issues 的 webhook；ticket：业务系统发来的工单等事项，处理完回调通知对方；
// 其余为监控平台的原生 webhook 格式
export type SourceKind = 'generic' | 'sentry' | 'alertmanager' | 'otlp' | 'github' | 'ticket'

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
  // 字段映射；github 类型存的是 Issue 选项，ticket 类型存的是回调地址和按钮（见 sources.ts 的 issueOptions、ticketOptions）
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
  // 工单：不用改代码或信息不足时，AI 选的按钮（none 表示都不合适）和写给提单人的说明
  button?: string
  reply?: string
  // 和之前的哪个事件是同一个问题。跳过时填了它，就是因为重复才排除的
  duplicate_of?: string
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

// 工单日志源上配置的按钮：处理到头时 AI 从里面选一个，选的结果回调给业务系统
export interface TicketButton {
  // 回调里的 action
  id: string
  name: string
  // 写给 AI 的说明：什么情况选它、回复里写什么
  hint: string
  // 改动合并到主分支之后 AI 才能点
  merged: boolean
  // AI 选好之后，要人确认才发出去
  confirm: boolean
}

// picking：改动已合并，AI 正在选按钮；choose：AI 没有选出来，等人点；confirm：AI 选好了，等人确认；
// undelivered：点过了，但回调一直没送达；linked：和之前的事件是同一个问题，等那边有结果再回复。空串表示现在不需要人管
export type TicketState = '' | 'picking' | 'choose' | 'confirm' | 'undelivered' | 'linked'

export interface Ticket {
  id: string
  source_id: string
  // 业务系统里的工单号，和日志源一起确定一张工单
  external_id: string
  incident_id: string
  url: string
  // 业务系统限定这张工单能点的按钮 id；空数组表示不限
  actions: string[]
  // 同一张工单重新处理一次算一轮，round_at 是这一轮开始的时间
  round: number
  round_at: string
  state: TicketState
  // AI 选好等确认的按钮和说明；没选出来时 button 为空。why 是为什么要人来看
  pick: { button: string; text: string; why: string } | null
  created_at: string
  updated_at: string
}

// 点下的一次按钮，也是要发给业务系统的一次回调。
// sending：等着发或在重试；delivered：对方返回了 2xx；failed：不再重试；canceled：没送达之前又有了新的结果
export interface TicketClick {
  // 也是回调里的 delivery_id，对方用它去重
  id: string
  ticket_id: string
  button: string
  name: string
  text: string
  actor: 'ai' | 'human'
  // 发出去的请求体，重试时原样发送
  body: string
  status: 'sending' | 'delivered' | 'failed' | 'canceled'
  attempts: number
  next_at: string
  error: string
  created_at: string
  delivered_at: string | null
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
  // 管理密码的哈希，还没设过时为空，凭 setupToken 在网页上设
  passwordHash: string
  setupToken: string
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