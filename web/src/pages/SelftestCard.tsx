import { useEffect, useState } from 'react'
import { get, post, type Selftest } from '../api.js'
import { Card } from '../components.js'

const ICONS = { pending: '○', running: '◌', ok: '✓', warn: '!', fail: '✗' }

export default function SelftestCard() {
  const [test, setTest] = useState<Selftest | null>(null)
  const [err, setErr] = useState('')
  const load = () => get<Selftest | null>('/api/selftest').then(setTest).catch(() => {})

  useEffect(() => { void load() }, [])
  useEffect(() => {
    if (!test?.running) return
    const timer = setInterval(load, 1000)
    return () => clearInterval(timer)
  }, [test?.running])

  const start = () => {
    setErr('')
    post<Selftest>('/api/selftest').then(setTest).catch(e => setErr(e instanceof Error ? e.message : '启动失败'))
  }

  return (
    <Card title="链路自检" extra={test?.incidentId && <a href={`#/incidents/${test.incidentId}`}>查看日志和改动</a>}>
      <div className="muted">用内置演示项目模拟一条线上报错，走一遍真实的修复和推送流程。不需要配置仓库，会真实调用模型并产生少量费用。</div>
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn primary" disabled={test?.running} onClick={start}>
          {test?.running ? '自检中…' : test ? '重新自检' : '开始自检'}
        </button>
      </div>
      {err && <div className="error-text">{err}</div>}
      {test && !test.running && (test.ok
        ? <div className="ok-text">自检通过，修复链路可用。</div>
        : <div className="error-text">自检未通过，请按标红步骤排查。</div>)}
      {test && (
        <ul className="steps">
          {test.steps.map(s => (
            <li key={s.key} className={s.state}>
              <span className="icon">{ICONS[s.state]}</span>
              <span>{s.label}</span>
              <span className="detail">{s.detail}</span>
              <span className="muted mono">{s.ms ? `${(s.ms / 1000).toFixed(1)}s` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
