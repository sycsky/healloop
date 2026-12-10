import { spawn } from 'node:child_process'
import { writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { audit, getRepo } from './db.js'
import { tail } from './util.js'
import type { Repo, ToolDef } from './types.js'

const MAX_ROWS = 200
const MAX_OUTPUT = 12_000

export function toolSchemas(tools: ToolDef[]): { name: string; description: string; inputSchema: object }[] {
  return tools.map(t => ({
    name: t.name,
    description: t.description || defaultDesc(t.type),
    inputSchema: schemaFor(t.type, t.config)
  }))
}

function defaultDesc(type: string): string {
  if (type === 'db_query') return '对线上数据库执行只读 SQL 查询，用于验证数据状态假设'
  if (type === 'log_query') return '查询生产日志，按关键词/请求ID/时间窗拉取完整错误链路上下文'
  if (type === 'custom') return '自定义工具（AI 编写脚本，从仓库环境变量读取配置）'
  return '对配置的 HTTP 端点发起只读 GET 请求，探活或复现接口行为'
}

function schemaFor(type: string, cfg?: Record<string, any>): object {
  if (type === 'custom') return cfg?.schema ?? { type: 'object', properties: {}, additionalProperties: true }
  if (type === 'db_query') {
    return { type: 'object', properties: { sql: { type: 'string', description: '只读 SQL（SELECT/WITH/SHOW/DESCRIBE/EXPLAIN），禁止写操作' } }, required: ['sql'] }
  }
  if (type === 'log_query') {
    return {
      type: 'object',
      properties: {
        query: { type: 'string', description: '查询关键词或请求ID/traceId' },
        limit: { type: 'number', description: '返回条数上限，默认50' },
        start: { type: 'string', description: '起始时间（ISO 或相对如 -1h），可选' },
        end: { type: 'string', description: '结束时间，可选' }
      },
      required: ['query']
    }
  }
  return { type: 'object', properties: { path: { type: 'string', description: '附加路径，可选' }, query: { type: 'string', description: '查询字符串，可选' } } }
}

function assertReadOnly(sql: string): string {
  const s = sql.trim().replace(/;+\s*$/, '')
  if (/;/.test(s)) throw new Error('不允许多语句查询')
  if (!/^(select|with|show|describe|desc|explain)\b/i.test(s)) {
    throw new Error('只允许只读查询（SELECT/WITH/SHOW/DESCRIBE/EXPLAIN）')
  }
  if (/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|call|exec|execute|merge|replace|load|copy|into|vacuum|reindex|attach|detach)\b/i.test(s)) {
    throw new Error('检测到写操作/危险关键字，已拒绝')
  }
  return s
}

async function dbQuery(cfg: Record<string, any>, args: any): Promise<string> {
  const sql = assertReadOnly(String(args.sql ?? ''))
  const engine = cfg.engine === 'postgres' ? 'postgres' : 'mysql'
  const conn = {
    host: cfg.host, port: Number(cfg.port) || (engine === 'postgres' ? 5432 : 3306),
    user: cfg.user, password: cfg.password, database: cfg.database
  }
  if (engine === 'postgres') {
    const { Client } = await import('pg')
    const client = new Client({ ...conn, connectionTimeoutMillis: 6000, statement_timeout: 10_000 })
    await client.connect()
    try {
      await client.query('START TRANSACTION READ ONLY')
      const res = await client.query(sql)
      await client.query('COMMIT')
      return JSON.stringify(res.rows.slice(0, MAX_ROWS), null, 2)
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      await client.end().catch(() => {})
    }
  }
  const mysql = await import('mysql2/promise')
  const c = await mysql.createConnection({ ...conn, connectTimeout: 6000, multipleStatements: false })
  try {
    const [rows] = await c.query({ sql, timeout: 10_000 })
    return JSON.stringify(Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : rows, null, 2)
  } finally {
    await c.end().catch(() => {})
  }
}

function parseTime(v: string | undefined, fallback: number): number {
  if (!v) return fallback
  const rel = v.match(/^-(\d+)([smhd])$/)
  if (rel) {
    const mult = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[rel[2]]!
    return Date.now() - Number(rel[1]) * mult
  }
  const t = Date.parse(v)
  return Number.isNaN(t) ? fallback : t
}

async function logQuery(cfg: Record<string, any>, args: any): Promise<string> {
  const query = String(args.query ?? '')
  const limit = Math.min(Number(args.limit) || 50, 200)
  const backend = cfg.backend || 'http'
  const headers: Record<string, string> = { ...(cfg.headers || {}) }
  if (backend === 'loki') {
    const end = parseTime(args.end, Date.now())
    const start = parseTime(args.start, end - 3_600_000)
    const url = `${cfg.url.replace(/\/+$/, '')}/loki/api/v1/query_range?query=${encodeURIComponent(query)}&limit=${limit}&start=${start * 1e6}&end=${end * 1e6}`
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`Loki HTTP ${res.status}: ${tail(await res.text(), 300)}`)
    const j = await res.json() as any
    const lines: string[] = []
    for (const stream of j.data?.result ?? []) {
      for (const [ts, line] of stream.values ?? []) {
        lines.push(`${new Date(Number(ts) / 1e6).toISOString()} ${JSON.stringify(stream.stream ?? {})} ${line}`)
      }
    }
    return lines.slice(0, limit).join('\n') || '（无匹配日志）'
  }
  if (backend === 'elasticsearch') {
    const url = `${cfg.url.replace(/\/+$/, '')}/${cfg.index || '*'}/_search`
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ size: limit, query: { query_string: { query } }, sort: [{ '@timestamp': { order: 'desc', unmapped_type: 'date' } }] }),
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`ES HTTP ${res.status}: ${tail(await res.text(), 300)}`)
    const j = await res.json() as any
    const hits = (j.hits?.hits ?? []).map((h: any) => JSON.stringify(h._source ?? h))
    return hits.join('\n') || '（无匹配日志）'
  }
  const qp = cfg.queryParam || 'q'
  const sep = cfg.url.includes('?') ? '&' : '?'
  const url = `${cfg.url}${sep}${qp}=${encodeURIComponent(query)}&limit=${limit}`
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`日志接口 HTTP ${res.status}: ${tail(await res.text(), 300)}`)
  return tail(await res.text(), MAX_OUTPUT)
}

async function httpProbe(cfg: Record<string, any>, args: any): Promise<string> {
  let url = cfg.url
  if (args.path) url = url.replace(/\/+$/, '') + '/' + String(args.path).replace(/^\/+/, '')
  if (args.query) url += (url.includes('?') ? '&' : '?') + String(args.query)
  const res = await fetch(url, { headers: cfg.headers || {}, signal: AbortSignal.timeout(15_000), redirect: 'follow' })
  const body = await res.text()
  return `HTTP ${res.status}\n${tail(body, MAX_OUTPUT)}`
}

async function customTool(repo: Repo, cfg: Record<string, any>, args: any): Promise<string> {
  const script = String(cfg.script ?? '')
  if (!script.trim()) throw new Error('自定义工具脚本为空')
  const file = join(tmpdir(), `ad-tool-${randomBytes(6).toString('hex')}.mjs`)
  writeFileSync(file, script)
  try {
    const result = await new Promise<{ out: string; err: string; code: number }>((resolve, reject) => {
      const child = spawn(process.execPath, [file], {
        env: { ...process.env, ...repo.env, TOOL_ARGS: JSON.stringify(args ?? {}) },
        windowsHide: true
      })
      let out = ''
      let err = ''
      const timer = setTimeout(() => child.kill('SIGKILL'), 30_000)
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { err += d })
      child.on('close', code => { clearTimeout(timer); resolve({ out, err, code: code ?? -1 }) })
      child.on('error', e => { clearTimeout(timer); reject(e) })
    })
    if (result.code !== 0) throw new Error(`脚本退出码 ${result.code}: ${tail(result.err || result.out, 600)}`)
    return result.out.trim() || '（脚本无输出）'
  } finally {
    try { unlinkSync(file) } catch { /* ignore */ }
  }
}

export async function executeTool(repo: Repo, name: string, args: any): Promise<{ ok: boolean; output: string }> {
  const tool = repo.tools.find(t => t.name === name)
  if (!tool) return { ok: false, output: `工具 ${name} 不存在` }
  try {
    let out: string
    if (tool.type === 'db_query') out = await dbQuery(tool.config, args)
    else if (tool.type === 'log_query') out = await logQuery(tool.config, args)
    else if (tool.type === 'http_probe') out = await httpProbe(tool.config, args)
    else if (tool.type === 'custom') out = await customTool(repo, tool.config, args)
    else return { ok: false, output: `未知工具类型 ${tool.type}` }
    audit('tools', 'tool_call', { repo: repo.id, tool: name, args, ok: true })
    return { ok: true, output: tail(out, MAX_OUTPUT) }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    audit('tools', 'tool_call', { repo: repo.id, tool: name, args, ok: false, error: msg })
    return { ok: false, output: msg }
  }
}

export function repoFromCwd(cwd: string): Repo | null {
  const m = cwd.replace(/\\/g, '/').match(/workspaces\/([^/]+)/)
  if (!m) return null
  return getRepo(m[1])
}