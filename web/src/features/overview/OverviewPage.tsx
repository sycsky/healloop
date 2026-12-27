import { useNavigate, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import { CircleAlert, Coins, RotateCw, Timer, Wrench } from 'lucide-react'
import type { Overview } from '@/api'
import { useOverview } from '@/lib/queries'
import { duration } from '@/lib/time'
import { cn, errorText, money } from '@/lib/utils'
import { t } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { ActivePanel, AttentionPanel, RecentPanel, SystemCard } from './NowPanels'
import { TelemetryPrompt } from '@/features/telemetry/Telemetry'
import { Onboarding } from './Onboarding'
import { ContentLangHint } from './ContentLangHint'
import { createdToday, OutcomeChart, OUTCOMES } from './OutcomeChart'
import { StatusHero } from './StatusHero'
import { Delta, Meter, Sparkline, StatTile } from './StatTile'

const RANGES = [7, 14, 30] as const
type Range = typeof RANGES[number]
export interface OverviewSearch { range: Range }
export const OVERVIEW_DEFAULTS: OverviewSearch = { range: 14 }

export function validateOverviewSearch(s: Partial<OverviewSearch> & SearchSchemaInput): OverviewSearch {
  const r = Number(s.range)
  return { range: (RANGES as readonly number[]).includes(r) ? r as Range : OVERVIEW_DEFAULTS.range }
}

// 页头一句话：现在要不要我管、今天怎么样
function summary(d: Overview): string {
  const parts = [
    d.attentionTotal
      ? d.waiting ? t('{n} 个事件等你处理（{w} 个在等你回答）', { n: d.attentionTotal, w: d.waiting }) : t('{n} 个事件等你处理', { n: d.attentionTotal })
      : t('没有要你处理的事件'),
    d.active.length ? t('{n} 个正在处理', { n: d.active.length }) : '',
    t('今天新增 {n} 个问题', { n: createdToday(d.series) })
  ].filter(Boolean)
  return t('现在{parts}。', { parts: parts.join(t('，@@join')) })
}

const pct = (a: number, b: number) => (b ? a / b : NaN)

function Tiles({ d }: { d: Overview }) {
  const vs = t('上一个 {n} 天', { n: d.days })
  const { current: c, previous: p } = d
  const rate = pct(c.fixed, c.needFix)
  const prevRate = p ? pct(p.fixed, p.needFix) : NaN
  const rateDiff = Math.round((rate - prevRate) * 100)
  const fixDiff = p && c.medianFixMs != null && p.medianFixMs != null ? c.medianFixMs - p.medianFixMs : NaN
  const budget = d.today.budget
  return (
    <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">
      <StatTile icon={<CircleAlert />} label={t('新问题')} value={c.created}
        delta={p && <Delta diff={c.created - p.created} vs={vs} text={`${c.created >= p.created ? '+' : '−'}${Math.abs(c.created - p.created)}`} />}
        foot={<Sparkline values={d.series.map(s => OUTCOMES.reduce((n, o) => n + s[o.key], 0))} label={t('近 {n} 天每天的新问题数', { n: d.days })} />} />
      <StatTile icon={<Wrench />} label={t('自动修复率')} value={Number.isFinite(rate) ? `${Math.round(rate * 100)}%` : '—'}
        delta={Number.isFinite(rateDiff) && <Delta diff={rateDiff} good={rateDiff > 0} vs={vs} text={t('{d} 个百分点', { d: `${rateDiff > 0 ? '+' : '−'}${Math.abs(rateDiff)}`, count: Math.abs(rateDiff) })} />}
        foot={c.needFix ? t('需要修的 {n} 个里，{m} 个自动开出了修复', { n: c.needFix, m: c.fixed }) : t('这段时间没有需要修的问题')}
        title={t('跳过、仅通知和手动关闭的不算在内')} />
      <StatTile icon={<Timer />} label={t('修复用时（中位数）')} value={c.medianFixMs != null ? duration(c.medianFixMs) : '—'}
        delta={<Delta diff={fixDiff} good={fixDiff < 0} vs={vs} text={`${fixDiff > 0 ? '+' : '−'}${duration(Math.abs(fixDiff))}`} />}
        foot={t('从收到报错到开出 PR 或推送')} />
      <StatTile icon={<Coins />} label={t('花费')} value={money(c.cost)}
        delta={p && <Delta diff={c.cost - p.cost} vs={vs} text={`${c.cost >= p.cost ? '+' : '−'}${money(Math.abs(c.cost - p.cost))}`} />}
        title={t('修复、编码引擎分诊和学习规范的模型费用；每日预算按 UTC 零点重置')}
        foot={budget > 0 ? (
          <div className="flex w-full flex-col gap-1.5">
            <span>{t('今日（UTC）{cost} / 预算 {budget}', { cost: money(d.today.cost), budget: money(budget) })}</span>
            <Meter ratio={d.today.cost / budget} label={t('今日预算用量')} />
          </div>
        ) : t('今日（UTC）{cost} · 没有设每日预算', { cost: money(d.today.cost) })} />
    </div>
  )
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy>
      <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-2"><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>
      <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  )
}

export function OverviewPage() {
  const { range } = useSearch({ from: '/' })
  const navigate = useNavigate({ from: '/' })
  const q = useOverview(range)
  const d = q.data

  return (
    <div className="flex flex-col gap-5">
      {/* 手机上标题在顶栏，这句话换成状态卡 */}
      <div className="max-md:hidden">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('概览')}</h1>
        <p className="mt-1 mb-0 min-h-6 text-fg-2">{d ? summary(d) : ''}</p>
      </div>
      {d && <StatusHero data={d} />}

      <ContentLangHint />
      <Onboarding />
      <TelemetryPrompt />

      {q.isError && !d && (
        <div className="flex items-center gap-3 rounded-xl border border-bad/35 bg-bad/[0.06] px-4 py-3 text-[13px]">
          <span className="flex-1">{t('概览加载失败：{error}', { error: errorText(q.error) })}</span>
          <Button size="sm" onClick={() => void q.refetch()}><RotateCw />{t('重试')}</Button>
        </div>
      )}
      {!d && !q.isError && <OverviewSkeleton />}

      {d && (
        <>
          {/* 现在的状态：两栏一样高，每栏最后一张卡补齐差的高度；窄屏排成一栏，正在处理的排在最近的改动前面 */}
          <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <div className="contents min-w-0 flex-col gap-5 @3xl:flex">
              <AttentionPanel data={d} className="last:flex-1 max-md:hidden" />
              {/* 等人处理的多时，左栏已经够高，再加就超出右栏了 */}
              {d.attention.length < 3 && <RecentPanel data={d} className="order-1 flex-1 max-md:hidden @3xl:order-none" />}
            </div>
            <div className="contents min-w-0 flex-col gap-5 @3xl:flex">
              <ActivePanel data={d} className={cn(!d.active.length && 'max-md:hidden')} />
              <SystemCard data={d} className="order-2 flex-1 max-md:hidden @3xl:order-none" />
            </div>
          </div>

          {/* 趋势：时间范围只管这一节 */}
          <section aria-labelledby="trend-title" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="trend-title" className="m-0 text-[15px] font-semibold">{t('趋势')}</h2>
              <div role="group" aria-label={t('时间范围')} className="flex rounded-lg border border-line bg-surface p-[3px] max-md:ml-auto">
                {RANGES.map(r => (
                  <button key={r} type="button" aria-pressed={range === r}
                    onClick={() => navigate({ to: '.', search: { range: r }, replace: true })}
                    className={cn('h-7 rounded-md px-3 text-[13px] text-fg-2 hover:text-fg max-md:h-8', range === r && 'bg-surface-3 text-fg')}>
                    {t('{n} 天', { n: r })}
                  </button>
                ))}
              </div>
              <span className="text-xs text-fg-3 max-md:hidden">{t('按新问题的收到时间统计，链路自检不计入')}</span>
            </div>
            <div className={cn('flex flex-col gap-4 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
              <Tiles d={d} />
              <Card className="p-5 max-md:p-4">
                <h3 className="m-0 mb-4 text-[15px] font-semibold">{t('每天的新问题和处理结果')}</h3>
                <OutcomeChart series={d.series} />
              </Card>
            </div>
          </section>

          {/* 手机上排到最后：配置不常看 */}
          <SystemCard data={d} className="md:hidden" />
        </>
      )}
    </div>
  )
}
