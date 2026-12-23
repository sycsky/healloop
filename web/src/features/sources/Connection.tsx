import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, Check, CircleSlash, Radio } from 'lucide-react'
import type { SourceDetail, SourceView } from '@/api'
import { useNow } from '@/lib/hooks'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { t, tr, tServer } from '@/i18n'

export type ConnState = 'off' | 'waiting' | 'rejected' | 'ignored' | 'ok'

// 最近一次请求比最近一条报错新时，以请求的结果为准：被拒绝或没建事件都要提示
export function connState(s: SourceView): ConnState {
  if (!s.enabled) return 'off'
  const req = s.last_request
  const last = s.stats.last_at
  if (req && (!last || Date.parse(req.at) > Date.parse(last))) {
    if (!req.ok) return 'rejected'
    if (req.created + req.merged === 0) return 'ignored'
  }
  return last ? 'ok' : 'waiting'
}

export const CONN_LABEL: Record<ConnState, { label: string; dot: string; text: string }> = {
  off: { label: t('已停用'), dot: 'bg-fg-3', text: 'text-fg-3' },
  waiting: { label: t('还没收到'), dot: 'bg-fg-3', text: 'text-fg-2' },
  rejected: { label: t('请求被拒绝'), dot: 'bg-bad', text: 'text-bad' },
  ignored: { label: t('请求没建事件'), dot: 'bg-warn', text: 'text-warn' },
  ok: { label: t('正常'), dot: 'bg-ok', text: 'text-ok' }
}

function Panel({ tone, icon, title, children }: { tone: 'ok' | 'bad' | 'warn' | 'muted'; icon: ReactNode; title: ReactNode; children?: ReactNode }) {
  const toneCls = {
    ok: 'border-ok/30 bg-ok/[0.06] [&_.ic]:text-ok',
    bad: 'border-bad/30 bg-bad/[0.06] [&_.ic]:text-bad',
    warn: 'border-warn/30 bg-warn/[0.06] [&_.ic]:text-warn',
    muted: 'border-line bg-surface [&_.ic]:text-fg-2'
  }[tone]
  return (
    <div className={cn('rounded-xl border p-4', toneCls)} role="status" aria-live="polite">
      <div className="flex items-start gap-3">
        <span className="ic mt-0.5 shrink-0 [&_svg]:size-[18px]">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium">{title}</div>
          {children && <div className="mt-1.5 flex flex-col gap-2 text-[13px] leading-relaxed text-fg-2">{children}</div>}
        </div>
      </div>
    </div>
  )
}

// 各来源的说法：GitHub 发来的是 Issue，业务系统发来的是工单，其余都是报错
const WORDS = {
  error: {
    ignored: t('收到了请求，但里面没有要处理的报错'), ignoredHint: t('连通没问题，等真正的报错来就行'),
    count: (n: number) => t('连通了，24 小时内收到 {n} 条报错', { n }), ok: t('连通了，收到报错'),
    waiting: t('正在等第一条报错…'), waitingHint: t('按接入步骤配置好之后，报错一进来这里就会显示，不用刷新。')
  },
  github: {
    ignored: t('收到了 GitHub 的请求，没有建事件'), ignoredHint: t('连通没问题，等符合条件的 Issue 来就行'),
    count: (n: number) => t('连通了，24 小时内收到 {n} 个 Issue', { n }), ok: t('连通了，收到 Issue'),
    waiting: t('正在等 GitHub 发来请求…'), waitingHint: t('按接入步骤配置好之后，GitHub 发来的请求会显示在这里，不用刷新。')
  },
  ticket: {
    ignored: t('收到了请求，没有新内容要处理'), ignoredHint: t('连通没问题，等新的工单来就行'),
    count: (n: number) => t('连通了，24 小时内收到 {n} 张工单', { n }), ok: t('连通了，收到工单'),
    waiting: t('正在等第一张工单…'), waitingHint: t('按接入步骤对接好之后，工单一发来就会显示在这里，不用刷新。')
  }
}

// 接入状态：等第一条报错、请求被拒绝的原因、已经收到
export function ConnectionStatus({ source, hint, done }: { source: SourceDetail; hint?: ReactNode; done?: ReactNode }) {
  const now = useNow(1000)
  const state = connState(source)
  const words = source.kind === 'github' || source.kind === 'ticket' ? WORDS[source.kind] : WORDS.error
  const req = source.last_request
  const latest = source.events[0]
  if (state === 'off') {
    return <Panel tone="muted" icon={<CircleSlash />} title={t('日志源已停用')}>{t('打到接入地址的请求都会被拒绝。在「设置」里重新启用。')}</Panel>
  }
  if (state === 'rejected' && req) {
    return (
      <Panel tone="bad" icon={<AlertTriangle />} title={tr('收到了请求，但被拒绝了 {status}', { status: <span className="font-mono text-xs font-normal text-fg-3">HTTP {req.status}</span> })}>
        <span className="text-fg">{tServer(req.note)}</span>
        <span className="text-xs text-fg-3">{relativeTime(req.at, now)} · {t('改好后再发一次，这里会自动更新')}</span>
      </Panel>
    )
  }
  if (state === 'ignored' && req) {
    return (
      <Panel tone="warn" icon={<AlertTriangle />} title={words.ignored}>
        <span className="text-fg">{tServer(req.note) || t('没有解析出报错')}</span>
        <span className="text-xs text-fg-3">{relativeTime(req.at, now)} · {words.ignoredHint}</span>
        {hint}
      </Panel>
    )
  }
  if (state === 'ok' && latest) {
    const title = source.stats.events_24h > 1 ? words.count(source.stats.events_24h) : words.ok
    return (
      <Panel tone="ok" icon={<Check />} title={title}>
        <Link to="/incidents/$id" params={{ id: latest.incident_id }}
          className="block rounded-lg border border-line bg-bg/60 px-3 py-2 text-fg no-underline hover:border-line-strong">
          <div className="truncate font-mono text-xs">{latest.message}</div>
          <div className="mt-0.5 text-xs text-fg-3">{[latest.service, source.kind === 'ticket' ? '' : latest.level, relativeTime(latest.received_at, now)].filter(Boolean).join(' · ')}</div>
        </Link>
        {done}
      </Panel>
    )
  }
  return (
    <Panel tone="muted" icon={<Radio className="motion-safe:animate-pulse" />} title={words.waiting}>
      <span>{words.waitingHint}</span>
      {hint}
    </Panel>
  )
}

export function Stepper({ step }: { step: 1 | 2 | 3 }) {
  const steps = [t('选平台'), t('填信息'), t('接入并验证')]
  return (
    <ol aria-label={t('接入步骤')} className="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-2 p-0 text-[13px]">
      {steps.map((s, i) => {
        const n = i + 1
        const state = n < step ? 'done' : n === step ? 'current' : 'todo'
        return (
          <li key={s} className="flex items-center gap-3" aria-current={state === 'current' ? 'step' : undefined}>
            {i > 0 && <span className={cn('h-px w-6 sm:w-10', n <= step ? 'bg-accent/60' : 'bg-line-strong')} aria-hidden />}
            <span className={cn('grid size-6 place-items-center rounded-full border text-xs font-medium',
              state === 'done' && 'border-accent bg-accent text-white',
              state === 'current' && 'border-accent text-accent-fg',
              state === 'todo' && 'border-line-strong text-fg-3')}>
              {state === 'done' ? <Check className="size-3.5" aria-label={t('已完成@@step')} /> : n}
            </span>
            <span className={state === 'todo' ? 'text-fg-3' : 'text-fg'}>{s}</span>
          </li>
        )
      })}
    </ol>
  )
}
