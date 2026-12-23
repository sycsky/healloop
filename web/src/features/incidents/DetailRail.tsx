import { useMemo, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { SELFTEST_REPO_ID, type AuditRow, type EventRow, type Incident, type Repo, type TicketView } from '@/api'
import { buildActivity } from '@/lib/activity'
import { POLICY_LABEL, type Tone } from '@/lib/status'
import { dateTime, relativeTime } from '@/lib/time'
import { cn, parseJson, prNumber } from '@/lib/utils'
import { Card } from '@/components/ui/card'
import { t } from '@/i18n'

const Row = ({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) => (
  <>
    <dt className="text-fg-3">{label}</dt>
    <dd className={cn('m-0 min-w-0 [overflow-wrap:anywhere]', mono && 'font-mono text-xs leading-5')}>{children}</dd>
  </>
)

export function DetailsCard({ inc, repo, ticket }: { inc: Incident; repo?: Repo; ticket: TicketView | null }) {
  const selftest = inc.repo_id === SELFTEST_REPO_ID
  return (
    <Card className="p-4">
      <h2 className="m-0 mb-3 text-[13px] font-semibold text-fg-2">{t('详情')}</h2>
      <dl className="m-0 grid grid-cols-[minmax(64px,max-content)_1fr] gap-x-3 gap-y-2.5 text-[13px]">
        {ticket && <Row label={t('工单号')} mono>{ticket.external_id}</Row>}
        {ticket && (
          <Row label={t('来自')}>
            {ticket.source
              ? <Link to="/sources/$id" params={{ id: ticket.source.id }} search={{ setup: false }} className="text-fg hover:text-accent-fg">{ticket.source.name}</Link>
              : <span className="text-fg-3">{t('日志源已删除')}</span>}
          </Row>
        )}
        <Row label={t('服务')}>{inc.service}</Row>
        <Row label={t('仓库@@one')}>
          {selftest ? t('链路自检') : repo
            ? <Link to="/repos" className="text-fg hover:text-accent-fg">{repo.name}</Link>
            : <span className="text-fg-3">{t('未绑定')}</span>}
        </Row>
        {repo && !selftest && <Row label={t('策略')}>{POLICY_LABEL[repo.policy] ?? repo.policy}</Row>}
        <Row label={t('分支')} mono>{inc.branch || <span className="font-sans text-fg-3">—</span>}</Row>
        {inc.pr_url && (
          <Row label="PR">
            <a href={inc.pr_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-fg">
              {prNumber(inc.pr_url) ? `#${prNumber(inc.pr_url)}` : t('打开')}
              <ExternalLink className="size-3" aria-hidden />
            </a>
          </Row>
        )}
        {inc.kind === 'task' ? <Row label={t('类型')}>{t('需求')}</Row> : !ticket && <Row label={t('出现')}>{t('{n} 次', { n: inc.event_count })}</Row>}
        <Row label={inc.kind === 'task' ? t('提交时间') : ticket ? t('收到时间') : t('首次')}>{dateTime(inc.created_at)}</Row>
        <Row label={t('最近')}>{dateTime(inc.updated_at)}</Row>
        {inc.kind !== 'task' && !ticket && <Row label={t('指纹')} mono>{inc.fingerprint}</Row>}
        <Row label="ID" mono>{inc.id}</Row>
      </dl>
    </Card>
  )
}

// 各种来源把堆栈放在不同字段，挑最像的一个
export function stackOf(e: EventRow): string {
  const p = parseJson<Record<string, unknown>>(e.payload)
  const pick = (o: unknown): string => {
    if (!o || typeof o !== 'object') return ''
    for (const k of ['stack', 'stacktrace', 'stack_trace', 'traceback', 'exception.stacktrace']) {
      const v = (o as Record<string, unknown>)[k]
      if (typeof v === 'string' && v.trim()) return v
    }
    return ''
  }
  return pick(p) || pick(p?.error) || pick(p?.exception) || pick(p?.attributes) || ''
}

export function SampleCard({ events }: { events: EventRow[] }) {
  const e = events[0]
  if (!e) return null
  const stack = stackOf(e)
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="m-0 flex-1 text-[13px] font-semibold text-fg-2">{t('报错样本')}</h2>
        <span className="text-xs text-fg-3">{relativeTime(e.received_at)}</span>
      </div>
      <pre className="m-0 max-h-80 overflow-auto rounded-lg border border-line bg-code p-3 font-mono text-[11.5px] leading-[18px] whitespace-pre-wrap break-all text-fg-soft">
        <span className="text-bad">{e.message}</span>
        {stack && !stack.startsWith(e.message) && '\n'}
        {stack && <span className="text-fg-2">{stack.startsWith(e.message) ? stack.slice(e.message.length) : stack}</span>}
      </pre>
    </Card>
  )
}

const DOT: Record<Tone, string> = { accent: 'bg-accent', ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', muted: 'bg-fg-3' }
const LIMIT = 12

export function ActivityCard({ audit }: { audit: AuditRow[] }) {
  const items = useMemo(() => buildActivity(audit).reverse(), [audit])
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, LIMIT)
  return (
    <Card className="p-4">
      <h2 className="m-0 mb-3 text-[13px] font-semibold text-fg-2">{t('活动')}</h2>
      {items.length === 0 && <div className="text-[13px] text-fg-3">{t('还没有记录')}</div>}
      <ol className="m-0 list-none p-0">
        {shown.map((a, i) => (
          <li key={a.id + i} className="relative flex gap-3 pb-3.5 last:pb-0">
            {i < shown.length - 1 && <span className="absolute top-3 bottom-0 left-[3px] w-px bg-line-strong" aria-hidden />}
            <span className={cn('relative mt-[7px] size-[7px] shrink-0 rounded-full', DOT[a.tone])} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere]">
                  {a.href ? <a href={a.href} target="_blank" rel="noreferrer" className="text-fg hover:text-accent-fg">{a.text}</a> : a.text}
                </span>
                <time dateTime={a.at} title={dateTime(a.at)} className="shrink-0 text-xs text-fg-3">{relativeTime(a.at)}</time>
              </div>
              {a.detail && <div className="mt-0.5 line-clamp-3 text-xs leading-relaxed text-fg-3 [overflow-wrap:anywhere]" title={a.detail}>{a.detail}</div>}
            </div>
          </li>
        ))}
      </ol>
      {items.length > LIMIT && (
        <button onClick={() => setAll(v => !v)} className="mt-3 text-xs text-fg-2 hover:text-fg">
          {all ? t('收起') : t('显示全部 {n} 条', { n: items.length })}
        </button>
      )}
    </Card>
  )
}
