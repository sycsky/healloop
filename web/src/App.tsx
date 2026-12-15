import { useEffect, useState } from 'react'
import { get, post, type Health, type UpgradeInfo } from './api.js'
import Dashboard from './pages/Dashboard.js'
import Incidents from './pages/Incidents.js'
import IncidentDetail from './pages/IncidentDetail.js'
import Repos from './pages/Repos.js'
import Sources from './pages/Sources.js'
import Settings from './pages/Settings.js'
import Chat from './pages/Chat.js'

function useHashRoute(): string {
  const [hash, setHash] = useState(location.hash || '#/')
  useEffect(() => {
    const fn = () => setHash(location.hash || '#/')
    window.addEventListener('hashchange', fn)
    return () => window.removeEventListener('hashchange', fn)
  }, [])
  return hash
}

function Login({ onOk }: { onOk: () => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const submit = async () => {
    try {
      await post('/api/login', { password })
      onOk()
    } catch (e) {
      setErr(e instanceof Error ? e.message : '登录失败')
    }
  }
  return (
    <div className="login-wrap">
      <div className="login-box">
        <h1>healloop</h1>
        <p>自动运维 Agent · 管理密码见数据目录 config.json</p>
        <input type="password" value={password} placeholder="管理密码" autoFocus
          onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} />
        <div style={{ marginTop: 14 }}>
          <button className="btn primary" style={{ width: '100%' }} onClick={submit}>登录</button>
        </div>
        {err && <div className="error-text">{err}</div>}
      </div>
    </div>
  )
}

const NAV = [
  ['/', '仪表盘'],
  ['/incidents', '事件'],
  ['/repos', '仓库'],
  ['/sources', '日志源'],
  ['/settings', '设置']
]

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [tick, setTick] = useState(0)
  const [health, setHealth] = useState<Health | null>(null)
  const [latest, setLatest] = useState('')
  const hash = useHashRoute()

  useEffect(() => {
    get('/api/stats').then(() => setAuthed(true)).catch(() => setAuthed(false))
    const fn = () => setAuthed(false)
    window.addEventListener('ad-unauthorized', fn)
    return () => window.removeEventListener('ad-unauthorized', fn)
  }, [])

  useEffect(() => {
    if (!authed) return
    get<Health>('/api/health').then(setHealth).catch(() => {})
    get<UpgradeInfo>('/api/upgrade').then(u => setLatest(u.available ? u.latest : '')).catch(() => {})
    const es = new EventSource('/api/stream')
    es.addEventListener('incident', () => setTick(t => t + 1))
    es.addEventListener('health', () => {
      setTick(t => t + 1)
      get<Health>('/api/health').then(setHealth).catch(() => {})
    })
    es.addEventListener('run-log', e => {
      window.dispatchEvent(new CustomEvent('ad-log', { detail: JSON.parse((e as MessageEvent).data) }))
    })
    return () => es.close()
  }, [authed])

  if (authed === null) return <div className="empty">加载中…</div>
  if (!authed) return <Login onOk={() => setAuthed(true)} />

  const route = hash.replace(/^#/, '')
  const detailMatch = route.match(/^\/incidents\/(.+)$/)
  let page: React.ReactNode
  if (detailMatch) page = <IncidentDetail id={detailMatch[1]} tick={tick} />
  else if (route.startsWith('/incidents')) page = <Incidents tick={tick} />
  else if (route.startsWith('/repos')) page = <Repos tick={tick} />
  else if (route.startsWith('/sources')) page = <Sources tick={tick} />
  else if (route.startsWith('/settings')) page = <Settings tick={tick} />
  else page = <Dashboard tick={tick} health={health} />

  return (
    <div className="layout">
      <div className="sidebar">
        <div className="logo">healloop<small>自动运维 Agent{health?.version && ` · v${health.version}`}</small>{latest && <small><a href="#/settings">可升级到 v{latest}</a></small>}</div>
        <nav className="nav">
          {NAV.map(([path, label]) => (
            <a key={path} href={`#${path}`}
              className={path === '/' ? (route === '/' ? 'active' : '') : (route.startsWith(path) ? 'active' : '')}>
              {label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div><span className={`health-dot ${health?.engine.running && !health.engine.needsLogin ? 'on' : 'off'}`} />{health?.engine.name === 'claude' ? 'Claude Code' : 'OpenCode'}</div>
          {health?.engine.needsLogin && <div><a href="#/">Claude Code 需要登录</a></div>}
          <div><span className={`health-dot ${health?.llmConfigured ? 'on' : 'off'}`} />决策模型</div>
          {health?.killSwitch && <div style={{ color: 'var(--red)' }}>停机开关已开启</div>}
          <button className="btn ghost" style={{ padding: '4px 0', marginTop: 6 }}
            onClick={() => post('/api/logout').then(() => setAuthed(false))}>退出登录</button>
        </div>
      </div>
      <div className="main">{page}</div>
      <Chat />
    </div>
  )
}