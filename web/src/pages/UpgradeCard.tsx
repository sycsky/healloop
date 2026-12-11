import { useEffect, useState } from 'react'
import { get, post, type Health, type UpgradeInfo } from '../api.js'
import { Card } from '../components.js'

export default function UpgradeCard() {
  const [info, setInfo] = useState<UpgradeInfo | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { get<UpgradeInfo>('/api/upgrade').then(setInfo).catch(() => {}) }, [])

  // 安装和重启期间轮询：版本号变了就刷新页面
  useEffect(() => {
    if (!waiting || !info) return
    const started = Date.now()
    const timer = setInterval(async () => {
      try {
        const health = await get<Health>('/api/health')
        if (health.version !== info.current) return location.reload()
        const now = await get<UpgradeInfo>('/api/upgrade')
        if (now.error) { setInfo(now); setWaiting(false) }
      } catch { /* 重启中 */ }
      if (Date.now() - started > 12 * 60_000) {
        setWaiting(false)
        setErr('等待超时，请到服务器上检查 healloop 是否在运行')
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [waiting])

  const check = () => get<UpgradeInfo>('/api/upgrade?force=1').then(setInfo).catch(() => {})
  const upgrade = async () => {
    setErr('')
    try {
      await post('/api/upgrade')
      setWaiting(true)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '升级失败')
    }
  }

  if (!info) return null
  return (
    <Card title="版本与升级" extra={<button className="btn" onClick={check} disabled={waiting}>检查更新</button>}>
      <div className="kv">
        <dt>当前版本</dt><dd>v{info.current}</dd>
        <dt>最新版本</dt><dd>{info.latest ? `v${info.latest}` : '查询失败'}</dd>
        <dt>运行方式</dt><dd>{info.mode}</dd>
      </div>
      {!info.restart && (
        <div className="muted" style={{ marginTop: 10, fontSize: 12 }}>
          {info.reason}。手动升级：<span className="mono">{info.command}</span>
        </div>
      )}
      {info.restart && info.available && (
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button className="btn primary" onClick={upgrade} disabled={waiting}>
            {waiting ? '升级中，请勿关闭页面…' : `升级到 v${info.latest}`}
          </button>
        </div>
      )}
      {info.restart === 'respawn' && info.available && (
        <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
          升级后 healloop 在后台运行，日志写到数据目录的 healloop.log，原来的终端按 Ctrl+C 停不掉它。
        </div>
      )}
      {(err || info.error) && <div className="error-text">{err || info.error}</div>}
    </Card>
  )
}
