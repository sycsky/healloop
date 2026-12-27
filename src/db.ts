import { chmodSync, closeSync, existsSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { now, uid } from './util.js'
import { DIRECT_PUSH_NOTE, SANDBOX_DEFAULTS, SELFTEST_REPO_ID } from './types.js'
import type { Decision, EventRow, Incident, IncidentStatus, Question, Repo, Run, Source, Ticket, TicketClick, TicketState } from './types.js'

export let db: DatabaseSync

const SCHEMA = `
CREATE TABLE IF NOT EXISTS repos(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL,
  forge TEXT NOT NULL DEFAULT '', token TEXT NOT NULL DEFAULT '',
  default_branch TEXT NOT NULL DEFAULT 'main',
  services TEXT NOT NULL DEFAULT '[]',
  test_cmd TEXT NOT NULL DEFAULT '', lint_cmd TEXT NOT NULL DEFAULT '', build_cmd TEXT NOT NULL DEFAULT '',
  policy TEXT NOT NULL DEFAULT 'pr',
  deny_paths TEXT NOT NULL DEFAULT '[]',
  tools TEXT NOT NULL DEFAULT '[]',
  skills TEXT NOT NULL DEFAULT '[]',
  rules TEXT NOT NULL DEFAULT '[]',
  env TEXT NOT NULL DEFAULT '{}',
  sandbox TEXT NOT NULL DEFAULT '{}',
  max_daily_fixes INTEGER NOT NULL DEFAULT 5,
  enabled INTEGER NOT NULL DEFAULT 1,
  consecutive_fails INTEGER NOT NULL DEFAULT 0,
  last_failed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
  secret TEXT NOT NULL DEFAULT '', mapping TEXT NOT NULL DEFAULT '{}',
  repo_id TEXT, kind TEXT NOT NULL DEFAULT 'generic',
  enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events(
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, incident_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL, service TEXT NOT NULL, level TEXT NOT NULL,
  message TEXT NOT NULL, payload TEXT NOT NULL, received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents(
  id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, service TEXT NOT NULL,
  repo_id TEXT, title TEXT NOT NULL, status TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT '', decision TEXT,
  event_count INTEGER NOT NULL DEFAULT 1,
  pr_url TEXT NOT NULL DEFAULT '', branch TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs(
  id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, status TEXT NOT NULL,
  worktree TEXT NOT NULL DEFAULT '', session_id TEXT NOT NULL DEFAULT '',
  diff TEXT NOT NULL DEFAULT '', test_output TEXT NOT NULL DEFAULT '', log TEXT NOT NULL DEFAULT '',
  cost REAL NOT NULL DEFAULT 0, tokens INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL, finished_at TEXT, review TEXT NOT NULL DEFAULT '',
  repro TEXT NOT NULL DEFAULT '', attack TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS audit(
  id TEXT PRIMARY KEY, incident_id TEXT NOT NULL, kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_sessions(
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '新会话',
  opencode_sid TEXT, messages TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS questions(
  incident_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, engine TEXT NOT NULL,
  question TEXT NOT NULL, options TEXT NOT NULL, answer TEXT, round INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS action_tokens(
  token TEXT PRIMARY KEY, incident_id TEXT NOT NULL, kind TEXT NOT NULL,
  round INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE IF NOT EXISTS tickets(
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, external_id TEXT NOT NULL, incident_id TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '', actions TEXT NOT NULL DEFAULT '[]',
  round INTEGER NOT NULL DEFAULT 1, round_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '', pick TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(source_id, external_id)
);
CREATE TABLE IF NOT EXISTS ticket_clicks(
  id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, button TEXT NOT NULL, name TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tickets_incident ON tickets(incident_id);
CREATE INDEX IF NOT EXISTS idx_clicks_ticket ON ticket_clicks(ticket_id, created_at);
CREATE INDEX IF NOT EXISTS idx_clicks_due ON ticket_clicks(status, next_at);
CREATE INDEX IF NOT EXISTS idx_incidents_fp ON incidents(fingerprint, status);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_events_incident ON events(incident_id);
CREATE INDEX IF NOT EXISTS idx_events_source ON events(source_id, received_at);
CREATE INDEX IF NOT EXISTS idx_runs_incident ON runs(incident_id);
`

export const SETTING_DEFAULTS: Record<string, string> = {
  decision_provider: 'engine',
  triage_model: '',
  triage_effort: '',
  triage_timeout_sec: '600',
  llm_base_url: '',
  llm_api_key: '',
  llm_model: '',
  jev_endpoint: 'https://openrouter.ai/api/alpha/decisions',
  jev_api_key: '',
  jev_model: 'typesafe/jev-1.14',
  github_token: '',
  github_webhook_secret: '',
  feishu_webhook: '',
  feishu_secret: '',
  dingtalk_webhook: '',
  dingtalk_secret: '',
  wecom_webhook: '',
  slack_webhook: '',
  discord_webhook: '',
  public_url: '',
  engine: 'opencode',
  cc_mode: 'global',
  cc_base_url: '',
  cc_api_key: '',
  cc_model: '',
  // off | docker：AI 改代码、跑命令都放进一次性的 Docker 容器
  sandbox: 'off',
  // claude setup-token 生成的长期令牌。网页登录的凭据进不了沙箱，用订阅账号时靠它
  cc_oauth_token: '',
  opencode_model: '',
  oc_mode: 'global',
  oc_provider: 'openrouter',
  oc_base_url: 'https://openrouter.ai/api/v1',
  oc_api_key: '',
  oc_model: 'anthropic/claude-sonnet-4.5',
  oc_npm: '@ai-sdk/openai-compatible',
  dedup_window_sec: '300',
  max_concurrent: '2',
  fix_timeout_sec: '1800',
  verify_timeout_sec: '900',
  max_diff_lines: '400',
  daily_cost_budget: '0',
  kill_switch: '0',
  allow_questions: '1',
  review_enabled: '1',
  repro_enabled: '1',
  attack_enabled: '1',
  learn_enabled: '1',
  review_model: '',
  fix_effort: '',
  review_effort: '',
  // AI 助手能不能执行命令。默认开着（和以前一样），风险由用户自己决定
  assistant_shell: '1',
  // AI 助手的改动类操作要不要先经用户确认
  assistant_confirm: '1',
  language: 'zh'
}

// 设置里的密钥：接口返回 ***，也不发给 AI 助手
export const SECRET_KEYS = new Set(['llm_api_key', 'jev_api_key', 'oc_api_key', 'cc_api_key', 'cc_oauth_token', 'github_token', 'github_webhook_secret',
  'feishu_webhook', 'feishu_secret', 'dingtalk_webhook', 'dingtalk_secret', 'wecom_webhook', 'slack_webhook', 'discord_webhook'])

export function initDb(dir: string): void {
  const file = join(dir, 'data.db')
  // 里面有各种密钥，只让自己读写。-wal 和 -shm 建出来时跟着主文件的权限走
  if (!existsSync(file)) closeSync(openSync(file, 'a', 0o600))
  for (const f of [file, `${file}-wal`, `${file}-shm`]) {
    try { chmodSync(f, 0o600) } catch { /* 文件还没有，或文件系统不支持 */ }
  }
  db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec(SCHEMA)
  const cols = db.prepare('PRAGMA table_info(sources)').all() as { name: string }[]
  if (!cols.some(c => c.name === 'repo_id')) {
    db.exec('ALTER TABLE sources ADD COLUMN repo_id TEXT')
  }
  if (!cols.some(c => c.name === 'kind')) {
    db.exec("ALTER TABLE sources ADD COLUMN kind TEXT NOT NULL DEFAULT 'generic'")
  }
  const runCols = db.prepare('PRAGMA table_info(runs)').all() as { name: string }[]
  if (!runCols.some(c => c.name === 'review')) {
    db.exec("ALTER TABLE runs ADD COLUMN review TEXT NOT NULL DEFAULT ''")
  }
  if (!runCols.some(c => c.name === 'repro')) {
    db.exec("ALTER TABLE runs ADD COLUMN repro TEXT NOT NULL DEFAULT ''")
  }
  if (!runCols.some(c => c.name === 'attack')) {
    db.exec("ALTER TABLE runs ADD COLUMN attack TEXT NOT NULL DEFAULT ''")
  }
  const icols = db.prepare('PRAGMA table_info(incidents)').all() as { name: string }[]
  if (!icols.some(c => c.name === 'kind')) {
    db.exec("ALTER TABLE incidents ADD COLUMN kind TEXT NOT NULL DEFAULT 'error'")
  }
  if (!icols.some(c => c.name === 'description')) {
    db.exec("ALTER TABLE incidents ADD COLUMN description TEXT NOT NULL DEFAULT ''")
  }
  if (!icols.some(c => c.name === 'issue_url')) {
    db.exec("ALTER TABLE incidents ADD COLUMN issue_url TEXT NOT NULL DEFAULT ''")
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_incidents_issue ON incidents(issue_url)')
  const rcols = db.prepare('PRAGMA table_info(repos)').all() as { name: string }[]
  if (!rcols.some(c => c.name === 'tools')) {
    db.exec("ALTER TABLE repos ADD COLUMN tools TEXT NOT NULL DEFAULT '[]'")
  }
  if (!rcols.some(c => c.name === 'env')) {
    db.exec("ALTER TABLE repos ADD COLUMN env TEXT NOT NULL DEFAULT '{}'")
  }
  if (!rcols.some(c => c.name === 'skills')) {
    db.exec("ALTER TABLE repos ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'")
  }
  if (!rcols.some(c => c.name === 'rules')) {
    db.exec("ALTER TABLE repos ADD COLUMN rules TEXT NOT NULL DEFAULT '[]'")
  }
  if (!rcols.some(c => c.name === 'forge')) {
    db.exec("ALTER TABLE repos ADD COLUMN forge TEXT NOT NULL DEFAULT ''")
    db.exec("ALTER TABLE repos ADD COLUMN token TEXT NOT NULL DEFAULT ''")
  }
  if (!rcols.some(c => c.name === 'sandbox')) {
    db.exec("ALTER TABLE repos ADD COLUMN sandbox TEXT NOT NULL DEFAULT '{}'")
  }
  // 旧版本保存设置时会把 decision_provider=llm 一起写进去；没配过 LLM 的改用编码引擎决策
  if (getSetting('decision_provider') === 'llm' && !getSetting('llm_base_url')) setSetting('decision_provider', 'engine')
}

export function getSetting(key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? SETTING_DEFAULTS[key] ?? ''
}

export const sandboxOn = (): boolean => getSetting('sandbox') === 'docker'

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}

export function allSettings(): Record<string, string> {
  const out = { ...SETTING_DEFAULTS }
  for (const row of db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]) {
    out[row.key] = row.value
  }
  return out
}

export function audit(incidentId: string, kind: string, detail: unknown = {}): void {
  db.prepare('INSERT INTO audit(id, incident_id, kind, detail, created_at) VALUES(?, ?, ?, ?, ?)')
    .run(uid('aud'), incidentId, kind, JSON.stringify(detail), now())
}

const rowToRepo = (r: any): Repo => ({
  ...r,
  services: JSON.parse(r.services),
  deny_paths: JSON.parse(r.deny_paths),
  tools: JSON.parse(r.tools || '[]'),
  skills: JSON.parse(r.skills || '[]'),
  rules: JSON.parse(r.rules || '[]'),
  env: JSON.parse(r.env || '{}'),
  sandbox: { ...SANDBOX_DEFAULTS, ...JSON.parse(r.sandbox || '{}') }
})

export function listRepos(): Repo[] {
  return (db.prepare('SELECT * FROM repos ORDER BY created_at').all() as any[]).map(rowToRepo)
}

export function getRepo(id: string): Repo | null {
  const r = db.prepare('SELECT * FROM repos WHERE id = ?').get(id)
  return r ? rowToRepo(r) : null
}

export function insertRepo(repo: Repo): void {
  db.prepare(`INSERT INTO repos(id,name,url,forge,token,default_branch,services,test_cmd,lint_cmd,build_cmd,policy,deny_paths,tools,skills,rules,env,sandbox,max_daily_fixes,enabled,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(repo.id, repo.name, repo.url, repo.forge ?? '', repo.token ?? '', repo.default_branch, JSON.stringify(repo.services),
      repo.test_cmd, repo.lint_cmd, repo.build_cmd, repo.policy, JSON.stringify(repo.deny_paths),
      JSON.stringify(repo.tools ?? []), JSON.stringify(repo.skills ?? []), JSON.stringify(repo.rules ?? []), JSON.stringify(repo.env ?? {}), JSON.stringify(repo.sandbox ?? {}), repo.max_daily_fixes, repo.enabled, repo.created_at)
}

export function updateRepo(id: string, patch: Partial<Repo>): void {
  const cur = getRepo(id)
  if (!cur) return
  const next = { ...cur, ...patch }
  db.prepare(`UPDATE repos SET name=?, url=?, forge=?, token=?, default_branch=?, services=?, test_cmd=?, lint_cmd=?, build_cmd=?, policy=?, deny_paths=?, tools=?, skills=?, rules=?, env=?, sandbox=?, max_daily_fixes=?, enabled=? WHERE id=?`)
    .run(next.name, next.url, next.forge ?? '', next.token ?? '', next.default_branch, JSON.stringify(next.services),
      next.test_cmd, next.lint_cmd, next.build_cmd, next.policy, JSON.stringify(next.deny_paths),
      JSON.stringify(next.tools ?? []), JSON.stringify(next.skills ?? []), JSON.stringify(next.rules ?? []), JSON.stringify(next.env ?? {}), JSON.stringify(next.sandbox ?? {}), next.max_daily_fixes, next.enabled, id)
}

export function setRepoEnv(id: string, env: Record<string, string>): void {
  db.prepare('UPDATE repos SET env = ? WHERE id = ?').run(JSON.stringify(env), id)
}

export function deleteRepo(id: string): void {
  db.prepare('DELETE FROM repos WHERE id = ?').run(id)
}

export function bumpRepoFailure(id: string, failed: boolean): void {
  if (failed) {
    db.prepare('UPDATE repos SET consecutive_fails = consecutive_fails + 1, last_failed_at = ? WHERE id = ?').run(now(), id)
  } else {
    db.prepare('UPDATE repos SET consecutive_fails = 0 WHERE id = ?').run(id)
  }
}

const rowToSource = (r: any): Source => ({ ...r, mapping: JSON.parse(r.mapping) })

export function listSources(): Source[] {
  return (db.prepare('SELECT * FROM sources ORDER BY created_at').all() as any[]).map(rowToSource)
}

export function getSource(id: string): Source | null {
  const r = db.prepare('SELECT * FROM sources WHERE id = ?').get(id)
  return r ? rowToSource(r) : null
}

export interface SourceStats { last_at: string | null; events_24h: number }
export function sourceStats(id: string): SourceStats {
  const last = db.prepare('SELECT MAX(received_at) AS t FROM events WHERE source_id = ?').get(id) as { t: string | null }
  const day = db.prepare('SELECT COUNT(*) AS c FROM events WHERE source_id = ? AND received_at >= ?')
    .get(id, new Date(Date.now() - 86_400_000).toISOString()) as { c: number }
  return { last_at: last.t, events_24h: day.c }
}

export interface SourceEvent {
  id: string; incident_id: string; service: string; level: string; message: string; received_at: string
  incident_title: string | null; incident_status: string | null; ticket_state: TicketState | null
}
export function recentSourceEvents(id: string, limit = 20): SourceEvent[] {
  return db.prepare(`SELECT e.id, e.incident_id, e.service, e.level, e.message, e.received_at,
      i.title AS incident_title, i.status AS incident_status, t.state AS ticket_state
    FROM events e LEFT JOIN incidents i ON i.id = e.incident_id LEFT JOIN tickets t ON t.incident_id = e.incident_id
    WHERE e.source_id = ? ORDER BY e.received_at DESC LIMIT ?`).all(id, limit) as unknown as SourceEvent[]
}

export function getSourceByToken(token: string): Source | null {
  const r = db.prepare('SELECT * FROM sources WHERE token = ?').get(token)
  return r ? rowToSource(r) : null
}

export function insertSource(s: Source): void {
  db.prepare('INSERT INTO sources(id,name,kind,token,secret,mapping,repo_id,enabled,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(s.id, s.name, s.kind, s.token, s.secret, JSON.stringify(s.mapping), s.repo_id, s.enabled, s.created_at)
}

export function updateSource(id: string, patch: Partial<Source>): void {
  const r = db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as any
  if (!r) return
  const cur = rowToSource(r)
  const next = { ...cur, ...patch }
  db.prepare('UPDATE sources SET name=?, kind=?, secret=?, mapping=?, enabled=?, token=?, repo_id=? WHERE id=?')
    .run(next.name, next.kind, next.secret, JSON.stringify(next.mapping), next.enabled, next.token, next.repo_id, id)
}

export function deleteSource(id: string): void {
  db.prepare('DELETE FROM sources WHERE id = ?').run(id)
}

const rowToIncident = (r: any): Incident => ({
  ...r,
  decision: r.decision ? JSON.parse(r.decision) as Decision : null
})

export function getIncident(id: string): Incident | null {
  const r = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id)
  return r ? rowToIncident(r) : null
}

export function listIncidents(status: string | null, limit: number): Incident[] {
  const rows = status
    ? db.prepare('SELECT * FROM incidents WHERE status = ? ORDER BY updated_at DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM incidents ORDER BY updated_at DESC LIMIT ?').all(limit)
  return (rows as any[]).map(rowToIncident)
}

// 事件列表的分组，和前端收件箱的标签页一一对应
const DIRECT_NOTE_SQL = `COALESCE((SELECT json_extract(a.detail, '$.note') FROM audit a
  WHERE a.incident_id = incidents.id AND a.kind = 'status_pushed' ORDER BY a.created_at DESC LIMIT 1), '')`
// 工单的按钮等人点、等人确认，或者回调没送达：代码可能已经合并、事件已经了结，但还要人来看
const TICKET_TODO = `EXISTS (SELECT 1 FROM tickets t WHERE t.incident_id = incidents.id AND t.state IN ('choose', 'confirm', 'undelivered'))`
// 和别的事件重复、还没回复提单人的工单：事件是跳过，但不算完成
const TICKET_LINKED = `EXISTS (SELECT 1 FROM tickets t WHERE t.incident_id = incidents.id AND t.state = 'linked')`
export const INCIDENT_GROUPS: Record<string, string> = {
  attention: `(status IN ('pending', 'escalated', 'waiting', 'failed') OR ${TICKET_TODO})`,
  active: `(status IN ('received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing') OR ${TICKET_LINKED})`,
  // 推到分支等合并的算待合并，直接推到主分支的算已完成
  review: `(status = 'pr_opened' OR (status = 'pushed' AND ${DIRECT_NOTE_SQL} <> :direct))`,
  done: `((status IN ('resolved', 'skipped', 'notified') OR (status = 'pushed' AND ${DIRECT_NOTE_SQL} = :direct)) AND NOT ${TICKET_TODO} AND NOT ${TICKET_LINKED})`
}

// 仓库列表和详情页用：近 30 天的报错事件数、其中开出修复的数（需求不算），和现在要人处理的数
export interface RepoStats { incidents_30d: number; fixed_30d: number; attention: number; last_incident_at: string | null }
export function repoStats(): Map<string, RepoStats> {
  const rows = db.prepare(`SELECT repo_id,
      SUM(kind = 'error' AND created_at >= :since) AS incidents_30d,
      SUM(kind = 'error' AND created_at >= :since AND EXISTS (SELECT 1 FROM audit a WHERE a.incident_id = incidents.id
        AND a.kind IN ('status_pr_opened', 'status_pushed'))) AS fixed_30d,
      SUM(${INCIDENT_GROUPS.attention}) AS attention,
      MAX(created_at) AS last_incident_at
    FROM incidents WHERE repo_id IS NOT NULL GROUP BY repo_id`)
    .all({ since: new Date(Date.now() - 30 * 86_400_000).toISOString() }) as any[]
  return new Map(rows.map(r => [r.repo_id as string, {
    incidents_30d: r.incidents_30d ?? 0, fixed_30d: r.fixed_30d ?? 0, attention: r.attention ?? 0, last_incident_at: r.last_incident_at
  }]))
}

export interface IncidentFilter { q: string; service: string; repo: string }

export interface IncidentListItem extends Incident {
  // 最近一次修复运行的结论，列表里直接展示
  run: { status: string; repro: string; attack: string; review: '' | 'pass' | 'fail' | 'error' } | null
  // 修复流程走到过的最后一个阶段，失败或转人工时用来标出停在哪一步
  stage: string
  direct: boolean
  // 来自工单日志源的：工单号、要不要人来点按钮、这一轮最近点的按钮和对方收到没有
  ticket: { external_id: string; state: TicketState; clicked: string; delivered: boolean } | null
}

export interface IncidentPage {
  items: IncidentListItem[]
  total: number
  counts: Record<string, number>
  services: string[]
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`)

function filterSql(f: IncidentFilter): { where: string[]; params: Record<string, string> } {
  const where: string[] = []
  const params: Record<string, string> = {}
  if (f.q) {
    where.push(`(title LIKE :q ESCAPE '\\' OR fingerprint LIKE :q ESCAPE '\\' OR service LIKE :q ESCAPE '\\' OR id LIKE :q ESCAPE '\\')`)
    params.q = `%${escapeLike(f.q)}%`
  }
  if (f.service) { where.push('service = :service'); params.service = f.service }
  if (f.repo) { where.push('repo_id = :repo'); params.repo = f.repo }
  return { where, params }
}

const jsonField = (json: string, key: string): unknown => {
  if (!json) return undefined
  try { return JSON.parse(json)?.[key] } catch { return undefined }
}

function summarize(incs: Incident[]): IncidentListItem[] {
  if (!incs.length) return []
  const ids = incs.map(i => i.id)
  const marks = ids.map(() => '?').join(',')
  const latest = new Map<string, any>()
  for (const r of db.prepare(`SELECT incident_id, status, repro, attack, review FROM runs
    WHERE incident_id IN (${marks}) ORDER BY started_at DESC`).all(...ids) as any[]) {
    if (!latest.has(r.incident_id)) latest.set(r.incident_id, r)
  }
  const stage = new Map<string, string>()
  for (const a of db.prepare(`SELECT incident_id, kind FROM audit WHERE incident_id IN (${marks})
    AND kind IN ('status_fixing', 'status_verifying', 'status_reviewing', 'status_committing') ORDER BY created_at`).all(...ids) as any[]) {
    stage.set(a.incident_id, a.kind.slice('status_'.length))
  }
  const tickets = new Map((db.prepare(`SELECT t.incident_id, t.external_id, t.state, c.name, c.status FROM tickets t
    LEFT JOIN ticket_clicks c ON c.id = (SELECT id FROM ticket_clicks
      WHERE ticket_id = t.id AND created_at >= t.round_at AND status <> 'canceled' ORDER BY created_at DESC LIMIT 1)
    WHERE t.incident_id IN (${marks})`).all(...ids) as any[])
    .map(t => [t.incident_id as string, {
      external_id: t.external_id as string, state: t.state as TicketState, clicked: (t.name ?? '') as string, delivered: t.status === 'delivered'
    }]))
  return incs.map(inc => {
    const r = latest.get(inc.id)
    const pass = r ? jsonField(r.review, 'pass') : undefined
    return {
      ...inc,
      run: r ? {
        status: r.status,
        repro: String(jsonField(r.repro, 'status') ?? ''),
        attack: String(jsonField(r.attack, 'status') ?? ''),
        review: jsonField(r.review, 'errored') ? 'error' : pass === true ? 'pass' : pass === false ? 'fail' : ''
      } : null,
      stage: stage.get(inc.id) ?? '',
      direct: inc.status === 'pushed' && pushedDirectly(inc.id),
      ticket: tickets.get(inc.id) ?? null
    }
  })
}

export function queryIncidents(f: IncidentFilter, group: string, limit: number, offset: number): IncidentPage {
  const { where, params } = filterSql(f)
  const base = where.length ? where.join(' AND ') : '1 = 1'
  const groupSql = INCIDENT_GROUPS[group]
  const listWhere = groupSql ? `${base} AND ${groupSql}` : base
  const listParams = groupSql?.includes(':direct') ? { ...params, direct: DIRECT_PUSH_NOTE } : params
  const rows = db.prepare(`SELECT * FROM incidents WHERE ${listWhere} ORDER BY updated_at DESC LIMIT :limit OFFSET :offset`)
    .all({ ...listParams, limit, offset }) as any[]
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM incidents WHERE ${listWhere}`).get(listParams) as { c: number }).c
  const sums = Object.entries(INCIDENT_GROUPS).map(([k, sql]) => `COALESCE(SUM(CASE WHEN ${sql} THEN 1 ELSE 0 END), 0) AS ${k}`)
  const counts = db.prepare(`SELECT COUNT(*) AS "all", ${sums.join(', ')} FROM incidents WHERE ${base}`)
    .get({ ...params, direct: DIRECT_PUSH_NOTE }) as Record<string, number>
  const services = (db.prepare('SELECT DISTINCT service FROM incidents WHERE repo_id IS NOT ? ORDER BY service')
    .all(SELFTEST_REPO_ID) as { service: string }[]).map(r => r.service)
  return { items: summarize(rows.map(rowToIncident)), total, counts: { ...counts }, services }
}

// 最近开出 PR、推送过修复的事件，按最后一次开出的时间倒序；重新在修、修坏了的不算
export function recentDelivered(limit: number): { incident: IncidentListItem; at: string; run_at: string }[] {
  const rows = db.prepare(`SELECT i.*, MAX(a.created_at) AS at,
      (SELECT MAX(started_at) FROM runs WHERE incident_id = i.id) AS run_at
    FROM incidents i JOIN audit a ON a.incident_id = i.id AND a.kind IN ('status_pr_opened', 'status_pushed')
    WHERE i.repo_id IS NOT ? AND i.status IN ('pr_opened', 'pushed', 'resolved')
    GROUP BY i.id ORDER BY at DESC LIMIT ?`).all(SELFTEST_REPO_ID, limit) as any[]
  return summarize(rows.map(({ at: _at, run_at: _run, ...r }) => rowToIncident(r)))
    .map((incident, i) => ({ incident, at: rows[i].at, run_at: rows[i].run_at ?? '' }))
}

export function insertIncident(inc: Incident): void {
  db.prepare(`INSERT INTO incidents(id,fingerprint,service,repo_id,title,kind,description,status,severity,decision,event_count,pr_url,branch,issue_url,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(inc.id, inc.fingerprint, inc.service, inc.repo_id, inc.title, inc.kind, inc.description, inc.status, inc.severity,
      inc.decision ? JSON.stringify(inc.decision) : null, inc.event_count, inc.pr_url, inc.branch, inc.issue_url ?? '',
      inc.created_at, inc.updated_at)
}

// kind、description：分诊认出 Issue 是功能需求时，把事件转成需求
const INCIDENT_COLS = new Set(['status', 'severity', 'repo_id', 'title', 'kind', 'description', 'pr_url', 'branch', 'decision', 'event_count', 'updated_at'])

export function updateIncident(id: string, patch: Partial<Incident>): void {
  const sets: string[] = []
  const vals: any[] = []
  for (const [k, v] of Object.entries(patch)) {
    if (!INCIDENT_COLS.has(k)) continue
    sets.push(`${k} = ?`)
    vals.push(k === 'decision' ? (v ? JSON.stringify(v) : null) : v)
  }
  if (!sets.length) return
  vals.push(id)
  db.prepare(`UPDATE incidents SET ${sets.join(', ')} WHERE id = ?`).run(...vals)
}

// 还没处理完的事件：同样的报错一直并进来，避免重复修复和重复开 PR
const OPEN_STATUSES = new Set<IncidentStatus>(['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing', 'waiting', 'escalated', 'pr_opened'])
const HOLD_MS = 24 * 3600 * 1000

export function pushedDirectly(incidentId: string): boolean {
  const row = db.prepare("SELECT detail FROM audit WHERE incident_id = ? AND kind = 'status_pushed' ORDER BY created_at DESC LIMIT 1")
    .get(incidentId) as { detail: string } | undefined
  return !!row && JSON.parse(row.detail).note === DIRECT_PUSH_NOTE
}

// 还没了结：在处理、等人处理，或者改动在等合并（推到分支的算没处理完，直接推到主分支的算了结）
export const isOpen = (inc: Incident): boolean =>
  inc.status === 'pending' || OPEN_STATUSES.has(inc.status) || (inc.status === 'pushed' && !pushedDirectly(inc.id))

// 因为和别的事件重复才被排除的，返回最初的那个事件；其余返回它自己。
// 中间的事件被删掉时停在删掉之前的那个，互相指着的停在绕回来之前
export function originalOf(inc: Incident): Incident {
  const seen = new Set([inc.id])
  for (let cur = inc; ;) {
    const next = cur.status === 'skipped' && cur.decision?.duplicate_of ? getIncident(cur.decision.duplicate_of) : null
    if (!next) return cur
    if (seen.has(next.id)) return inc
    seen.add(next.id)
    cur = next
  }
}

// 返回应当合并进去的事件。windowSec 只用于已经了结的事件：超过窗口再出现视为复发
export function findDuplicateIncident(fp: string, windowSec: number): Incident | null {
  const absorbs = (inc: Incident): boolean => {
    if (isOpen(inc)) return true
    if (inc.status === 'failed' || inc.status === 'notified') {
      // 从进入该状态起算，持续的报错不会把期限一直往后推
      const row = db.prepare('SELECT MAX(created_at) AS at FROM audit WHERE incident_id = ? AND kind IN (?, ?)')
        .get(inc.id, 'status_failed', 'triage_notified') as { at: string | null }
      return Date.now() - new Date(row.at ?? inc.updated_at).getTime() < HOLD_MS
    }
    return Date.now() - new Date(inc.updated_at).getTime() < windowSec * 1000
  }
  const rows = db.prepare('SELECT * FROM incidents WHERE fingerprint = ? ORDER BY created_at DESC LIMIT 20').all(fp) as any[]
  return rows.map(rowToIncident).find(inc => {
    if (absorbs(inc)) return true
    // 因为重复被排除的：原来的事件没了结之前，同样的报错都并进来，不用每次再让 AI 判断一遍
    const root = originalOf(inc)
    return root.id !== inc.id && isOpen(root)
  }) ?? null
}

// 同一个仓库里其他的事件，最近有动静的在前：没了结的全要，了结的只要这个时间之后还有动静的。
// 仓库是分诊时才定下来的，刚进来、还没分诊的按服务名对
export function relatedIncidents(inc: Incident, repoId: string, since: string): Incident[] {
  return (db.prepare(`SELECT * FROM incidents WHERE id <> :id AND (repo_id = :repo OR (repo_id IS NULL AND service = :service))
      AND (updated_at >= :since OR status NOT IN ('resolved', 'skipped', 'notified', 'failed'))
      ORDER BY updated_at DESC LIMIT 500`)
    .all({ id: inc.id, repo: repoId, service: inc.service, since }) as any[]).map(rowToIncident)
}

// 同一个 Issue 只对应一个事件：重新打开、再打触发标签时复用它
export function findIncidentByIssueUrl(url: string): Incident | null {
  const r = db.prepare('SELECT * FROM incidents WHERE issue_url = ? ORDER BY created_at DESC LIMIT 1').get(url)
  return r ? rowToIncident(r) : null
}

export function findIncidentByPrUrl(url: string): Incident | null {
  const r = db.prepare('SELECT * FROM incidents WHERE pr_url = ? LIMIT 1').get(url)
  return r ? rowToIncident(r) : null
}

const rowToTicket = (r: any): Ticket => ({ ...r, actions: JSON.parse(r.actions), pick: r.pick ? JSON.parse(r.pick) : null })

export function findTicket(sourceId: string, externalId: string): Ticket | null {
  const r = db.prepare('SELECT * FROM tickets WHERE source_id = ? AND external_id = ?').get(sourceId, externalId)
  return r ? rowToTicket(r) : null
}

export function getTicket(id: string): Ticket | null {
  const r = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id)
  return r ? rowToTicket(r) : null
}

export function ticketForIncident(incidentId: string): Ticket | null {
  const r = db.prepare('SELECT * FROM tickets WHERE incident_id = ?').get(incidentId)
  return r ? rowToTicket(r) : null
}

export function ticketsByState(state: TicketState): Ticket[] {
  return (db.prepare('SELECT * FROM tickets WHERE state = ? ORDER BY updated_at').all(state) as any[]).map(rowToTicket)
}

// 没有就新建，有就整行更新
export function saveTicket(t: Ticket): void {
  db.prepare(`INSERT INTO tickets(id,source_id,external_id,incident_id,url,actions,round,round_at,state,pick,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET incident_id=excluded.incident_id, url=excluded.url, actions=excluded.actions,
      round=excluded.round, round_at=excluded.round_at, state=excluded.state, pick=excluded.pick, updated_at=excluded.updated_at`)
    .run(t.id, t.source_id, t.external_id, t.incident_id, t.url, JSON.stringify(t.actions), t.round, t.round_at, t.state,
      t.pick ? JSON.stringify(t.pick) : '', t.created_at, t.updated_at)
}

export function setTicketState(id: string, state: TicketState, pick: Ticket['pick'] = null): void {
  db.prepare('UPDATE tickets SET state = ?, pick = ?, updated_at = ? WHERE id = ?').run(state, pick ? JSON.stringify(pick) : '', now(), id)
}

export function insertClick(c: TicketClick): void {
  db.prepare(`INSERT INTO ticket_clicks(id,ticket_id,button,name,text,actor,body,status,attempts,next_at,error,created_at,delivered_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(c.id, c.ticket_id, c.button, c.name, c.text, c.actor, c.body, c.status, c.attempts, c.next_at, c.error, c.created_at, c.delivered_at)
}

// 最新的在前
export function clicksForTicket(ticketId: string): TicketClick[] {
  return db.prepare('SELECT * FROM ticket_clicks WHERE ticket_id = ? ORDER BY created_at DESC, rowid DESC').all(ticketId) as unknown as TicketClick[]
}

export function dueClicks(at: string): TicketClick[] {
  return db.prepare("SELECT * FROM ticket_clicks WHERE status = 'sending' AND next_at <= ? ORDER BY created_at, rowid").all(at) as unknown as TicketClick[]
}

export function updateClick(id: string, patch: Partial<Pick<TicketClick, 'status' | 'attempts' | 'next_at' | 'error' | 'delivered_at'>>): void {
  const keys = Object.keys(patch) as (keyof typeof patch)[]
  if (keys.length) db.prepare(`UPDATE ticket_clicks SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map(k => patch[k] ?? null), id)
}

// 还没送达的都作废：出了新的结果，晚到的旧结果不能再把工单状态改回去
export function cancelClicks(ticketId: string): void {
  db.prepare("UPDATE ticket_clicks SET status = 'canceled' WHERE ticket_id = ? AND status IN ('sending', 'failed')").run(ticketId)
}

export function deleteIncident(id: string): void {
  db.prepare('DELETE FROM ticket_clicks WHERE ticket_id IN (SELECT id FROM tickets WHERE incident_id = ?)').run(id)
  db.prepare('DELETE FROM tickets WHERE incident_id = ?').run(id)
  db.prepare('DELETE FROM events WHERE incident_id = ?').run(id)
  db.prepare('DELETE FROM runs WHERE incident_id = ?').run(id)
  db.prepare('DELETE FROM audit WHERE incident_id = ?').run(id)
  db.prepare('DELETE FROM questions WHERE incident_id = ?').run(id)
  db.prepare('DELETE FROM action_tokens WHERE incident_id = ?').run(id)
  db.prepare('DELETE FROM incidents WHERE id = ?').run(id)
}

export function getQuestion(incidentId: string): Question | null {
  const r = db.prepare('SELECT * FROM questions WHERE incident_id = ?').get(incidentId) as any
  return r ? { ...r, options: JSON.parse(r.options) } : null
}

export function saveQuestion(q: Question): void {
  db.prepare('INSERT OR REPLACE INTO questions(incident_id,run_id,engine,question,options,answer,round) VALUES(?,?,?,?,?,?,?)')
    .run(q.incident_id, q.run_id, q.engine, q.question, JSON.stringify(q.options), q.answer, q.round)
}

export function deleteQuestion(incidentId: string): void {
  db.prepare('DELETE FROM questions WHERE incident_id = ?').run(incidentId)
}

export interface ActionToken { token: string; incident_id: string; kind: string; round: number; expires_at: string; used_at: string | null }

export function createActionToken(t: Omit<ActionToken, 'used_at'>): void {
  // 同一事件只保留最新一张卡片上的链接
  db.prepare('DELETE FROM action_tokens WHERE incident_id = ?').run(t.incident_id)
  db.prepare('INSERT INTO action_tokens(token,incident_id,kind,round,expires_at) VALUES(?,?,?,?,?)')
    .run(t.token, t.incident_id, t.kind, t.round, t.expires_at)
}

export function findActionToken(token: string): ActionToken | null {
  return (db.prepare('SELECT * FROM action_tokens WHERE token = ?').get(token) as unknown as ActionToken) ?? null
}

export function useActionToken(token: string): boolean {
  return db.prepare('UPDATE action_tokens SET used_at = ? WHERE token = ? AND used_at IS NULL').run(now(), token).changes > 0
}

export interface ChatSession { id: string; title: string; opencode_sid: string | null; messages: any[]; created_at: string; updated_at: string }

const rowToChat = (r: any): ChatSession => ({ ...r, messages: JSON.parse(r.messages || '[]') })

export function listChatSessions(): { id: string; title: string; updated_at: string; count: number }[] {
  return (db.prepare('SELECT id, title, updated_at, messages FROM chat_sessions ORDER BY updated_at DESC').all() as any[])
    .map(r => ({ id: r.id, title: r.title, updated_at: r.updated_at, count: JSON.parse(r.messages || '[]').length }))
}

export function getChatSession(id: string): ChatSession | null {
  const r = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id)
  return r ? rowToChat(r) : null
}

export function createChatSession(title: string): ChatSession {
  const s: ChatSession = { id: uid('chat'), title, opencode_sid: null, messages: [], created_at: now(), updated_at: now() }
  db.prepare('INSERT INTO chat_sessions(id,title,opencode_sid,messages,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .run(s.id, s.title, s.opencode_sid, '[]', s.created_at, s.updated_at)
  return s
}

export function updateChatSession(id: string, patch: { title?: string; opencode_sid?: string; messages?: any[] }): void {
  const cur = getChatSession(id)
  if (!cur) return
  const next = { ...cur, ...patch }
  db.prepare('UPDATE chat_sessions SET title=?, opencode_sid=?, messages=?, updated_at=? WHERE id=?')
    .run(next.title, next.opencode_sid, JSON.stringify(next.messages), now(), id)
}

export function deleteChatSession(id: string): void {
  db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(id)
}

export function insertEvent(e: EventRow): void {
  db.prepare('INSERT INTO events(id,source_id,incident_id,fingerprint,service,level,message,payload,received_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(e.id, e.source_id, e.incident_id, e.fingerprint, e.service, e.level, e.message, e.payload, e.received_at)
}

export function eventsForIncident(incidentId: string, limit = 20): EventRow[] {
  return db.prepare('SELECT * FROM events WHERE incident_id = ? ORDER BY received_at DESC LIMIT ?').all(incidentId, limit) as unknown as EventRow[]
}

// 某个时间之后又收到的同样的报错，用来判断修复后是否复发。
// 事件了结一段时间后再来的会新建事件，所以按指纹查，不能只看原来那个事件。incident_id 是最近一次所在的事件
export function eventsSince(fingerprint: string, since: string): { count: number; last_at: string | null; incident_id: string | null } {
  return db.prepare(`SELECT COUNT(*) AS count, MAX(received_at) AS last_at, incident_id FROM events
    WHERE incident_id IN (SELECT id FROM incidents WHERE fingerprint = ?) AND received_at > ?`)
    .get(fingerprint, since) as unknown as { count: number; last_at: string | null; incident_id: string | null }
}

export function insertRun(run: Run): void {
  db.prepare(`INSERT INTO runs(id,incident_id,status,worktree,session_id,diff,test_output,log,cost,tokens,error,started_at,finished_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(run.id, run.incident_id, run.status, run.worktree, run.session_id, run.diff, run.test_output,
      run.log, run.cost, run.tokens, run.error, run.started_at, run.finished_at)
}

export function updateRun(id: string, patch: Partial<Run>): void {
  const cols = new Set(['status', 'worktree', 'session_id', 'diff', 'test_output', 'log', 'cost', 'tokens', 'error', 'finished_at', 'review', 'repro', 'attack'])
  const sets: string[] = []
  const vals: any[] = []
  for (const [k, v] of Object.entries(patch)) {
    if (!cols.has(k)) continue
    sets.push(`${k} = ?`)
    vals.push(v)
  }
  if (!sets.length) return
  vals.push(id)
  db.prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`).run(...vals)
}

export function runsForIncident(incidentId: string): Run[] {
  return db.prepare('SELECT * FROM runs WHERE incident_id = ? ORDER BY started_at DESC').all(incidentId) as unknown as Run[]
}

export function auditForIncident(incidentId: string): { id: string; kind: string; detail: string; created_at: string }[] {
  return db.prepare('SELECT id, kind, detail, created_at FROM audit WHERE incident_id = ? ORDER BY created_at').all(incidentId) as any
}

export function claimByStatus(from: IncidentStatus, to: IncidentStatus, limit: number): Incident[] {
  const rows = db.prepare('SELECT * FROM incidents WHERE status = ? ORDER BY created_at LIMIT ?').all(from, limit) as any[]
  const claimed: Incident[] = []
  for (const r of rows) {
    const res = db.prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ? AND status = ?').run(to, now(), r.id, from)
    if (res.changes > 0) claimed.push(rowToIncident({ ...r, status: to }))
  }
  return claimed
}

export function countRunsToday(repoId: string): number {
  const day = now().slice(0, 10)
  const r = db.prepare(`SELECT COUNT(*) AS c FROM runs r JOIN incidents i ON r.incident_id = i.id
    WHERE i.repo_id = ? AND r.started_at LIKE ?`).get(repoId, `${day}%`) as { c: number }
  return r.c
}

export function costToday(): number {
  const day = now().slice(0, 10)
  const r = db.prepare('SELECT COALESCE(SUM(cost), 0) AS c FROM runs WHERE started_at LIKE ?').get(`${day}%`) as { c: number }
  // 编码引擎分诊、从人工修改中学习、给工单选按钮的花费记在审计里
  const t = db.prepare(`SELECT COALESCE(SUM(json_extract(detail, '$.cost')), 0) AS c FROM audit
    WHERE kind IN ('triage_log', 'learn', 'ticket_ask') AND created_at LIKE ?`).get(`${day}%`) as { c: number }
  return r.c + t.c
}

export function statusCounts(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of db.prepare('SELECT status, COUNT(*) AS c FROM incidents WHERE repo_id IS NOT ? GROUP BY status').all(SELFTEST_REPO_ID) as { status: string; c: number }[]) {
    out[r.status] = r.c
  }
  return out
}

// 要人处理的事件数，不算链路自检：侧栏角标和概览用同一个数
export function countAttention(): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM incidents WHERE repo_id IS NOT ? AND ${INCIDENT_GROUPS.attention}`)
    .get(SELFTEST_REPO_ID) as { c: number }).c
}

// 匿名统计用的累计数，不算链路自检
export function usageTotals(): { incidents: number; prs: number } {
  return db.prepare("SELECT COUNT(*) AS incidents, COUNT(NULLIF(pr_url, '')) AS prs FROM incidents WHERE repo_id IS NOT ?")
    .get(SELFTEST_REPO_ID) as { incidents: number; prs: number }
}

export function countEventsToday(): number {
  const day = now().slice(0, 10)
  return (db.prepare(`SELECT COUNT(*) AS c FROM events WHERE received_at LIKE ?
    AND incident_id NOT IN (SELECT id FROM incidents WHERE repo_id = ?)`).get(`${day}%`, SELFTEST_REPO_ID) as { c: number }).c
}
// 停下来等人回答的运行：会话和现场都要留着，清理沙箱目录时跳过
export function waitingRuns(): { session_id: string; worktree: string }[] {
  return db.prepare('SELECT r.session_id, r.worktree FROM questions q JOIN runs r ON r.id = q.run_id').all() as { session_id: string; worktree: string }[]
}
