import { useHealth } from '@/lib/queries'
import { useTick } from '@/components/layout/AppShell'
import Dashboard from './Dashboard.js'
import Repos from './Repos.js'
import Sources from './Sources.js'
import Settings from './Settings.js'

// 后续阶段才重做的页面：先套进新的外壳，样式由 .legacy 统一换成新配色

export function DashboardPage() {
  const tick = useTick()
  const { data: health } = useHealth()
  return <div className="legacy"><Dashboard tick={tick} health={health ?? null} /></div>
}

export function ReposPage() {
  return <div className="legacy"><Repos tick={useTick()} /></div>
}

export function SourcesPage() {
  return <div className="legacy"><Sources tick={useTick()} /></div>
}

// 设置页不跟实时事件重拉：原来每来一个事件都会重置表单，没保存的修改会丢
export function SettingsPage() {
  return <div className="legacy"><Settings tick={0} /></div>
}
