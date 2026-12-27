import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { GitBranch, Inbox, Info, LayoutDashboard, LogOut, Plug, Settings2 } from 'lucide-react'
import { useHealth, useStats, useUpgrade } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { ENGINE_LABEL, engineProblem } from '@/features/settings/EngineInstall'
import type { SettingsSection } from '@/features/settings/SettingsPage'
import { Logo } from './Logo'
import { logout, PrefsMenu } from './PrefsMenu'

function NavItem({ to, icon, children, badge, exact }: { to: string; icon: ReactNode; children: ReactNode; badge?: ReactNode; exact?: boolean }) {
  return (
    <Link
      to={to}
      activeOptions={{ exact, includeSearch: false }}
      className="group flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-fg-2 no-underline transition-colors hover:bg-surface-2 hover:text-fg data-[status=active]:bg-surface-3 data-[status=active]:font-medium data-[status=active]:text-fg [&_svg]:size-4 [&_svg]:shrink-0 data-[status=active]:[&_svg]:text-accent">
      {icon}
      <span className="flex-1">{children}</span>
      {badge}
    </Link>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="px-2.5 pb-1.5 text-xs text-fg-3">{label}</div>
      {children}
    </div>
  )
}

function StatusRow({ ok, label, value, to, section }: { ok: 'ok' | 'warn' | 'bad' | 'muted'; label: string; value: string; to?: '/' | '/settings'; section?: SettingsSection }) {
  const dot = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', muted: 'bg-fg-3' }[ok]
  const text = <span className={cn('truncate', ok === 'warn' && 'text-warn', ok === 'bad' && 'text-bad')}>{value}</span>
  return (
    <div className="flex items-center gap-2">
      <span className={cn('size-[7px] shrink-0 rounded-full', dot)} />
      <span className="flex-1 truncate text-fg-2">{label}</span>
      {to === '/settings' ? <Link to={to} search={{ section }} className="no-underline hover:underline">{text}</Link>
        : to ? <Link to={to} className="no-underline hover:underline">{text}</Link> : text}
    </div>
  )
}

// 只在电脑上显示；手机上用底部导航栏（见 MobileNav）
export function Sidebar() {
  const { data: health } = useHealth()
  const { data: stats } = useStats()
  const { data: upgrade } = useUpgrade()
  const attention = stats?.attention ?? 0

  const engine = health?.engine
  const engineName = ENGINE_LABEL[engine?.name ?? 'opencode']
  const problem = health && engineProblem(health)
  const engineState: [Parameters<typeof StatusRow>[0]['ok'], string] = !engine ? ['muted', t('检测中')]
    : problem === 'missing' ? ['bad', t('没安装')]
    : problem === 'installing' ? ['muted', t('正在安装…')]
    : problem === 'broken' ? ['bad', t('启动不了')]
    : problem === 'login' ? ['warn', t('需要登录')]
    : engine.name === 'claude' ? ['ok', t('可用')]
    : engine.running ? ['ok', t('运行中')] : ['muted', t('首次修复时启动')]
  const decision = { engine: t('编码引擎@@short'), llm: 'LLM', jev: 'Jev' }[health?.decisionProvider ?? 'engine']

  return (
    <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col gap-5 overflow-y-auto border-r border-surface-3 bg-sidebar px-3 py-4 md:flex">
      <Link to="/" className="flex items-center gap-2.5 px-2 py-1 text-fg no-underline">
        <Logo />
        <div>
          <div className="text-[15px] leading-tight font-semibold">healloop</div>
          <div className="text-xs text-fg-3">{t('自动修复 Agent')}</div>
        </div>
      </Link>

      <nav aria-label={t('主导航')} className="flex flex-col gap-4">
        <Group label={t('工作台')}>
          <NavItem to="/" exact icon={<LayoutDashboard />}>{t('概览')}</NavItem>
          <NavItem to="/incidents" icon={<Inbox />}
            badge={attention > 0 && <span className="rounded-md bg-warn/12 px-1.5 text-xs font-semibold text-warn">{attention}</span>}>
            {t('事件')}
          </NavItem>
        </Group>
        <Group label={t('接入')}>
          <NavItem to="/repos" icon={<GitBranch />}>{t('仓库')}</NavItem>
          <NavItem to="/sources" icon={<Plug />}>{t('日志源')}</NavItem>
        </Group>
        <Group label={t('系统')}>
          <NavItem to="/settings" icon={<Settings2 />}>{t('设置')}</NavItem>
          <NavItem to="/about" icon={<Info />}>{t('关于 healloop')}</NavItem>
        </Group>
      </nav>

      <div className="mt-auto flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 text-xs">
        <StatusRow ok={engineState[0]} label={engineName} value={engineState[1]} to={engine?.needsLogin ? '/' : undefined} />
        <StatusRow ok={health ? (health.llmConfigured ? 'ok' : 'warn') : 'muted'} label={t('决策模型')}
          value={health ? (health.llmConfigured ? decision : t('未配置')) : t('检测中')} to={health && !health.llmConfigured ? '/settings' : undefined} section="decision" />
        <div className="flex items-center gap-2 border-t border-line pt-2 text-fg-3">
          <span>{health ? `v${health.version}` : ''}</span>
          {upgrade?.available && <Link to="/settings" search={{ section: 'about' }} className="text-accent-fg no-underline hover:underline">{t('可升级 v{v}', { v: upgrade.latest })}</Link>}
          <PrefsMenu className="ml-auto" />
          <button onClick={logout} className="flex items-center gap-1 rounded text-fg-2 hover:text-fg" aria-label={t('退出登录')}>
            <LogOut className="size-3.5" />{t('退出')}
          </button>
        </div>
      </div>
    </aside>
  )
}
