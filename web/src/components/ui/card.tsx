import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-xl border border-line bg-surface', className)} {...props} />
}

export function CardHeader({ title, icon, extra, className }: { title: ReactNode; icon?: ReactNode; extra?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', className)}>
      {icon}
      <h2 className="m-0 min-w-0 flex-1 text-[15px] font-semibold">{title}</h2>
      {extra}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('motion-safe:animate-pulse rounded-md bg-surface-3', className)} />
}

export function Code({ className, children }: { className?: string; children: ReactNode }) {
  return <code className={cn('rounded-[5px] bg-surface-3 px-1.5 py-px font-mono text-xs text-[#e4e4e7] [overflow-wrap:anywhere]', className)}>{children}</code>
}
