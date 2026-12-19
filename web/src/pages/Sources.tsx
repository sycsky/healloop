import { useEffect, useState } from 'react'
import { del, get, post, put, type Repo, type Source, type SourceKind } from '../api.js'
import { Card, Empty, Field, Modal } from '../components.js'

export const KIND_LABEL: Record<SourceKind, string> = {
  generic: '自定义 JSON',
  sentry: 'Sentry',
  alertmanager: 'Alertmanager / Grafana',
  otlp: 'OpenTelemetry'
}

const SECRET_LABEL: Record<SourceKind, string> = {
  generic: 'HMAC 密钥（可选，请求头 X-Signature: sha256=HMAC(密钥, 请求体)）',
  sentry: 'Client Secret（可选，Internal Integration 的 Client Secret；用旧版 WebHooks 插件时留空）',
  alertmanager: '访问令牌（可选，请求头 Authorization: Bearer <令牌>）',
  otlp: '访问令牌（可选，请求头 Authorization: Bearer <令牌>）'
}

const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, '0')).join('')

// 各平台的接入步骤，地址和令牌直接填好，复制即可用
export function SourceGuide({ kind, url, secret }: { kind: SourceKind; url: string; secret: string }) {
  const token = secret || '<令牌>'
  if (kind === 'sentry') {
    return (
      <div className="guide">
        <p><b>Sentry SaaS 或新版自建（Internal Integration）</b></p>
        <ol>
          <li>Settings → Developer Settings → Custom Integrations → Create New Integration，选 Internal Integration。</li>
          <li>Webhook URL 填 <code>{url}</code>，打开 Alert Rule Action，权限 Issue &amp; Event 选 Read，保存。</li>
          <li>把页面上的 Client Secret 填到本日志源的密钥，用来校验请求确实来自 Sentry。</li>
          <li>Alerts → Create Alert → Issues，动作选「Send a notification via 你的集成名」。新问题首次出现或复发时就会推过来。</li>
        </ol>
        <p><b>旧版自建 Sentry（WebHooks 插件）</b></p>
        <ol>
          <li>项目 Settings → Legacy Integrations → WebHooks，启用后在 Callback URLs 填上面的地址。</li>
          <li>告警规则的动作选「Send a notification via WebHooks」。这种方式不带签名，密钥请留空。</li>
        </ol>
        <p className="muted">服务名取 Sentry 项目 slug，异常、堆栈（只列业务代码帧）、环境、版本号会一起带上。建议直接绑定仓库。</p>
      </div>
    )
  }
  if (kind === 'alertmanager') {
    return (
      <div className="guide">
        <p><b>Prometheus Alertmanager</b>：在 alertmanager.yml 增加接收器，并在路由里把要修复的告警指向它。</p>
        <pre className="pre-box">{`receivers:
  - name: healloop
    webhook_configs:
      - url: ${url}
        send_resolved: false${secret ? `
        http_config:
          authorization:
            credentials: ${token}` : ''}`}</pre>
        <p><b>Grafana 告警</b>：Alerting → Contact points → 新建，Integration 选 Webhook，URL 填上面的地址。
          {secret ? <> 在 Optional settings 里把 Authorization Header 的 Scheme 设为 Bearer，Credentials 填 <code>{token}</code>。</> : null}</p>
        <p className="muted">
          每条触发中的告警算一条日志，已恢复的忽略。服务名依次取标签 service、service_name、app、job、container、namespace；
          错误信息取注解 summary，其次 description。日志告警（如 Loki 规则）请把报错内容和堆栈写进 description 注解，AI 才有线索。
          需要换字段时用下方的字段映射，路径相对单条告警，例如 {'{"service": "labels.app"}'}。
        </p>
      </div>
    )
  }
  if (kind === 'otlp') {
    return (
      <div className="guide">
        <p>在 OpenTelemetry Collector 里加一个 otlphttp 导出器，把日志管道接到它。只收 JSON 编码，ERROR 及以上或带 exception.* 属性的日志才会建事件。</p>
        <pre className="pre-box">{`exporters:
  otlphttp/healloop:
    logs_endpoint: ${url}
    encoding: json${secret ? `
    headers:
      Authorization: Bearer ${token}` : ''}

processors:
  # 可选（contrib 版）：只把 ERROR 及以上发给 healloop，节省流量
  filter/errors:
    error_mode: ignore
    logs:
      log_record:
        - severity_number < SEVERITY_NUMBER_ERROR

service:
  pipelines:
    logs/healloop:
      receivers: [otlp]
      processors: [filter/errors]
      exporters: [otlphttp/healloop]`}</pre>
        <p className="muted">服务名取资源属性 service.name；错误信息取 exception.type 和 exception.message，没有时用日志正文；堆栈取 exception.stacktrace。支持 gzip。</p>
      </div>
    )
  }
  return (
    <div className="guide">
      <pre className="pre-box">{`BODY='{"service":"order-api","level":"error","message":"NullPointerException ...","stack":"..."}'

curl -X POST ${url} \\
  -H 'content-type: application/json' \\${secret ? `
  -H "X-Signature: sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac '${token}' | sed 's/^.* //')" \\` : ''}
  -d "$BODY"`}</pre>
      <p className="muted">字段：service 服务名、message 错误信息、level 级别、stack 堆栈，其余字段原样保存供 AI 参考。</p>
      <p className="muted">支持批量：直接 POST 数组（一次最多 100 条）。字段名可通过映射自定义，值支持 a.b 点路径，例如 {'{"message": "msg", "service": "app.name"}'}。</p>
    </div>
  )
}

export default function Sources({ tick }: { tick: number }) {
  const [list, setList] = useState<Source[]>([])
  const [repos, setRepos] = useState<Repo[]>([])
  const [show, setShow] = useState(false)
  const [guideOf, setGuideOf] = useState<Source | null>(null)
  const [editing, setEditing] = useState<Source | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<SourceKind>('generic')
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
      setEditing(s); setName(s.name); setKind(s.kind ?? 'generic'); setSecret(s.secret); setMapping(JSON.stringify(s.mapping, null, 2)); setRepoId(s.repo_id ?? '')
    } else {
      setEditing(null); setName(''); setKind('generic'); setSecret(''); setMapping('{}'); setRepoId('')
    }
    setShow(true)
  }

  const save = async () => {
    let parsed: Record<string, string>
    try { parsed = JSON.parse(mapping || '{}') } catch { setErr('字段映射不是合法 JSON'); return }
    const payload = { name, kind, secret, mapping: parsed, repo_id: repoId || null }
    try {
      if (editing) await put(`/api/sources/${editing.id}`, payload)
      else {
        const created = await post<Source>('/api/sources', payload)
        // 新建后直接给出接入步骤，地址此时才有
        if (created.kind !== 'generic') setGuideOf(created)
      }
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
        <span className="muted">支持 Sentry、Alertmanager / Grafana 告警、OpenTelemetry 和自定义 JSON，选好类型后按「接入说明」配置即可</span>
      </div>
      <Card>
        {list.length === 0 ? <Empty text="暂无日志源" /> : (
          <table>
            <thead><tr><th>名称</th><th>类型</th><th>Webhook 地址</th><th>绑定仓库</th><th>校验</th><th>状态</th><th></th></tr></thead>
            <tbody>
              {list.map(s => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{KIND_LABEL[s.kind] ?? s.kind}</td>
                  <td>
                    <div className="copy-url">
                      <input readOnly value={urlOf(s)} className="mono" />
                      <button className="btn" onClick={() => copy(s)}>{copied === s.id ? '已复制' : '复制'}</button>
                    </div>
                  </td>
                  <td>{repoName(s.repo_id)}</td>
                  <td>{s.secret ? (s.kind === 'alertmanager' || s.kind === 'otlp' ? '令牌' : '签名') : '无'}</td>
                  <td>{s.enabled ? '启用' : '停用'}</td>
                  <td>
                    <button className="btn" onClick={() => setGuideOf(s)}>接入说明</button>{' '}
                    <button className="btn" onClick={() => open(s)}>编辑</button>{' '}
                    <button className="btn" onClick={async () => { if (confirm('更换后旧地址立即失效，需要到监控平台改成新地址。继续？')) { await post(`/api/sources/${s.id}/rotate`); get<Source[]>('/api/sources').then(setList) } }}>换地址</button>{' '}
                    <button className="btn danger" onClick={async () => { if (confirm(`删除日志源 ${s.name}？`)) { await del(`/api/sources/${s.id}`); setList(list.filter(x => x.id !== s.id)) } }}>删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {show && (
        <Modal title={editing ? '编辑日志源' : '新建日志源'} onClose={() => setShow(false)}>
          <div className="form-grid">
            <Field label="名称"><input value={name} onChange={e => setName(e.target.value)} placeholder="生产订单服务" /></Field>
            <Field label="类型">
              <select value={kind} onChange={e => setKind(e.target.value as SourceKind)}>
                {(Object.keys(KIND_LABEL) as SourceKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </Field>
          </div>
          <Field label="绑定仓库（可选，多项目时建议绑定）">
            <select value={repoId} onChange={e => setRepoId(e.target.value)}>
              <option value="">不绑定（按日志 service 名匹配仓库）</option>
              {repos.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label={SECRET_LABEL[kind]}>
            <div className="copy-url">
              <input value={secret} onChange={e => setSecret(e.target.value)} placeholder="留空则不校验" />
              {kind !== 'sentry' && <button className="btn" onClick={() => setSecret(randomHex())}>随机生成</button>}
            </div>
          </Field>
          {(kind === 'generic' || kind === 'alertmanager') && (
            <Field label={kind === 'generic' ? '字段映射（JSON，值支持 a.b 点路径）' : '字段映射（可选，路径相对单条告警，如 labels.app）'}>
              <textarea rows={4} value={mapping} onChange={e => setMapping(e.target.value)} className="mono" />
            </Field>
          )}
          {editing
            ? <details className="guide-box"><summary>接入说明</summary><SourceGuide kind={kind} url={urlOf(editing)} secret={secret} /></details>
            : kind !== 'generic' && <div className="muted" style={{ fontSize: 12 }}>保存后会显示带好地址的接入步骤。</div>}
          {err && <div className="error-text">{err}</div>}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={save}>保存</button>
            <button className="btn" onClick={() => setShow(false)}>取消</button>
          </div>
        </Modal>
      )}
      {guideOf && (
        <Modal title={`接入说明：${guideOf.name}（${KIND_LABEL[guideOf.kind]}）`} onClose={() => setGuideOf(null)}>
          <Field label="Webhook 地址">
            <div className="copy-url">
              <input readOnly value={urlOf(guideOf)} className="mono" />
              <button className="btn" onClick={() => copy(guideOf)}>{copied === guideOf.id ? '已复制' : '复制'}</button>
            </div>
          </Field>
          <SourceGuide kind={guideOf.kind} url={urlOf(guideOf)} secret={guideOf.secret} />
        </Modal>
      )}
    </div>
  )
}
