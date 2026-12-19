import { Fragment, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Menu, Sparkles } from 'lucide-react'
import { useHealth, useKillSwitch, useRepo, useSource } from '@/lib/queries'
import { useStreamStatus } from '@/lib/live'
import { cn, shortId } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/menu'
import { SECTIONS } from '@/features/settings/SettingsPage'

const TITLES: Record<string, string> = { '/': '概览', '/incidents': '事件', '/repos': '仓库', '/sources': '日志源', '/settings': '设置' }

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
  const crumbs = sectionLabel ? [<Link key="p" to="/settings" className="shrink-0 text-fg-3 no-underline hover:text-fg">设置</Link>, <span key="d" className="text-fg">{sectionLabel}</span>]
    : !m ? [<span key="t" className="text-fg">{TITLES[path] ?? ''}</span>]
    : m[1] === 'incidents' ? [parent, <span key="d" className="font-mono text-fg">{shortId(id)}</span>]
      : m[1] === 'repos' ? [parent, <RepoCrumb key="d" id={id} />]
        : id === 'new' ? [parent, <span key="d" className="text-fg">接入日志源</span>]
          : [parent, <SourceCrumb key="d" id={id} />]
  return (
    <nav aria-label="位置" className="flex min-w-0 items-center gap-2 text-[13px] text-fg-3">
      {crumbs.map((c, i) => <Fragment key={i}>{i > 0 && <span aria-hidden>/</span>}{c}</Fragment>)}
    </nav>
  )
}

// 全局停机开关：任何页面都能看到流水线是否在运行
function KillSwitch() {
  const { data: health } = useHealth()
  const toggle = useKillSwitch()
  const [confirm, setConfirm] = useState(false)
  if (!health) return <span className="h-9 w-36 rounded-full bg-surface-2" />
  const stopped = health.killSwitch
  return (
    <>
      <button
        onClick={() => setConfirm(true)}
        disabled={toggle.isPending}
        aria-label={stopped ? '已停机，点击恢复流水线' : '流水线运行中，点击停机'}
        className={cn('flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] transition-colors',
          stopped ? 'border-bad/40 bg-bad/10 text-bad hover:bg-bad/15' : 'border-line bg-surface text-fg hover:border-line-strong')}>
        <span className={cn('size-2 rounded-full bg-current', stopped ? 'text-bad' : 'text-ok motion-safe:animate-pulse-ring')} />
        <span>{stopped ? '已停机' : <><span className="hidden sm:inline">流水线</span>运行中</>}</span>
        <span className="hidden text-fg-3 sm:inline">· {stopped ? '恢复' : '停机'}</span>
      </button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={stopped ? '恢复流水线？' : '开启停机开关？'}
        description={stopped
          ? '恢复后会继续自动分诊和修复新的报错，停机期间收到的报错也会开始处理。'
          : '开启后不再自动分诊和修复新的报错，报错照常记录。已经在跑的修复会继续跑完。'}
        confirmText={stopped ? '恢复运行' : '停机'}
        danger={!stopped}
        onConfirm={() => toggle.mutate(!stopped)}
      />
    </>
  )
}

export function Topbar({ onMenu, onAskAi, aiOpen }: { onMenu: () => void; onAskAi: () => void; aiOpen: boolean }) {
  const stream = useStreamStatus()
  return (
    <header className="sticky top-0 z-30 flex min-h-[60px] items-center gap-3 border-b border-surface-3 bg-bg/85 px-4 backdrop-blur md:px-7">
      <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onMenu} aria-label="打开导航"><Menu /></Button>
      <Crumbs />
      <div className="flex-1" />
      {stream === 'error' && (
        <span className="hidden items-center gap-1.5 text-xs text-warn sm:flex" role="status">
          <span className="size-1.5 rounded-full bg-warn" />实时连接中断，正在重连
        </span>
      )}
      <KillSwitch />
      <Button onClick={onAskAi} aria-pressed={aiOpen} className={cn(aiOpen && 'border-accent/50 bg-accent/10')}>
        <Sparkles className="text-accent" />
        <span className="hidden sm:inline">问 AI</span>
      </Button>
    </header>
  )
}
