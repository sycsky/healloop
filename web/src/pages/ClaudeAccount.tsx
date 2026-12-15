import { useEffect, useState } from 'react'
import { get, post, type ClaudeAuth, type ClaudeAuthInfo } from '../api.js'
import { Field, Modal } from '../components.js'

const errText = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback

function describe(a: ClaudeAuth): string {
  const who = a.email || (a.method === 'claude.ai' ? 'Claude 账号' : a.method)
  const plan = a.plan ? `（${a.plan}）` : ''
  const until = a.expiresAt ? ` · 有效期至 ${a.expiresAt.slice(0, 10)}` : ''
  return `已登录 ${who}${plan}${until}`
}

// 仪表盘「系统状态」里的 Claude 账号一行，渲染成 kv 网格里的 dt/dd
export default function ClaudeAccount({ needsLogin }: { needsLogin?: boolean }) {
  const [info, setInfo] = useState<ClaudeAuthInfo | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)

  const load = () => get<ClaudeAuthInfo>('/api/claude/auth')
    .then(r => { setInfo(r); setFailed(false) })
    .catch(() => setFailed(true))
  useEffect(() => { void load() }, [needsLogin])

  let status: React.ReactNode
  let action = ''
  if (!info) {
    status = <span className="muted">{failed ? '读取失败' : '检测中…'}</span>
  } else if (!info.auth) {
    status = <span className="muted">读不到登录状态（claude 未安装，或版本太旧不支持网页登录）</span>
  } else if (info.auth.envCredential) {
    status = (
      <span>
        使用环境变量 <span className="mono">{info.auth.envCredential}</span> 中的凭据
        {info.authError && <span style={{ color: 'var(--red)' }}>，调用失败：{info.authError}（请检查设置页的 API Key）</span>}
      </span>
    )
  } else if (info.authError) {
    status = <span style={{ color: 'var(--red)' }}>登录已失效：{info.authError}</span>
    action = '重新登录'
  } else if (!info.auth.loggedIn) {
    status = <span style={{ color: 'var(--red)' }}>未登录，修复会失败</span>
    action = '登录'
  } else {
    status = describe(info.auth)
    action = '重新登录'
  }

  const urgent = !!info?.auth && !info.auth.envCredential && (!!info.authError || !info.auth.loggedIn)
  return (
    <>
      <dt>Claude 账号</dt>
      <dd>
        {status}
        {action && (
          <button className={`btn${urgent ? ' primary' : ''}`} style={{ marginLeft: 10, padding: '1px 10px' }}
            onClick={() => setOpen(true)}>{action}</button>
        )}
        {open && info?.auth && (
          <LoginModal configDir={info.auth.configDir} onClose={() => { setOpen(false); void load() }} />
        )}
      </dd>
    </>
  )
}

function LoginModal({ configDir, onClose }: { configDir: string; onClose: () => void }) {
  const [method, setMethod] = useState('claudeai')
  const [url, setUrl] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  const [done, setDone] = useState<ClaudeAuth | null>(null)

  const getLink = async () => {
    setBusy(true); setErr(''); setCode(''); setCopied(false)
    try {
      setUrl((await post<{ url: string }>('/api/claude/login', { method })).url)
    } catch (e) {
      setErr(errText(e, '获取登录链接失败'))
    } finally {
      setBusy(false)
    }
  }
  const submit = async () => {
    setBusy(true); setErr('')
    try {
      const r = await post<{ auth: ClaudeAuth | null }>('/api/claude/login/code', { code })
      setDone(r.auth ?? { loggedIn: true, method: '', email: '', plan: '', expiresAt: null, envCredential: '', configDir })
    } catch (e) {
      // 授权码提交一次后链接就作废了，失败时回到第一步
      setErr(errText(e, '登录失败'))
      setUrl('')
    } finally {
      setBusy(false)
    }
  }
  const copy = () => navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => {})
  const close = () => {
    if (url && !done) void post('/api/claude/login/cancel').catch(() => {})
    onClose()
  }

  return (
    <Modal title="登录 Claude Code" onClose={close}>
      {done ? (
        <>
          <div className="ok-text" style={{ fontSize: 14 }}>
            登录成功{done.email && `：${done.email}`}{done.plan && `（${done.plan}）`}。之后的修复和 AI 助手都会使用这个账号。
          </div>
          <div className="btn-row" style={{ marginTop: 16 }}>
            <button className="btn primary" onClick={close}>完成</button>
          </div>
        </>
      ) : !url ? (
        <>
          <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
            登录的是运行 healloop 的服务器上的 Claude Code
            {configDir && <>（配置目录 <span className="mono">{configDir}</span>）</>}，不需要登录服务器，授权在你自己的浏览器里完成。
          </div>
          <Field label="账号类型">
            <select value={method} onChange={e => setMethod(e.target.value)}>
              <option value="claudeai">Claude 订阅账号（Pro / Max / Team / Enterprise）</option>
              <option value="console">Anthropic Console（按 API 用量计费）</option>
            </select>
          </Field>
          <div className="btn-row">
            <button className="btn primary" onClick={getLink} disabled={busy}>{busy ? '正在获取…' : '获取登录链接'}</button>
          </div>
        </>
      ) : (
        <>
          <ol style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 13 }}>
            <li>打开下面的链接，用要给 healloop 使用的账号登录并授权。</li>
            <li>授权后页面会显示一段授权码，复制它。</li>
            <li>粘贴到下面，点「完成登录」。链接 10 分钟内有效。</li>
          </ol>
          <div className="pre-box mono" style={{ marginBottom: 8 }}>
            <a href={url} target="_blank" rel="noreferrer noopener">{url}</a>
          </div>
          <div className="btn-row" style={{ marginBottom: 14 }}>
            <a className="btn" href={url} target="_blank" rel="noreferrer noopener">打开授权页</a>
            <button className="btn" onClick={copy}>{copied ? '已复制' : '复制链接'}</button>
          </div>
          <Field label="授权码">
            <input value={code} autoFocus placeholder="粘贴授权页上显示的授权码"
              onChange={e => setCode(e.target.value)} onKeyDown={e => e.key === 'Enter' && code.trim() && !busy && submit()} />
          </Field>
          <div className="btn-row">
            <button className="btn primary" onClick={submit} disabled={busy || !code.trim()}>{busy ? '正在验证…' : '完成登录'}</button>
            <button className="btn ghost" onClick={getLink} disabled={busy}>重新获取链接</button>
          </div>
        </>
      )}
      {err && <div className="error-text">{err}</div>}
    </Modal>
  )
}
