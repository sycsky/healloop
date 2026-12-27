import { useEffect, type ReactNode } from 'react'
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import { ChevronLeft, GitBranch, Inbox, LayoutDashboard, Plug, Search, Settings2, Sparkles } from 'lucide-react'
import { useHealth, useStats } from '@/lib/queries'
import { useStreamStatus } from '@/lib/live'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { Button } from '@/components/ui/button'
import { engineProblem } from '@/features/settings/EngineInstall'
import { Logo } from './Logo'
import { PrefsMenu } from './PrefsMenu'
import { useShell } from './shell'
import { KillSwitch, TITLES } from './Topbar'

// 手机上的外壳：顶栏放标题和状态，主导航在底部，拇指够得着。md 以上换成 Sidebar 和 Topbar

type Root = '/' | '/incidents' | '/repos' | '/sources' | '/settings'

// 每一步历史对应的地址，下标是路由记在历史里的序号
const trail: string[] = []

// 返回上一级。上一步正好是上级列表就真的后退，筛选和滚动位置都还在；
// 从通知链接直接进来的没有上一步，就去上级列表
function Back({ to }: { to: Root }) {
  const router = useRouter()
  const index = useRouterState({ select: s => s.location.state.__TSR_index })
  return (
    <Link to={to} aria-label={t('返回{name}', { name: TITLES[to] })}
      onClick={e => {
        const [path, query = ''] = (trail[index - 1] ?? '').split('?')
        if (path !== to || /\bsection=/.test(query)) return
        e.preventDefault()
        router.history.back()
      }}
      className="-ml-2 flex h-10 min-w-0 items-center gap-0.5 rounded-lg pr-2 text-base font-semibold text-fg no-underline active:bg-surface-3">
      <ChevronLeft className="size-6 shrink-0 text-fg-2" aria-hidden />
      <span className="truncate">{TITLES[to]}</span>
    </Link>
  )
}

export function MobileTopbar() {
  const shell = useShell()
  const stream = useStreamStatus()
  const { path, href, index, section } = useRouterState({
    select: s => ({
      path: s.location.pathname, href: s.location.href, index: s.location.state.__TSR_index,
      section: (s.location.search as { section?: string }).section
    }),
    structuralSharing: true
  })
  useEffect(() => { trail[index] = href }, [index, href])

  const parent = path.match(/^(\/(?:incidents|repos|sources))\/[^/]+$/)?.[1] ?? (path === '/about' || (path === '/settings' && section) ? '/settings' : undefined)
  return (
    <header className="sticky top-0 z-30 border-b border-surface-3 bg-sidebar/90 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden">
      <div className="flex h-14 items-center gap-0.5 px-4">
        {parent ? <Back to={parent as Root} /> : (
          <>
            <Logo className="mr-2.5" />
            <h1 className="m-0 min-w-0 truncate text-base font-semibold">{TITLES[path] ?? ''}</h1>
          </>
        )}
        <div className="flex-1" />
        <KillSwitch compact />
        <Button variant="ghost" size="icon" className="ml-1 [&_svg]:size-[19px]" onClick={shell.openPalette} aria-label={t('搜索或跳转')}><Search /></Button>
        <PrefsMenu account side="bottom" className="-mr-2 size-10 justify-center rounded-lg [&_svg]:size-[19px]" />
      </div>
      {/* 切回浏览器时常会断一下马上连上，过两秒还没好才提示 */}
      {stream === 'error' && (
        <div role="status" className="absolute inset-x-0 top-full flex h-7 animate-in items-center justify-center gap-1.5 border-b border-warn/25 bg-surface text-xs text-warn fade-in fill-mode-backwards delay-2000">
          <span className="size-1.5 rounded-full bg-warn" />{t('实时连接中断，正在重连')}
        </div>
      )}
    </header>
  )
}

const tabClass = (active: boolean) => cn(
  'flex min-w-0 flex-col items-center justify-center gap-[3px] text-[11px] leading-none no-underline transition-colors active:bg-surface-3 [&_svg]:size-[21px]',
  active ? 'font-semibold text-fg [&_svg]:text-accent' : 'text-fg-2'
)

function Tab({ to, icon, label, badge = 0, dot }: { to: Root; icon: ReactNode; label: string; badge?: number; dot?: boolean }) {
  const { assistantOpen, closeAssistant } = useShell()
  const path = useRouterState({ select: s => s.location.pathname })
  const here = to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`)
  return (
    <Link to={to} activeOptions={{ exact: to === '/', includeSearch: false }} onClick={closeAssistant} className={tabClass(here && !assistantOpen)}>
      <span className="relative">
        {icon}
        {badge > 0 && (
          <span className="absolute -top-1.5 left-3 min-w-[17px] rounded-full bg-bad px-1 text-center text-[11px] leading-[17px] font-semibold text-bg tabular-nums ring-2 ring-sidebar">
            {badge > 99 ? '99+' : badge}<span className="sr-only">{t('个需处理')}</span>
          </span>
        )}
        {dot && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-bad ring-2 ring-sidebar"><span className="sr-only">{t('需要你处理')}</span></span>}
      </span>
      <span className="max-w-full truncate px-0.5 leading-[14px]">{label}</span>
    </Link>
  )
}

export function TabBar() {
  const { assistantOpen, toggleAssistant } = useShell()
  const attention = useStats().data?.attention ?? 0
  // 引擎不能用、决策模型没配：电脑上标在侧栏底部，手机上在「设置」上点个红点，进去能看到是哪一节
  const health = useHealth().data
  const broken = !!health && (!health.llmConfigured || !['', 'installing'].includes(engineProblem(health)))
  return (
    <nav aria-label={t('主导航')}
      className="fixed inset-x-0 bottom-0 z-40 translate-y-[calc(100%-var(--tabbar))] border-t border-line bg-sidebar/95 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur md:hidden">
      <div className="grid h-[57px] grid-cols-6">
        <Tab to="/" icon={<LayoutDashboard />} label={t('概览')} />
        <Tab to="/incidents" icon={<Inbox />} label={t('事件')} badge={attention} />
        <button type="button" onClick={toggleAssistant} aria-pressed={assistantOpen} className={tabClass(assistantOpen)}>
          <Sparkles /><span className="max-w-full truncate px-0.5 leading-[14px]">{t('问 AI')}</span>
        </button>
        <Tab to="/repos" icon={<GitBranch />} label={t('仓库@@tab')} />
        <Tab to="/sources" icon={<Plug />} label={t('日志源@@tab')} />
        <Tab to="/settings" icon={<Settings2 />} label={t('设置')} dot={broken} />
      </div>
    </nav>
  )
}
