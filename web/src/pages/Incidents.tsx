import { useEffect, useState } from 'react'
import { fmtTime, get, SELFTEST_REPO_ID, type Incident } from '../api.js'
import { Card, Empty, STATUS_META, StatusBadge } from '../components.js'

export default function Incidents({ tick }: { tick: number }) {
  const [list, setList] = useState<Incident[]>([])
  const [status, setStatus] = useState('')
  useEffect(() => {
    get<Incident[]>(`/api/incidents?limit=200${status ? `&status=${status}` : ''}`).then(setList).catch(() => {})
  }, [tick, status])
  return (
    <div>
      <h1 className="page-title">事件</h1>
      <div className="toolbar">
        <select value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">全部状态</option>
          {Object.entries(STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <span className="muted">{list.length} 条</span>
      </div>
      <Card>
        {list.length === 0 ? <Empty text="暂无事件" /> : (
          <table>
            <thead><tr><th>更新时间</th><th>服务</th><th>标题</th><th>状态</th><th>严重度</th><th>事件数</th><th>PR</th></tr></thead>
            <tbody>
              {list.map(inc => (
                <tr key={inc.id} className="clickable" onClick={() => { location.hash = `#/incidents/${inc.id}` }}>
                  <td className="mono">{fmtTime(inc.updated_at)}</td>
                  <td>{inc.service}</td>
                  <td>{inc.repo_id === SELFTEST_REPO_ID && <span className="badge gray tag">测试</span>}{inc.title}</td>
                  <td><StatusBadge status={inc.status} /></td>
                  <td>{inc.severity || '-'}</td>
                  <td>{inc.event_count}</td>
                  <td>{inc.pr_url ? <a href={inc.pr_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>链接</a> : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}