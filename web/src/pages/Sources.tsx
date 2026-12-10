import { useEffect, useState } from 'react'
import { del, get, post, put, type Repo, type Source } from '../api.js'
import { Card, Empty, Field, Modal } from '../components.js'

export default function Sources({ tick }: { tick: number }) {
  const [list, setList] = useState<Source[]>([])
  const [repos, setRepos] = useState<Repo[]>([])
  const [show, setShow] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [secret, setSecret] = useState('')
  const [mapping, setMapping] = useState('{}')
  const [repoId, setRepoId] = useState('')
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState('')

  useEffect(() => {
    get<Source[]>('/api/sources').then(setList).catch(() => {})
    get<Repo[]>('/api/repos').then(setRepos).catch(() => {})
  }, [tick])

  const repoName = (id: string | null) => repos.find(r => r.id === id)?.name ?? '按服务名匹配'

  const open = (s?: Source) => {
    setErr('')
    if (s) {
      setEditing(s.id); setName(s.name); setSecret(s.secret); setMapping(JSON.stringify(s.mapping, null, 2)); setRepoId(s.repo_id ?? '')
    } else {
      setEditing(null); setName(''); setSecret(''); setMapping('{}'); setRepoId('')
    }
    setShow(true)
  }

  const save = async () => {
    let parsed: Record<string, string>
    try { parsed = JSON.parse(mapping) } catch { setErr('字段映射不是合法 JSON'); return }
    const payload = { name, secret, mapping: parsed, repo_id: repoId || null }
    try {
      if (editing) await put(`/api/sources/${editing}`, payload)
      else await post('/api/sources', payload)
      setShow(false)
      get<Source[]>('/api/sources').then(setList)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存失败')
    }
  }

  const urlOf = (s: Source) => `${location.origin}/api/webhook/${s.token}`
  const copy = async (s: Source) => {
    await navigator.clipboard.writeText(urlOf(s))
    setCopied(s.id)
    setTimeout(() => setCopied(''), 1500)
  }

  return (
    <div>
      <h1 className="page-title">日志源</h1>
      <div className="toolbar">
        <button className="btn primary" onClick={() => open()}>新建日志源</button>
        <span className="muted">生产端主动 POST JSON 到 webhook 地址；配置 secret 后需带 X-Signature: sha256=HMAC(secret, body)</span>
      </div>
      <Card>
        {list.length === 0 ? <Empty text="暂无日志源" /> : (
          <table>
            <thead><tr><th>名称</th><th>Webhook 地址</th><th>绑定仓库</th><th>验签</th><th>状态</th><th></th></tr></thead>
            <tbody>
              {list.map(s => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>
                    <div className="copy-url">
                      <input readOnly value={urlOf(s)} className="mono" />
                      <button className="btn" onClick={() => copy(s)}>{copied === s.id ? '已复制' : '复制'}</button>
                    </div>
                  </td>
                  <td>{repoName(s.repo_id)}</td>
                  <td>{s.secret ? 'HMAC' : '无'}</td>
                  <td>{s.enabled ? '启用' : '停用'}</td>
                  <td>
                    <button className="btn" onClick={() => open(s)}>编辑</button>{' '}
                    <button className="btn" onClick={async () => { await post(`/api/sources/${s.id}/rotate`); get<Source[]>('/api/sources').then(setList) }}>换token</button>{' '}
                    <button className="btn danger" onClick={async () => { if (confirm(`删除日志源 ${s.name}？`)) { await del(`/api/sources/${s.id}`); setList(list.filter(x => x.id !== s.id)) } }}>删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="推送格式">
        <pre className="pre-box">{`POST /api/webhook/<token>
{
  "service": "order-api",
  "level": "error",
  "message": "NullPointerException ...",
  "stack": "...",
  "extra": {}
}

支持批量：直接 POST 数组。字段名可通过映射自定义，例如 {"message": "msg", "service": "app"}。`}</pre>
      </Card>

      {show && (
        <Modal title={editing ? '编辑日志源' : '新建日志源'} onClose={() => setShow(false)}>
          <Field label="名称"><input value={name} onChange={e => setName(e.target.value)} placeholder="生产订单服务" /></Field>
          <Field label="绑定仓库（可选，多项目时建议绑定）">
            <select value={repoId} onChange={e => setRepoId(e.target.value)}>
              <option value="">不绑定（按日志 service 名匹配仓库）</option>
              {repos.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="HMAC 密钥（可选，留空不验签）">
            <div className="copy-url">
              <input value={secret} onChange={e => setSecret(e.target.value)} placeholder="留空则不验签" />
              <button className="btn" onClick={() => setSecret(Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, '0')).join(''))}>随机生成</button>
            </div>
          </Field>
          <Field label="字段映射（JSON，值支持 a.b 点路径）">
            <textarea rows={5} value={mapping} onChange={e => setMapping(e.target.value)} className="mono" />
          </Field>
          {err && <div className="error-text">{err}</div>}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={save}>保存</button>
            <button className="btn" onClick={() => setShow(false)}>取消</button>
          </div>
        </Modal>
      )}
    </div>
  )
}