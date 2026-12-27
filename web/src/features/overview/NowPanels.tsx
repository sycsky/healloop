import { Link } from '@tanstack/react-router'
import { ArrowRight, GitPullRequest, LoaderCircle, Play } from 'lucide-react'
import type { Overview } from '@/api'
import { useHealth, useSelftest, useStartSelftest } from '@/lib/queries'
import { useFitRows, useNow } from '@/lib/hooks'
import { duration, relativeTime } from '@/lib/time'
import { cn, prNumber } from '@/lib/utils'
import { t, tServer } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { Chip, RowStatus, StatusChip } from '@/components/ui/chip'
import { ClaudeAccountStatus } from '@/features/settings/ClaudeLogin'
import { ENGINE_LABEL, engineProblem, InstallButton } from '@/features/settings/EngineInstall'
import { rowProgress, TOTAL_STEPS } from '@/features/incidents/progress'
import { TICKET_TODO } from '@/lib/status'

const CTA: Record<string, string> = { pending: t('去审批'), waiting: t('去回答'), escalated: t('去处理'), failed: t('看原因') }

export function AttentionPanel({ data, className }: { data: Overview; className?: string }) {
  return (
    <Card className={cn('flex flex-col gap-3 p-5', className)}>
      <CardHeader title={t('需要你处理')} extra={data.attentionTotal > 0 && (
        <Link to="/incidents" search={{ tab: 'attention' }} className="text-[13px] text-accent-fg">{t('全部 {n} 个', { n: data.attentionTotal })}</Link>
      )} />
      {data.attention.length === 0 && (
        <p className="m-0 rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-fg-3">{t('没有要你处理的事件。')}</p>
      )}
      {data.attention.map(({ incident: inc, reason }) => (
        <Link key={inc.id} to="/incidents/$id" params={{ id: inc.id }}
          className="group flex flex-col gap-1.5 rounded-lg border border-line bg-sidebar p-3 text-fg no-underline hover:border-line-strong hover:bg-surface-2">
          <div className="flex items-center gap-2 text-xs">
            <RowStatus status={inc.status} ticket={inc.ticket} />
            <span className="min-w-0 flex-1 truncate text-fg-3">{inc.service} · {relativeTime(inc.updated_at)}</span>
            <span className="font-medium text-accent-fg group-hover:underline">{(inc.ticket && TICKET_TODO[inc.ticket.state]?.cta) || CTA[inc.status] || t('查看')}</span>
          </div>
          <div className="truncate font-mono text-[13px] font-medium">{inc.title}</div>
          {reason && <div className="line-clamp-2 text-xs leading-relaxed text-fg-2">{tServer(reason)}</div>}
        </Link>
      ))}
    </Card>
  )
}

// 改动现在在哪：同样的报错又来了的最该先看到
function LandedChip({ item: { incident: inc, landed, recurred } }: { item: Overview['recent'][number] }) {
  if (recurred) return <Chip tone="warn" dot>{t('又出现 {n} 次', { n: recurred })}</Chip>
  if (landed === 'merged') return <Chip tone="ok" dot>{t('已合并')}</Chip>
  if (landed === 'closed') return <Chip dot>{t('已关闭')}</Chip>
  return <StatusChip status={inc.status} direct={landed === 'direct'} />
}

const RECENT_ROW = 52

// 填满「需要你处理」下面剩的高度，放得下几行就显示几行，左右两栏才能对齐
export function RecentPanel({ data, className }: { data: Overview; className?: string }) {
  const [ref, rows] = useFitRows<HTMLDivElement>(RECENT_ROW)
  return (
    <Card className={cn('flex flex-col gap-3 p-5', className)}>
      <CardHeader title={t('最近的改动')} extra={data.toMerge > 0 && (
        <Link to="/incidents" search={{ tab: 'review' }} className="text-[13px] text-accent-fg">{t('{n} 个待合并', { n: data.toMerge })}</Link>
      )} />
      {data.recent.length === 0 ? (
        <p className="m-0 flex flex-1 items-center justify-center rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-fg-3">{t('开出 PR 或推送的修复会列在这里。')}</p>
      ) : (
        <div ref={ref} className="relative min-h-[260px] flex-1 @3xl:min-h-[104px]">
          <ul className="absolute inset-0 m-0 flex list-none flex-col p-0">
            {data.recent.slice(0, rows).map(item => {
              const { incident: inc, at } = item
              const num = prNumber(inc.pr_url)
              return (
                <li key={inc.id} className="flex max-h-16 min-h-[52px] flex-1 items-center gap-3 border-t border-surface-3 first:border-t-0">
                  <Link to="/incidents/$id" params={{ id: inc.id }} className="group flex min-w-0 flex-1 items-center gap-3 text-fg no-underline">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[13px] font-medium group-hover:underline">{inc.title}</span>
                      <span className="block truncate text-xs text-fg-3">{inc.service} · {relativeTime(at)}</span>
                    </span>
                    <LandedChip item={item} />
                  </Link>
                  {/* 没有 PR 的也占位，状态才能对齐 */}
                  <span className="w-14 shrink-0 text-right">
                    {inc.pr_url && (
                      <a href={inc.pr_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-accent-fg no-underline hover:underline">
                        <GitPullRequest className="size-3.5" aria-hidden />{num ? `#${num}` : 'PR'}
                      </a>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Card>
  )
}

export function ActivePanel({ data, className }: { data: Overview; className?: string }) {
  const now = useNow(data.active.length ? 1000 : null)
  return (
    <Card className={cn('flex flex-col p-5 max-md:p-4', className)}>
      <CardHeader title={t('正在处理')} extra={<span className="text-xs text-fg-3" title={t('同时修复的事件数 / 设置里的并发上限')}>{t('并发 {a} / {b}', { a: data.running, b: data.maxConcurrent })}</span>} />
      {data.active.length === 0 && (
        <p className="m-0 mt-3 rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-fg-3">{t('现在没有正在处理的事件。')}</p>
      )}
      {data.active.length > 0 && <ul className="m-0 mt-1 list-none p-0">
        {data.active.map(({ incident: inc, since }) => {
          const p = rowProgress(inc)
          return (
            <li key={inc.id} className="border-t border-surface-3 first:border-t-0">
              <Link to="/incidents/$id" params={{ id: inc.id }} className="flex items-center gap-3 py-3 text-fg no-underline hover:bg-surface-2/50">
                <span className={cn('size-2 shrink-0 rounded-full bg-current text-accent', inc.status !== 'queued' && inc.status !== 'received' && 'motion-safe:animate-pulse-ring')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[13px] font-medium">{inc.title}</div>
                  <div className="truncate text-xs text-fg-3">{inc.service} · {p.label}</div>
                </div>
                <div className="flex shrink-0 gap-[3px] max-md:hidden" role="img" aria-label={t('第 {step} 步，共 {total} 步', { step: p.step, total: TOTAL_STEPS })}>
                  {Array.from({ length: TOTAL_STEPS }, (_, i) => (
                    <span key={i} className={cn('h-1 w-3 rounded-full', i < p.step - 1 ? 'bg-accent' : i === p.step - 1 ? 'bg-accent/50' : 'bg-surface-3')} />
                  ))}
                </div>
                <span className="shrink-0 text-right font-mono text-xs text-fg-2 md:w-16">{duration(Math.max(0, now - Date.parse(since)))}</span>
              </Link>
            </li>
          )
        })}
      </ul>}
    </Card>
  )
}

const DECISION: Record<string, string> = { engine: t('编码引擎读代码'), llm: t('决策模型 API'), jev: t('Jev 决策模型') }

const OnOff = ({ on }: { on: boolean }) => <Chip tone={on ? 'ok' : 'muted'} className="h-5">{on ? t('开启') : t('关闭@@off')}</Chip>

export function SystemCard({ data, className }: { data: Overview; className?: string }) {
  const health = useHealth().data
  const selftest = useSelftest().data
  const start = useStartSelftest()
  const running = !!selftest?.running
  const engine = health?.engine
  const problem = health ? engineProblem(health) : ''
  return (
    <Card className={cn('flex flex-col gap-3 p-5 max-md:p-4', className)}>
      <CardHeader title={t('系统')} extra={<Link to="/settings" className="flex items-center gap-1 text-[13px] text-accent-fg max-md:-m-3 max-md:p-3">{t('设置')}<ArrowRight className="size-3.5" /></Link>} />
      {/* 手机上值靠右，和手机系统设置的习惯一样 */}
      <dl className="m-0 grid grid-cols-[minmax(96px,max-content)_1fr] items-center gap-x-3 gap-y-2.5 text-[13px] max-md:[&>dd]:justify-self-end max-md:[&>dd]:text-right max-md:[&>dd>div]:justify-end">
        <dt className="text-fg-3">{t('编码引擎')}</dt>
        <dd className="m-0 min-w-0">
          {!engine ? '…' : problem === 'missing' || problem === 'installing'
            ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span>{ENGINE_LABEL[engine.name]}{problem === 'missing' && <span className="text-bad">{' ' + t('没安装')}</span>}</span>
                <InstallButton engine={engine.name} size="sm" variant="secondary" className="h-7 max-md:h-8" />
              </div>
            : engine.name === 'claude'
            ? <>Claude Code {engine.running ? <span className="text-fg-3">{engine.version}</span> : <span className="text-bad">{t('启动不了')}</span>}</>
            : <>OpenCode <span className="text-fg-3">{engine.running ? t('运行中 · 端口 {port}', { port: engine.port }) : t('首次修复时自动启动')}</span></>}
        </dd>
        {engine?.name === 'claude' && engine.running && (
          <><dt className="text-fg-3">{t('Claude 账号')}</dt><dd className="m-0 min-w-0"><ClaudeAccountStatus /></dd></>
        )}
        <dt className="text-fg-3">{t('分诊方式')}</dt>
        <dd className="m-0">{health ? DECISION[health.decisionProvider] ?? health.decisionProvider : '…'}{health && !health.llmConfigured && <span className="text-warn">{' · ' + t('未配置')}</span>}</dd>
        <dt className="text-fg-3">{t('先复现再修')}</dt><dd className="m-0"><OnOff on={data.config.repro} /></dd>
        <dt className="text-fg-3">{t('对抗测试')}</dt><dd className="m-0"><OnOff on={data.config.attack} /></dd>
        <dt className="text-fg-3">{t('AI 审查')}</dt><dd className="m-0"><OnOff on={data.config.review} /></dd>
        <dt className="text-fg-3">{t('合并 Webhook')}</dt>
        <dd className="m-0">{data.config.mergeWebhook ? <Chip tone="ok" className="h-5">{t('已配置')}</Chip> : <span className="text-fg-3">{t('未配置 · PR 合并后不会自动关闭事件')}</span>}</dd>
        <dt className="text-fg-3">{t('链路自检')}</dt>
        <dd className="m-0 flex flex-wrap items-center gap-2">
          {running ? <Chip tone="accent" dot live className="h-5">{t('进行中')}</Chip>
            : selftest?.ok === true ? <Chip tone="ok" className="h-5">{t('通过')}</Chip>
            : selftest?.ok === false ? <Chip tone="bad" className="h-5">{t('未通过')}</Chip>
            : <span className="text-fg-3">{t('还没跑过')}</span>}
          {selftest && !running && <span className="text-xs text-fg-3">{relativeTime(selftest.startedAt)}</span>}
          <Button size="sm" variant="ghost" className="h-6 px-1.5 max-md:h-8" disabled={running || start.isPending} onClick={() => start.mutate()}>
            {running ? <LoaderCircle className="motion-safe:animate-spin" /> : <Play />}{selftest ? t('重新自检') : t('开始自检')}
          </Button>
        </dd>
        {health?.git && <><dt className="text-fg-3">Git</dt><dd className="m-0 font-mono text-xs text-fg-2">{health.git.replace(/^git version /, '')}</dd></>}
      </dl>
    </Card>
  )
}
