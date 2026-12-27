import { Fragment, useState } from 'react'
import { useIsMutating } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { Search, Sparkles } from 'lucide-react'
import { useHealth, useKillSwitch, useRepo, useSource } from '@/lib/queries'
import { useStreamStatus } from '@/lib/live'
import { cn, shortId } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/menu'
import { SECTIONS } from '@/features/settings/SettingsPage'
import { t } from '@/i18n'
import { useShell } from './shell'

export const TITLES: Record<string, string> = { '/': t('概览'), '/incidents': t('事件'), '/repos': t('仓库'), '/sources': t('日志源'), '/settings': t('设置'), '/about': t('关于 healloop') }

// 详情页的最后一级显示名字：仓库、日志源取自详情页同一个查询的缓存，不多发请求
function RepoCrumb({ id }: { id: string }) {
  return <span className="truncate text-fg">{useRepo(id).data?.name ?? '…'}</span>
}
function SourceCrumb({ id }: { id: string }) {
  return <span className="truncate text-fg">{useSource(id).data?.name ?? '…'}</span>
}

function Crumbs() {
  const path = useRouterState({ select: s => s.location.pathname })
  const section = useRouterState({ select: s => (s.location.search as { section?: string }).section })
  const m = path.match(/^\/(incidents|repos|sources)\/([^/]+)$/)
  const parent = m && <Link key="p" to={`/${m[1]}` as '/incidents'} className="shrink-0 text-fg-3 no-underline hover:text-fg">{TITLES[`/${m[1]}`]}</Link>
  const id = m ? decodeURIComponent(m[2]) : ''
  // 未知分节和页面一样回到第一节
  const sectionLabel = path === '/settings' && (SECTIONS.find(s => s.key === section) ?? SECTIONS[0]).label
  const crumbs = sectionLabel ? [<Link key="p" to="/settings" className="shrink-0 text-fg-3 no-underline hover:text-fg">{t('设置')}</Link>, <span key="d" className="text-fg">{sectionLabel}</span>]
    : !m ? [<span key="t" className="text-fg">{TITLES[path] ?? ''}</span>]
    : m[1] === 'incidents' ? [parent, <span key="d" className="font-mono text-fg">{shortId(id)}</span>]
      : m[1] === 'repos' ? [parent, <RepoCrumb key="d" id={id} />]
        : id === 'new' ? [parent, <span key="d" className="text-fg">{t('接入日志源')}</span>]
          : [parent, <SourceCrumb key="d" id={id} />]
  return (
    <nav aria-label={t('位置')} className="flex min-w-0 items-center gap-2 text-[13px] text-fg-3">
      {crumbs.map((c, i) => <Fragment key={i}>{i > 0 && <span aria-hidden>/</span>}{c}</Fragment>)}
    </nav>
  )
}

// 停机 / 恢复前确认；顶栏开关和命令面板共用
export function KillSwitchConfirm({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: health } = useHealth()
  const toggle = useKillSwitch()
  const stopped = !!health?.killSwitch
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={stopped ? t('恢复流水线？') : t('开启停机开关？')}
      description={stopped
        ? t('恢复后会继续自动分诊和修复新的报错，停机期间收到的报错也会开始处理。')
        : t('开启后不再自动分诊和修复新的报错，报错照常记录。已经在跑的修复会继续跑完。')}
      confirmText={stopped ? t('恢复运行') : t('停机')}
      danger={!stopped}
      onConfirm={() => toggle.mutate(!stopped)}
    />
  )
}

// 全局停机开关：任何页面都能看到流水线是否在运行。compact 是手机顶栏里的小胶囊
export function KillSwitch({ compact }: { compact?: boolean }) {
  const { data: health } = useHealth()
  const pending = useIsMutating({ mutationKey: ['kill-switch'] }) > 0
  const [confirm, setConfirm] = useState(false)
  if (!health) return <span className={cn('rounded-full bg-surface-2', compact ? 'h-7 w-[74px]' : 'h-9 w-36')} />
  const stopped = health.killSwitch
  return (
    <>
      <button
        onClick={() => setConfirm(true)}
        disabled={pending}
        aria-label={stopped ? t('已停机，点击恢复流水线') : t('流水线运行中，点击停机')}
        className={cn('flex shrink-0 items-center rounded-full whitespace-nowrap transition-colors',
          compact
            // 看着小，点按区域向四周多留一圈
            ? cn('relative h-7 gap-1.5 px-2.5 text-xs font-medium after:absolute after:-inset-x-1 after:-inset-y-2', stopped ? 'bg-bad/12 text-bad' : 'bg-ok/12 text-ok')
            : cn('h-9 gap-2 border px-3.5 text-[13px]', stopped ? 'border-bad/40 bg-bad/10 text-bad hover:bg-bad/15' : 'border-line bg-surface text-fg hover:border-line-strong'))}>
        <span className={cn('size-2 rounded-full bg-current', stopped ? 'text-bad' : 'text-ok motion-safe:animate-pulse-ring')} />
        <span>{stopped ? t('已停机') : compact ? t('运行中') : t('流水线运行中')}</span>
        {!compact && <span className="text-fg-3">· {stopped ? t('恢复') : t('停机')}</span>}
      </button>
      <KillSwitchConfirm open={confirm} onOpenChange={setConfirm} />
    </>
  )
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
export const PALETTE_KEY = isMac ? '⌘K' : 'Ctrl K'

// 电脑上的顶栏；手机上用 MobileNav 里的
export function Topbar() {
  const stream = useStreamStatus()
  const shell = useShell()
  return (
    <header className="sticky top-0 z-30 hidden min-h-[60px] items-center gap-3 border-b border-surface-3 bg-bg/85 px-7 backdrop-blur md:flex">
      <Crumbs />
      <div className="flex-1" />
      {stream === 'error' && (
        <span className="flex items-center gap-1.5 text-xs text-warn" role="status">
          <span className="size-1.5 rounded-full bg-warn" />{t('实时连接中断，正在重连')}
        </span>
      )}
      <button onClick={shell.openPalette} aria-label={t('搜索或跳转（{key}）', { key: PALETTE_KEY })} aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
        className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-fg-3 transition-colors hover:border-line-strong hover:text-fg-2 lg:w-56">
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 text-left lg:inline">{t('搜索或跳转…')}</span>
        <kbd className="hidden rounded border border-line px-1.5 font-sans text-[11px] text-fg-3 lg:inline">{PALETTE_KEY}</kbd>
      </button>
      <KillSwitch />
      <Button onClick={shell.toggleAssistant} aria-pressed={shell.assistantOpen} aria-label={t('问 AI')} className={cn(shell.assistantOpen && 'border-accent/50 bg-accent/10')}>
        <Sparkles className="text-accent" />{t('问 AI')}
      </Button>
    </header>
  )
}
