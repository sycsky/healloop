import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

// 指标卡：名称 · 数值 · 和上一个同长周期比的变化 · 底部一行（迷你趋势线、进度条或说明）

export function StatTile({ icon, label, value, delta, foot, title }: {
  icon: ReactNode; label: string; value: ReactNode; delta?: ReactNode; foot?: ReactNode; title?: string
}) {
  return (
    <section className="flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-surface p-4 max-md:p-3.5" title={title}>
      <h3 className="m-0 flex items-start gap-1.5 text-[13px] font-normal text-fg-2 [&>svg]:mt-[3px] [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-accent-fg md:[&>svg]:hidden">{icon}{label}</h3>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[28px] leading-tight font-semibold tracking-tight">{value}</span>
        {delta}
      </div>
      <div className="flex min-h-7 items-end text-xs text-fg-3">{foot}</div>
    </section>
  )
}

// 变化量：good 表示这个方向是好事（修复率上升是好事，新问题、修复用时上升不是）
// good 不传：只是多了或少了，说不上好坏（比如问题数、花费跟着量走）
export function Delta({ diff, good, text, vs }: { diff: number; good?: boolean; text: string; vs: string }) {
  if (!Number.isFinite(diff)) return null
  const tone = diff === 0 || good == null ? 'text-fg-3' : good ? 'text-ok' : 'text-bad'
  return <span className={cn('text-xs', tone)} title={t('和{vs}比', { vs })}>{diff === 0 ? t('持平') : text}</span>
}

// 迷你趋势线：灰色线，最后一个点（今天）用强调色
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 26 - (v / max) * 22] as const)
  const [lx, ly] = pts[pts.length - 1]
  return (
    <div className="relative h-7 w-full" role="img" aria-label={label}>
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <polyline points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke="var(--color-fg-3)" strokeWidth="1.5"
          strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity="0.7" />
      </svg>
      <span className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-surface" style={{ left: `${lx}%`, top: `${(ly / 28) * 100}%` }} />
    </div>
  )
}

// 进度条：用量到 80% 变黄、到 100% 变红；底色是同色系的暗一档
export function Meter({ ratio, label }: { ratio: number; label: string }) {
  const pct = Math.min(1, Math.max(0, ratio))
  const [fill, track] = ratio >= 1 ? ['bg-bad', 'bg-bad/15'] : ratio >= 0.8 ? ['bg-warn', 'bg-warn/15'] : ['bg-accent', 'bg-accent/15']
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full', track)} role="meter" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
      <div className={cn('h-full rounded-full', fill)} style={{ width: `${pct * 100}%` }} />
    </div>
  )
}
