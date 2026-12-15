import { useEffect, useState } from 'react'
import { fmtTime, get, type Health, type Stats } from '../api.js'
import { Card, Empty, StatusBadge } from '../components.js'
import SelftestCard from './SelftestCard.js'
import ClaudeAccount from './ClaudeAccount.js'

export default function Dashboard({ tick, health }: { tick: number; health: Health | null }) {
  const [stats, setStats] = useState<Stats | null>(null)
  useEffect(() => { get<Stats>('/api/stats').then(setStats).catch(() => {}) }, [tick])
  if (!stats) return <div className="empty">加载中…</div>
  const sc = stats.statusCounts
  const active = ['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing']
    .reduce((n, s) => n + (sc[s] ?? 0), 0)
  const cards: [string, number | string][] = [
    ['今日事件', stats.eventsToday],
    ['处理中', active],
    ['待人工', (sc.escalated ?? 0) + (sc.waiting ?? 0)],
    ['已开PR', sc.pr_opened ?? 0],
    ['失败', sc.failed ?? 0],
    ['今日花费', `$${stats.costToday.toFixed(3)}`]
  ]
  return (
    <div>
      <h1 className="page-title">仪表盘</h1>
      <div className="stat-grid">
        {cards.map(([label, num]) => (
          <div className="stat" key={label}><div className="num">{num}</div><div className="label">{label}</div></div>
        ))}
      </div>
      <Card title="系统状态">
        <div className="kv">
          <dt>Git</dt><dd>{health?.git || '未检测到'}</dd>
          <dt>{health?.engine.name === 'claude' ? 'Claude Code' : 'OpenCode'}</dt>
          <dd>{health?.engine.name === 'claude'
            ? (health.engine.running ? `可用（${health.engine.version}）` : '未检测到 claude 命令')
            : (health?.engine.running ? `运行中（端口 ${health.engine.port}）` : '未启动（首次修复时自动拉起）')}</dd>
          {health?.engine.name === 'claude' && health.engine.running && <ClaudeAccount needsLogin={health.engine.needsLogin} />}
          <dt>决策模型</dt><dd>{health?.llmConfigured ? '已配置' : '未配置 —— 事件将转人工，可手动触发修复'}</dd>
          <dt>停机开关</dt><dd>{health?.killSwitch ? '已开启（流水线暂停）' : '关闭'}</dd>
        </div>
      </Card>
      <SelftestCard />
      <Card title="最近事件" extra={<a href="#/incidents">查看全部</a>}>
        {stats.recent.length === 0 ? <Empty text="暂无事件。到「日志源」创建 webhook 地址，让生产端推送日志。" /> : (
          <table>
            <thead><tr><th>时间</th><th>服务</th><th>标题</th><th>状态</th><th>事件数</th></tr></thead>
            <tbody>
              {stats.recent.map(inc => (
                <tr key={inc.id} className="clickable" onClick={() => { location.hash = `#/incidents/${inc.id}` }}>
                  <td className="mono">{fmtTime(inc.updated_at)}</td>
                  <td>{inc.service}</td>
                  <td>{inc.title}</td>
                  <td><StatusBadge status={inc.status} /></td>
                  <td>{inc.event_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}