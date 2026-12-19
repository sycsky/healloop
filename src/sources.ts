import { dotGet, hmacHex, now, safeEqual } from './util.js'
import type { Source, SourceKind } from './types.js'
import { L } from './i18n.js'

// 各监控平台推来的数据格式不同，这里统一成「服务名 / 错误信息 / 级别 / 堆栈」，
// payload 只保留排查有用的字段：它会进入提示词，原样存 Sentry 事件会塞满面包屑和请求头

export const SOURCE_KINDS: SourceKind[] = ['generic', 'sentry', 'alertmanager', 'otlp']

export interface LogItem {
  service: string
  message: string
  level: string
  stack: string
  payload: unknown
}

export interface Parsed {
  items: LogItem[]
  // 不是错误事件（安装回调、已恢复的告警等），直接返回 200 不建事件
  ignored?: string
}

type Header = (name: string) => string | undefined

// 每个日志源最近一次收到的请求，不落库、重启清空。接入时靠它回答「请求到了没有、为什么没建事件」
export interface SourceRequest {
  at: string
  ok: boolean
  status: number
  note: string
  created: number
  merged: number
}
const lastRequests = new Map<string, SourceRequest>()
export function noteRequest(id: string, r: Omit<SourceRequest, 'at' | 'created' | 'merged'> & Partial<Pick<SourceRequest, 'created' | 'merged'>>): void {
  lastRequests.set(id, { created: 0, merged: 0, ...r, at: now() })
}
export const lastRequest = (id: string): SourceRequest | null => lastRequests.get(id) ?? null

// 校验没通过时告诉用户该查哪里
export function rejectNote(kind: SourceKind): string {
  if (kind === 'sentry') return '签名不对：密钥要填这个 Sentry 集成页面上的 Client Secret；用旧版 WebHooks 插件时密钥请留空'
  if (kind === 'alertmanager' || kind === 'otlp') return '令牌不对：请求头要带 Authorization: Bearer <令牌>，令牌和这里填的一致'
  return '签名不对：请求头 X-Signature 要等于 sha256=HMAC-SHA256(密钥, 原始请求体)'
}

const MAX_ITEMS = 100
const MAX_FRAMES = 20

export function verifySource(source: Source, raw: string, header: Header): boolean {
  if (!source.secret) return true
  const hmacOk = (sig: string | undefined) => !!sig && safeEqual(sig.trim().replace(/^sha256=/, ''), hmacHex(source.secret, raw))
  const bearerOk = () => {
    const m = (header('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
    return !!m && safeEqual(m[1].trim(), source.secret)
  }
  switch (source.kind) {
    case 'sentry': return hmacOk(header('sentry-hook-signature')) || hmacOk(header('x-signature'))
    // Alertmanager、Grafana 和 OTel Collector 只能带固定请求头，算不了 HMAC
    case 'alertmanager':
    case 'otlp': return bearerOk() || hmacOk(header('x-signature'))
    default: return hmacOk(header('x-signature'))
  }
}

export function parseSource(source: Source, payload: any, header: Header): Parsed {
  switch (source.kind) {
    case 'sentry': return parseSentry(payload, header('sentry-hook-resource') ?? '')
    case 'alertmanager': return parseAlertmanager(source, payload)
    case 'otlp': return parseOtlp(payload)
    default: return parseGeneric(source, payload)
  }
}

function parseGeneric(source: Source, payload: any): Parsed {
  const m = { service: 'service', message: 'message', level: 'level', stack: 'stack', ...source.mapping }
  const items = (Array.isArray(payload) ? payload.slice(0, MAX_ITEMS) : [payload]).map((p: any) => ({
    service: str(dotGet(p, m.service)) || 'unknown',
    message: str(dotGet(p, m.message)) || JSON.stringify(p).slice(0, 500),
    level: str(dotGet(p, m.level)) || 'error',
    stack: str(dotGet(p, m.stack)),
    payload: p
  }))
  return { items }
}

const str = (v: unknown): string => v == null ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)

// ---------- Sentry ----------
// 支持两种来源：Internal Integration（请求头 Sentry-Hook-Resource）和旧版 WebHooks 插件（自建 Sentry 常用）

function parseSentry(payload: any, resource: string): Parsed {
  if (resource === 'installation' || resource === 'metric_alert' || resource === 'comment' || resource === 'seer') {
    return { items: [], ignored: `Sentry ${resource} 回调，不是错误事件` }
  }
  if (resource === 'issue') {
    if (payload?.action !== 'created') return { items: [], ignored: `Sentry issue.${payload?.action ?? '?'}，只处理新建` }
    const issue = payload?.data?.issue
    if (!issue) return { items: [], ignored: '没有 issue 数据' }
    return { items: [sentryIssue(issue)] }
  }
  // event_alert 在 data.event，error 在 data.error，旧版插件在 event（项目信息在顶层）
  const ev = payload?.data?.event ?? payload?.data?.error ?? payload?.event
  if (!ev || typeof ev !== 'object') return { items: [], ignored: '没有找到 Sentry 事件数据' }
  return { items: [sentryEvent(ev, payload)] }
}

function sentryTags(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (Array.isArray(raw)) {
    for (const t of raw) {
      if (Array.isArray(t) && t.length >= 2) out[String(t[0])] = String(t[1])
      else if (t && typeof t === 'object' && 'key' in t) out[String((t as any).key)] = String((t as any).value)
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) out[k] = String(v)
  }
  return out
}

function sentryFrame(f: any): string {
  const where = `${f.filename || f.abs_path || f.module || '?'}${f.lineno != null ? `:${f.lineno}` : ''}`
  const fn = f.module && f.filename && !String(f.filename).includes('/') && f.function ? `${f.module}.${f.function}` : (f.function || '?')
  return `    at ${fn} (${where})${f.context_line ? `\n        ${String(f.context_line).trim().slice(0, 200)}` : ''}`
}

function sentryStack(ev: any): string {
  const values: any[] = Array.isArray(ev?.exception?.values) ? ev.exception.values : Array.isArray(ev?.exception) ? ev.exception : []
  if (!values.length) return ''
  // values 由早到晚排列，最后一个是最外层抛出的异常；照 Java 的习惯外层在前、根因用 Caused by 往后排
  return values.slice().reverse().map((v, i) => {
    const frames: any[] = Array.isArray(v?.stacktrace?.frames) ? v.stacktrace.frames : []
    const inApp = frames.filter(f => f?.in_app)
    // 帧由外到内排列，最近调用在最后；有业务代码帧时只列业务代码
    const shown = (inApp.length ? inApp : frames).slice(-MAX_FRAMES).reverse()
    const head = `${i ? 'Caused by: ' : ''}${v?.type ?? 'Error'}${v?.value ? `: ${v.value}` : ''}`
    const omitted = frames.length - shown.length
    return [head, ...shown.map(sentryFrame), ...(omitted > 0 ? [L({ zh: `    …另有 ${omitted} 帧（第三方库或更早的调用）`, en: `    …${omitted} more frame${omitted === 1 ? '' : 's'} (third-party code or earlier calls)` })] : [])].join('\n')
  }).join('\n')
}

function sentryEvent(ev: any, outer: any): LogItem {
  const tags = sentryTags(ev.tags)
  const values: any[] = Array.isArray(ev?.exception?.values) ? ev.exception.values : []
  const top = values[values.length - 1]
  const message = String(ev.title || (top ? `${top.type ?? 'Error'}${top.value ? `: ${top.value}` : ''}` : '')
    || ev.logentry?.formatted || ev.message || outer?.message || L({ zh: 'Sentry 事件', en: 'Sentry event' }))
  // 事件的 API 地址里带项目 slug：/api/0/projects/<org>/<project>/events/<id>/
  const project = outer?.project_slug || (typeof outer?.project === 'string' ? outer.project : '')
    || String(ev.url ?? '').match(/\/projects\/[^/]+\/([^/]+)\//)?.[1] || ''
  const stack = sentryStack(ev)
  return {
    service: project || tags.service || 'sentry',
    message,
    level: String(ev.level || outer?.level || 'error'),
    stack,
    payload: compact({
      source: 'sentry',
      title: message,
      culprit: ev.culprit || outer?.culprit,
      url: ev.web_url || outer?.url || ev.issue_url,
      environment: ev.environment || tags.environment,
      release: ev.release || tags.release,
      platform: ev.platform,
      transaction: ev.transaction || tags.transaction,
      request: ev.request?.url ? `${ev.request.method ?? ''} ${ev.request.url}`.trim() : undefined,
      tags: Object.fromEntries(Object.entries(tags).filter(([k]) => !['environment', 'release', 'transaction'].includes(k)).slice(0, 20)),
      stack
    })
  }
}

function sentryIssue(issue: any): LogItem {
  const meta = issue.metadata ?? {}
  const stack = meta.function || meta.filename ? `${meta.type ?? 'Error'}: ${meta.value ?? ''}\n    at ${meta.function ?? '?'} (${meta.filename ?? '?'})` : ''
  return {
    service: issue.project?.slug || 'sentry',
    message: String(issue.title || `${meta.type ?? 'Error'}: ${meta.value ?? ''}`),
    level: String(issue.level || 'error'),
    stack,
    payload: compact({
      source: 'sentry',
      title: issue.title,
      culprit: issue.culprit,
      url: issue.web_url || issue.permalink,
      shortId: issue.shortId,
      platform: issue.platform,
      stack
    })
  }
}

// ---------- Prometheus Alertmanager / Grafana 告警 ----------
// 两者 webhook 格式相同：alerts 数组，每条带 labels 和 annotations。字段映射作用在单条告警上

const ALERT_SERVICE_LABELS = ['service', 'service_name', 'app', 'application', 'job', 'container', 'namespace']

function parseAlertmanager(source: Source, payload: any): Parsed {
  const alerts: any[] = Array.isArray(payload?.alerts) ? payload.alerts : []
  if (!alerts.length) return { items: [], ignored: '没有 alerts 数组，不是 Alertmanager / Grafana 告警格式' }
  const firing = alerts.filter(a => (a?.status ?? payload.status) !== 'resolved').slice(0, MAX_ITEMS)
  if (!firing.length) return { items: [], ignored: '告警已恢复' }
  const m = source.mapping
  const items = firing.map(a => {
    const labels: Record<string, string> = a.labels ?? {}
    const ann: Record<string, string> = a.annotations ?? {}
    const message = str(m.message ? dotGet(a, m.message) : '') || ann.summary || ann.message || ann.description || labels.alertname || 'Alert'
    const detail = ann.description && ann.description !== message ? ann.description : ''
    return {
      service: str(m.service ? dotGet(a, m.service) : '') || ALERT_SERVICE_LABELS.map(k => labels[k]).find(Boolean) || labels.alertname || 'unknown',
      message,
      level: str(m.level ? dotGet(a, m.level) : '') || labels.severity || 'error',
      stack: str(m.stack ? dotGet(a, m.stack) : '') || detail,
      payload: compact({
        source: 'alertmanager',
        alertname: labels.alertname,
        labels,
        annotations: ann,
        startsAt: a.startsAt,
        url: a.generatorURL,
        dashboard: a.dashboardURL || a.panelURL,
        value: a.valueString
      })
    }
  })
  return { items }
}

// ---------- OpenTelemetry（OTLP/HTTP JSON 日志） ----------
// Collector 的 otlphttp 导出器需设 encoding: json。只取 ERROR 及以上、或带异常属性的日志

const SEVERITY_BASE: Record<string, number> = { TRACE: 1, DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17, FATAL: 21 }

function severityNumber(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string') {
    if (/^\d+$/.test(v)) return Number(v)
    const m = v.match(/SEVERITY_NUMBER_(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)(\d)?/)
    if (m) return SEVERITY_BASE[m[1]] + (m[2] ? Number(m[2]) - 1 : 0)
  }
  return 0
}

function anyValue(v: any): unknown {
  if (!v || typeof v !== 'object') return v
  if ('stringValue' in v) return v.stringValue
  if ('intValue' in v) return Number(v.intValue)
  if ('doubleValue' in v) return v.doubleValue
  if ('boolValue' in v) return v.boolValue
  if ('arrayValue' in v) return (v.arrayValue?.values ?? []).map(anyValue)
  if ('kvlistValue' in v) return attrs(v.kvlistValue?.values)
  if ('bytesValue' in v) return v.bytesValue
  return null
}

function attrs(list: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (Array.isArray(list)) for (const kv of list) if (kv?.key) out[kv.key] = anyValue(kv.value)
  return out
}

function parseOtlp(payload: any): Parsed {
  const items: LogItem[] = []
  let total = 0
  for (const rl of Array.isArray(payload?.resourceLogs) ? payload.resourceLogs : []) {
    const res = attrs(rl?.resource?.attributes)
    for (const sl of Array.isArray(rl?.scopeLogs) ? rl.scopeLogs : []) {
      for (const rec of Array.isArray(sl?.logRecords) ? sl.logRecords : []) {
        total++
        if (items.length >= MAX_ITEMS) continue
        const a = attrs(rec?.attributes)
        const sev = severityNumber(rec?.severityNumber)
        const text = String(rec?.severityText ?? '')
        const hasException = a['exception.type'] != null || a['exception.message'] != null || a['exception.stacktrace'] != null
        const isError = sev ? sev >= SEVERITY_BASE.ERROR : /err|fatal|crit|alert|emerg/i.test(text)
        if (!isError && !hasException) continue
        const body = anyValue(rec?.body)
        const bodyText = str(body)
        const exc = hasException ? `${a['exception.type'] ?? 'Error'}${a['exception.message'] != null ? `: ${a['exception.message']}` : ''}` : ''
        const stack = str(a['exception.stacktrace'])
        const { 'exception.stacktrace': _, ...rest } = a
        items.push({
          service: str(res['service.name']) || 'unknown',
          message: exc || bodyText || L({ zh: 'OTLP 日志', en: 'OTLP log' }),
          level: text || (sev >= SEVERITY_BASE.FATAL ? 'fatal' : 'error'),
          stack,
          payload: compact({
            source: 'otlp',
            resource: res,
            scope: sl?.scope?.name,
            severity: text || sev,
            body: exc && bodyText && bodyText !== exc ? bodyText.slice(0, 1000) : undefined,
            attributes: rest,
            traceId: rec?.traceId || undefined,
            spanId: rec?.spanId || undefined,
            stack
          })
        })
      }
    }
  }
  if (!items.length) return { items: [], ignored: total ? (total === 1 ? '这条日志低于 ERROR 级别' : `${total} 条日志都低于 ERROR 级别`) : '没有 resourceLogs，不是 OTLP 日志格式' }
  return { items }
}

// 去掉空字段，避免提示词里一堆 null
function compact(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) =>
    v != null && v !== '' && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length)))
}
