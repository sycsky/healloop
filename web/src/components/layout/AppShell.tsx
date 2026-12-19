import { useEffect, useMemo, useState } from 'react'
import { Outlet, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { connectStream } from '@/lib/live'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { AssistantPanel } from '@/features/assistant/AssistantPanel'
import { CommandPalette } from './CommandPalette'
import { ShellCtx, type Shell } from './shell'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

export function AppShell() {
  const qc = useQueryClient()
  const [navOpen, setNavOpen] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [draft, setDraft] = useState<{ text: string; n: number } | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const path = useRouterState({ select: s => s.location.pathname })

  useEffect(() => connectStream(qc), [qc])
  useEffect(() => setNavOpen(false), [path])

  // ⌘K / Ctrl+K：在哪儿都能打开命令面板，输入框里也一样
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const shell = useMemo<Shell>(() => ({
    assistantOpen,
    openAssistant: text => {
      setAssistantOpen(true)
      if (text) setDraft(d => ({ text, n: (d?.n ?? 0) + 1 }))
    },
    closeAssistant: () => setAssistantOpen(false),
    toggleAssistant: () => setAssistantOpen(o => !o),
    openPalette: () => setPaletteOpen(true)
  }), [assistantOpen])

  return (
    <ShellCtx.Provider value={shell}>
      <div className="flex min-h-screen">
        <Sidebar className="hidden md:flex" />
        {navOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <button className="absolute inset-0 bg-scrim" aria-label={t('关闭导航')} onClick={() => setNavOpen(false)} />
            <Sidebar className="relative flex h-full animate-in slide-in-from-left duration-200 motion-reduce:animate-none" />
          </div>
        )}
        {/* 宽屏上助手抽屉并排停靠，页面让出右边的位置，边看事件边问 */}
        <div className={cn('flex min-w-0 flex-1 flex-col transition-[padding] duration-200', assistantOpen && 'lg:pr-[420px]')}>
          <Topbar onMenu={() => setNavOpen(true)} />
          {/* 页面布局按内容区的宽度切换（容器查询），不按窗口：助手抽屉停靠时内容区变窄，布局跟着变 */}
          <main className="@container mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 md:px-7 md:py-7">
            <Outlet />
          </main>
        </div>
      </div>
      <AssistantPanel open={assistantOpen} onClose={() => setAssistantOpen(false)} draft={draft} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </ShellCtx.Provider>
  )
}
