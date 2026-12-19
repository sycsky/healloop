import type { ComponentProps } from 'react'
import { Tabs as TabsPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

export const Tabs = TabsPrimitive.Root

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  // 窄屏放不下时横向滚动，不折行
  return <TabsPrimitive.List className={cn('flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-surface-3)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)} {...props} />
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'flex h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-[13px] whitespace-nowrap text-fg-2 transition-colors hover:text-fg',
        'data-[state=active]:border-fg data-[state=active]:font-medium data-[state=active]:text-fg',
        className
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('outline-none', className)} {...props} />
}

export function TabCount({ children, tone }: { children: number; tone?: 'warn' }) {
  return tone === 'warn' && children > 0
    ? <span className="rounded-md bg-warn/12 px-1.5 text-xs font-semibold text-warn">{children}</span>
    : <span className="text-xs text-fg-3">{children}</span>
}
