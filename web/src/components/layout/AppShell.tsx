import { createContext, useContext, useEffect, useState } from 'react'
import { Outlet, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { connectStream } from '@/lib/live'
import ChatDrawer from '@/pages/Chat'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

// 还没迁到 React Query 的旧页面靠这个计数器在实时事件到达时重拉数据
const TickContext = createContext(0)
export const useTick = () => useContext(TickContext)

export function AppShell() {
  const qc = useQueryClient()
  const [tick, setTick] = useState(0)
  const [navOpen, setNavOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const path = useRouterState({ select: s => s.location.pathname })

  useEffect(() => connectStream(qc, () => setTick(t => t + 1)), [qc])
  useEffect(() => setNavOpen(false), [path])

  return (
    <TickContext.Provider value={tick}>
      <div className="flex min-h-screen">
        <Sidebar className="hidden md:flex" />
        {navOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <button className="absolute inset-0 bg-black/60" aria-label="关闭导航" onClick={() => setNavOpen(false)} />
            <Sidebar className="relative flex h-full animate-in slide-in-from-left duration-200 motion-reduce:animate-none" />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onMenu={() => setNavOpen(true)} onAskAi={() => setChatOpen(o => !o)} aiOpen={chatOpen} />
          <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 md:px-7 md:py-7">
            <Outlet />
          </main>
        </div>
      </div>
      <ChatDrawer open={chatOpen} onClose={() => setChatOpen(false)} />
    </TickContext.Provider>
  )
}
