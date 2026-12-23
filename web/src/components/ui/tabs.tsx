import { useEffect, useRef, type ComponentProps } from 'react'
import { Tabs as TabsPrimitive } from 'radix-ui'
import { centerInRow, cn } from '@/lib/utils'

export const Tabs = TabsPrimitive.Root

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const ref = useRef<HTMLDivElement>(null)
  // 当前标签滚到看得见的地方；数量之类加载出来会把它挤走，所以每次渲染都对一下。人自己滑过就不再动，直到换标签
  const active = useRef<string | undefined>(undefined)
  const touched = useRef(false)
  useEffect(() => {
    const id = ref.current?.querySelector('[data-state=active]')?.id
    if (id === active.current && touched.current) return
    active.current = id
    touched.current = false
    return centerInRow(ref.current, '[data-state=active]')
  })
  // 窄屏放不下时横向滚动，不折行；手机上滑到屏幕边缘
  return (
    <TabsPrimitive.List ref={ref} onTouchMove={() => { touched.current = true }} onWheel={() => { touched.current = true }}
      className={cn('flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-surface-3)] [scrollbar-width:none] max-md:-mx-4 max-md:gap-0 max-md:px-3 [&::-webkit-scrollbar]:hidden', className)} {...props} />
  )
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'flex h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-[13px] whitespace-nowrap text-fg-2 transition-colors hover:text-fg max-md:h-11 max-md:px-2',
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
