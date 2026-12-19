import { useEffect, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { Toaster } from 'sonner'
import { get } from './api.js'
import { queryClient } from '@/lib/queries'
import { Login } from '@/components/layout/Login'
import { Logo } from '@/components/layout/Logo'
import { router } from './router'
import { useTheme } from '@/lib/theme'

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null)
  const { theme } = useTheme()

  useEffect(() => {
    get('/api/stats').then(() => setAuthed(true)).catch(() => setAuthed(false))
    const fn = () => {
      setAuthed(false)
      queryClient.clear()
    }
    window.addEventListener('ad-unauthorized', fn)
    return () => window.removeEventListener('ad-unauthorized', fn)
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      {authed === null && (
        <div className="flex min-h-screen items-center justify-center" aria-busy>
          <Logo className="size-9 rounded-xl motion-safe:animate-pulse" />
        </div>
      )}
      {authed === false && <Login onOk={() => setAuthed(true)} />}
      {authed && <RouterProvider router={router} />}
      {/* 放顶栏中间：底部有保存条，放下面会挡住它 */}
      <Toaster theme={theme} position="top-center" offset={10} mobileOffset={10} toastOptions={{ className: 'font-sans' }} />
    </QueryClientProvider>
  )
}
