import { useState } from 'react'
import { Table2 } from 'lucide-react'
import type { DayOutcomes } from '@/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'

// 每天新建的事件按处理结果分段堆叠。堆叠顺序固定，颜色在 index.css 的 viz 变量里，做过相邻色的色盲区分校验

export const OUTCOMES = [
  { key: 'fixed', label: t('已修复'), cls: 'bg-viz-fixed' },
  { key: 'active', label: t('处理中'), cls: 'bg-viz-active' },
  { key: 'attention', label: t('待人工'), cls: 'bg-viz-attention' },
  { key: 'failed', label: t('失败@@outcome'), cls: 'bg-viz-failed' },
  { key: 'skipped', label: t('跳过@@outcome'), cls: 'bg-viz-skipped' }
] as const

type Key = typeof OUTCOMES[number]['key']

const total = (d: DayOutcomes) => OUTCOMES.reduce((n, o) => n + d[o.key], 0)

export const createdToday = (series: DayOutcomes[]) => series.length ? total(series[series.length - 1]) : 0

// 纵轴取整到 1 / 2 / 5 × 10ⁿ 的刻度，最多 4 格
function niceMax(max: number): { top: number; step: number } {
  if (max <= 0) return { top: 4, step: 1 }
  const raw = max / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map(m => m * pow).find(s => s >= raw) ?? 10 * pow
  const s = Math.max(1, step)
  return { top: Math.ceil(max / s) * s, step: s }
}

const shortDate = (date: string) => date.slice(5).replace('-', '/')

const PLOT_H = 200
const GAP = 2

function Column({ d, top, label, today, active, onActive }: {
  d: DayOutcomes; top: number; label: string; today: boolean; active: boolean; onActive: (on: boolean) => void
}) {
  const sum = total(d)
  const segs = OUTCOMES.filter(o => d[o.key] > 0)
  const join = t('，@@join')
  const name = t('{day}：{n} 个问题', { day: today ? t('今天') : d.date, n: sum }) + (segs.length ? join + segs.map(o => `${o.label} ${d[o.key]}`).join(join) : '')
  return (
    <button
      type="button"
      aria-label={name}
      onMouseEnter={() => onActive(true)} onMouseLeave={() => onActive(false)}
      onFocus={() => onActive(true)} onBlur={() => onActive(false)}
      className={cn('group relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center rounded-md outline-offset-0', active && 'bg-surface-2')}>
      {/* 自下而上堆叠；除最底下一段，每段下面留 2px 背景色的缝；最上面一段圆角 */}
      <div className="flex w-full max-w-6 flex-col-reverse">
        {segs.map((o, i) => {
          const px = Math.max(3, (d[o.key] / top) * PLOT_H)
          return (
            <div key={o.key}
              className={cn(o.cls, i > 0 && 'border-b-2 border-surface', i === segs.length - 1 && 'rounded-t-[4px]', active && 'brightness-125')}
              style={{ height: px + (i > 0 ? GAP : 0) }} />
          )
        })}
      </div>
      <span className="sr-only">{label}</span>
    </button>
  )
}

// 放在柱子旁边而不是正上方，免得挡住正在看的那根柱子：左半边的柱子放右侧，右半边的放左侧
function Tooltip({ d, today, index, count }: { d: DayOutcomes; today: boolean; index: number; count: number }) {
  const side = (index + 0.5) / count < 0.5
    ? { left: `calc(${((index + 1) / count) * 100}% + 8px)` }
    : { right: `calc(${100 - (index / count) * 100}% + 8px)` }
  return (
    <div role="presentation"
      className="pointer-events-none absolute top-0 z-10 w-max min-w-40 rounded-lg border border-line-strong bg-surface-2 px-3 py-2.5 text-xs shadow-xl shadow-shade"
      style={side}>
      <div className="mb-1.5 flex justify-between text-fg-2"><span>{today ? t('今天') : d.date}</span><span>{t('共 {n}', { n: total(d) })}</span></div>
      {OUTCOMES.map(o => (
        <div key={o.key} className="flex items-center gap-2 py-px">
          <span className={cn('size-2 rounded-[2px]', o.cls)} aria-hidden />
          <span className="w-6 text-right font-semibold text-fg tabular-nums">{d[o.key]}</span>
          <span className="whitespace-nowrap text-fg-2">{o.label}</span>
        </div>
      ))}
    </div>
  )
}

export function OutcomeChart({ series, dim }: { series: DayOutcomes[]; dim?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const max = Math.max(0, ...series.map(total))
  const { top, step } = niceMax(max)
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const every = series.length > 20 ? 5 : series.length > 10 ? 2 : 1
  const last = series.length - 1
  const sums = Object.fromEntries(OUTCOMES.map(o => [o.key, series.reduce((n, d) => n + d[o.key], 0)])) as Record<Key, number>
  const all = OUTCOMES.reduce((n, o) => n + sums[o.key], 0)

  return (
    <div className={cn('flex flex-col gap-4 transition-opacity', dim && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ul className="m-0 flex flex-1 list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-fg-2" aria-label={t('图例')}>
          {OUTCOMES.map(o => (
            <li key={o.key} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-[2px]', o.cls)} aria-hidden />{o.label}</li>
          ))}
        </ul>
        <Button size="sm" variant="ghost" aria-pressed={table} onClick={() => setTable(v => !v)}><Table2 />{table ? t('看图') : t('表格')}</Button>
      </div>

      {table ? (
        <div className="max-h-[260px] overflow-auto rounded-lg border border-line">
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead className="sticky top-0 bg-surface-2 text-xs text-fg-3">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{t('日期')}</th>
                {OUTCOMES.map(o => <th key={o.key} className="px-3 py-2 text-right font-medium">{o.label}</th>)}
                <th className="px-3 py-2 text-right font-medium">{t('合计')}</th>
              </tr>
            </thead>
            <tbody>
              {[...series].reverse().map((d, i) => (
                <tr key={d.date} className="border-t border-surface-3">
                  <td className="px-3 py-1.5 font-mono text-xs text-fg-2">{i === 0 ? t('{date}（今天）', { date: d.date }) : d.date}</td>
                  {OUTCOMES.map(o => <td key={o.key} className={cn('px-3 py-1.5 text-right', !d[o.key] && 'text-fg-3')}>{d[o.key]}</td>)}
                  <td className="px-3 py-1.5 text-right font-medium">{total(d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-3">
          {/* 纵轴刻度 */}
          <div className="relative w-6 shrink-0 font-mono text-[11px] text-fg-3 tabular-nums" style={{ height: PLOT_H }} aria-hidden>
            {ticks.map(v => (
              <span key={v} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: (v / top) * PLOT_H }}>{v}</span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            {/* 网格线：细实线，在柱子下面 */}
            <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: PLOT_H }} aria-hidden>
              {ticks.map(v => (
                <div key={v} className={cn('absolute inset-x-0 h-px', v === 0 ? 'bg-line-strong' : 'bg-surface-3')} style={{ bottom: (v / top) * PLOT_H }} />
              ))}
            </div>
            <div role="group" aria-label={t('近 {n} 天每天新问题的处理结果', { n: series.length })} className="relative flex gap-0.5 sm:gap-1" style={{ height: PLOT_H }}>
              {series.map((d, i) => (
                <Column key={d.date} d={d} top={top} today={i === last} active={hover === i}
                  label={i === last ? t('今天') : shortDate(d.date)}
                  onActive={on => setHover(h => on ? i : h === i ? null : h)} />
              ))}
              {hover != null && <Tooltip d={series[hover]} today={hover === last} index={hover} count={series.length} />}
            </div>
            <div className="mt-2 flex gap-0.5 font-mono text-[11px] text-fg-3 sm:gap-1" aria-hidden>
              {series.map((d, i) => (
                <span key={d.date} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
                  {i === last ? t('今天') : (last - i) % every === 0 ? shortDate(d.date) : ''}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <p className="m-0 text-[13px] text-fg-2">
        {all === 0 ? t('近 {n} 天没有新问题。', { n: series.length })
          : t('近 {n} 天共 {all} 个问题：{list}', { n: series.length, all, count: all, list: OUTCOMES.filter(o => sums[o.key]).map(o => `${o.label} ${sums[o.key]}`).join(' · ') })}
      </p>
    </div>
  )
}
