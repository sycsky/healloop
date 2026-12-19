import { Link } from '@tanstack/react-router'
import { ArrowRight, LoaderCircle, Play } from 'lucide-react'
import type { Overview } from '@/api'
import { useHealth, useSelftest, useStartSelftest } from '@/lib/queries'
import { useNow } from '@/lib/hooks'
import { duration, relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { Chip, StatusChip } from '@/components/ui/chip'
import { ClaudeAccountStatus } from '@/features/settings/ClaudeLogin'
import { rowProgress, TOTAL_STEPS } from '@/features/incidents/progress'

const CTA: Record<string, string> = { waiting: '去回答', escalated: '去处理', failed: '看原因' }

export function AttentionPanel({ data }: { data: Overview }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <CardHeader title="需要你处理" extra={data.attentionTotal > 0 && (
        <Link to="/incidents" search={{ tab: 'attention' }} className="text-[13px] text-accent-fg">全部 {data.attentionTotal} 个</Link>
      )} />
      {data.attention.length === 0 && (
        <p className="m-0 rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-fg-3">没有要你处理的事件。</p>
      )}
      {data.attention.map(({ incident: inc, reason }) => (
        <Link key={inc.id} to="/incidents/$id" params={{ id: inc.id }}
          className="group flex flex-col gap-1.5 rounded-lg border border-line bg-sidebar p-3 text-fg no-underline hover:border-line-strong hover:bg-surface-2">
          <div className="flex items-center gap-2 text-xs">
            <StatusChip status={inc.status} />
            <span className="min-w-0 flex-1 truncate text-fg-3">{inc.service} · {relativeTime(inc.updated_at)}</span>
            <span className="font-medium text-accent-fg group-hover:underline">{CTA[inc.status] ?? '查看'}</span>
          </div>
          <div className="truncate font-mono text-[13px] font-medium">{inc.title}</div>
          {reason && <div className="line-clamp-2 text-xs leading-relaxed text-fg-2">{reason}</div>}
        </Link>
      ))}
    </Card>
  )
}

export function ActivePanel({ data }: { data: Overview }) {
  const now = useNow(data.active.length ? 1000 : null)
  return (
    <Card className="flex flex-col p-5">
      <CardHeader title="正在处理" extra={<span className="text-xs text-fg-3" title="同时修复的事件数 / 设置里的并发上限">并发 {data.running} / {data.maxConcurrent}</span>} />
      {data.active.length === 0 && (
        <p className="m-0 mt-3 rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-fg-3">现在没有正在处理的事件。</p>
      )}
      <ul className="m-0 mt-1 list-none p-0">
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
                <div className="flex shrink-0 gap-[3px]" role="img" aria-label={`第 ${p.step} 步，共 ${TOTAL_STEPS} 步`}>
                  {Array.from({ length: TOTAL_STEPS }, (_, i) => (
                    <span key={i} className={cn('h-1 w-3 rounded-full', i < p.step - 1 ? 'bg-accent' : i === p.step - 1 ? 'bg-accent/50' : 'bg-surface-3')} />
                  ))}
                </div>
                <span className="w-16 shrink-0 text-right font-mono text-xs text-fg-2">{duration(Math.max(0, now - Date.parse(since)))}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

const DECISION: Record<string, string> = { engine: '编码引擎读代码', llm: '决策模型 API', jev: 'Jev 决策模型' }

const OnOff = ({ on }: { on: boolean }) => <Chip tone={on ? 'ok' : 'muted'} className="h-5">{on ? '开启' : '关闭'}</Chip>

export function SystemCard({ data }: { data: Overview }) {
  const health = useHealth().data
  const selftest = useSelftest().data
  const start = useStartSelftest()
  const running = !!selftest?.running
  const engine = health?.engine
  return (
    <Card className="flex flex-col gap-3 p-5">
      <CardHeader title="系统" extra={<Link to="/settings" className="flex items-center gap-1 text-[13px] text-accent-fg">设置<ArrowRight className="size-3.5" /></Link>} />
      <dl className="m-0 grid grid-cols-[96px_1fr] items-center gap-x-3 gap-y-2.5 text-[13px]">
        <dt className="text-fg-3">编码引擎</dt>
        <dd className="m-0 min-w-0">
          {!engine ? '…' : engine.name === 'claude'
            ? <>Claude Code {engine.running ? <span className="text-fg-3">{engine.version}</span> : <span className="text-bad">没检测到 claude 命令</span>}</>
            : <>OpenCode <span className="text-fg-3">{engine.running ? `运行中 · 端口 ${engine.port}` : '首次修复时自动启动'}</span></>}
        </dd>
        {engine?.name === 'claude' && engine.running && (
          <><dt className="text-fg-3">Claude 账号</dt><dd className="m-0 min-w-0"><ClaudeAccountStatus /></dd></>
        )}
        <dt className="text-fg-3">分诊方式</dt>
        <dd className="m-0">{health ? DECISION[health.decisionProvider] ?? health.decisionProvider : '…'}{health && !health.llmConfigured && <span className="text-warn"> · 未配置</span>}</dd>
        <dt className="text-fg-3">先复现再修</dt><dd className="m-0"><OnOff on={data.config.repro} /></dd>
        <dt className="text-fg-3">对抗测试</dt><dd className="m-0"><OnOff on={data.config.attack} /></dd>
        <dt className="text-fg-3">AI 审查</dt><dd className="m-0"><OnOff on={data.config.review} /></dd>
        <dt className="text-fg-3">合并 Webhook</dt>
        <dd className="m-0">{data.config.mergeWebhook ? <Chip tone="ok" className="h-5">已配置</Chip> : <span className="text-fg-3">未配置 · PR 合并后不会自动关闭事件</span>}</dd>
        <dt className="text-fg-3">链路自检</dt>
        <dd className="m-0 flex flex-wrap items-center gap-2">
          {running ? <Chip tone="accent" dot live className="h-5">进行中</Chip>
            : selftest?.ok === true ? <Chip tone="ok" className="h-5">通过</Chip>
            : selftest?.ok === false ? <Chip tone="bad" className="h-5">未通过</Chip>
            : <span className="text-fg-3">还没跑过</span>}
          {selftest && !running && <span className="text-xs text-fg-3">{relativeTime(selftest.startedAt)}</span>}
          <Button size="sm" variant="ghost" className="h-6 px-1.5" disabled={running || start.isPending} onClick={() => start.mutate()}>
            {running ? <LoaderCircle className="motion-safe:animate-spin" /> : <Play />}{selftest ? '重新自检' : '开始自检'}
          </Button>
        </dd>
        {health?.git && <><dt className="text-fg-3">Git</dt><dd className="m-0 font-mono text-xs text-fg-2">{health.git.replace(/^git version /, '')}</dd></>}
      </dl>
    </Card>
  )
}
