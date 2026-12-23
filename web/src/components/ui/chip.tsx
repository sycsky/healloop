import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { TicketState } from '@/api'
import { statusMeta, TICKET_TODO, TONE_CLASS, type Tone } from '@/lib/status'

// 状态胶囊：底色淡、文字亮，可带一个圆点；进行中的状态圆点会呼吸
export function Chip({ tone = 'muted', dot, live, className, children }: {
  tone?: Tone; dot?: boolean; live?: boolean; className?: string; children: ReactNode
}) {
  return (
    <span className={cn('inline-flex h-[22px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium', TONE_CLASS[tone], className)}>
      {dot && <span className={cn('size-1.5 rounded-full bg-current', live && 'motion-safe:animate-pulse-ring')} />}
      {children}
    </span>
  )
}

export function StatusChip({ status, direct, className }: { status: string; direct?: boolean; className?: string }) {
  const m = statusMeta(status, direct)
  return <Chip tone={m.tone} dot live={m.live} className={className}>{m.label}</Chip>
}

// 列表里的状态：工单等人点按钮、回调没送达时，这件事比事件状态更该先看到
export function RowStatus({ status, direct, ticket }: { status: string; direct?: boolean; ticket: { state: TicketState } | null }) {
  const todo = ticket ? TICKET_TODO[ticket.state] : undefined
  return todo ? <Chip tone={todo.tone} dot>{todo.label}</Chip> : <StatusChip status={status} direct={direct} />
}

// 描边小标签，用于列表里的核实结论
export function Tag({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  const color: Record<Tone, string> = { accent: 'text-accent-fg', ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', muted: 'text-fg-2' }
  return <span className={cn('inline-block whitespace-nowrap rounded-[5px] border border-line-strong px-1.5 text-xs leading-5', color[tone])}>{children}</span>
}
