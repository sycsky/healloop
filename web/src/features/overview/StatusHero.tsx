import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { Overview } from '@/api'
import { useHealth } from '@/lib/queries'
import { relativeTime } from '@/lib/time'
import type { Tone } from '@/lib/status'
import { cn } from '@/lib/utils'
import { t, tServer } from '@/i18n'
import { Logo } from '@/components/layout/Logo'
import { RowStatus } from '@/components/ui/chip'
import { createdToday } from './OutcomeChart'

const LOOK: Record<Exclude<Tone, 'muted'>, { wash: string; tile: string }> = {
  bad: { wash: 'from-bad/[0.08]', tile: 'border-bad/30 bg-bad/12 text-bad' },
  warn: { wash: 'from-warn/[0.08]', tile: 'border-warn/30 bg-warn/12 text-warn' },
  accent: { wash: 'from-accent/[0.08]', tile: 'border-accent/30 bg-accent/12 text-accent-fg' },
  ok: { wash: 'from-ok/[0.08]', tile: 'border-ok/30 bg-ok/12 text-ok' }
}

// 手机上概览的第一张卡：一眼看出现在要不要管，要管的几件直接列在下面。电脑上是页头那句话加「需要你处理」
export function StatusHero({ data }: { data: Overview }) {
  const stopped = !!useHealth().data?.killSwitch
  const { attention, attentionTotal: todo, waiting } = data
  const active = data.active.length
  const look = LOOK[stopped ? 'bad' : todo ? 'warn' : active ? 'accent' : 'ok']
  const title = stopped ? t('已停机，不会自动修复')
    : todo ? t('{n} 个事件等你处理', { n: todo })
      : active ? t('正在处理 {n} 个事件', { n: active }) : t('没有要你处理的事件@@title')
  const text = stopped ? t('新的报错只记录。点右上角的「已停机」可以恢复。') : [
    waiting ? t('{n} 个在等你回答', { n: waiting }) : '',
    todo && active ? t('{n} 个正在处理', { n: active }) : '',
    t('今天新增 {n} 个问题', { n: createdToday(data.series) })
  ].filter(Boolean).join(t('，@@join'))
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface md:hidden">
      <div className={cn('flex items-center gap-3.5 bg-linear-to-b to-transparent p-4', look.wash)}>
        <Logo className={cn('size-13 rounded-2xl border [&_svg]:size-6', look.tile)} />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-xl leading-snug font-semibold tracking-tight">{title}</h2>
          <p className="m-0 mt-0.5 text-[13px] text-fg-2">{text}</p>
        </div>
      </div>
      {attention.length > 0 && (
        <ul className="m-0 list-none divide-y divide-surface-3 border-t border-surface-3 p-0">
          {attention.map(({ incident: inc, reason }) => (
            <li key={inc.id}>
              <Link to="/incidents/$id" params={{ id: inc.id }} className="flex items-center gap-3 px-4 py-3 text-fg no-underline active:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{inc.title}</span>
                  <span className="mt-0.5 block truncate text-xs text-fg-3">{inc.service} · {reason ? tServer(reason) : relativeTime(inc.updated_at)}</span>
                </span>
                <RowStatus status={inc.status} ticket={inc.ticket} />
              </Link>
            </li>
          ))}
          {todo > attention.length && (
            <li>
              <Link to="/incidents" search={{ tab: 'attention' }} className="flex h-11 items-center justify-between px-4 text-[13px] font-medium text-accent-fg no-underline active:bg-surface-2">
                {t('全部 {n} 个', { n: todo })}<ChevronRight className="size-4" aria-hidden />
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
