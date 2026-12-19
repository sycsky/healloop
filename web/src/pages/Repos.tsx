import { useEffect, useState } from 'react'
import { del, get, post, put, type ForgeKind, type Repo } from '../api.js'
import { Card, Empty, Field, Modal } from '../components.js'
import Tools from './Tools.js'
import Rules from './Rules.js'

const FORGE_LABEL: Record<ForgeKind, string> = { github: 'GitHub', gitlab: 'GitLab', gitea: 'Gitea / Forgejo' }

// 与后端 forge.ts 的识别规则一致，只用来在表单里提示
function detectForge(url: string): ForgeKind | null {
  const m = url.trim().match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)/i)
  const h = (m?.[1] ?? '').toLowerCase()
  if (!h) return null
  if (h === 'github.com' || h.startsWith('github.')) return 'github'
  if (h === 'gitlab.com' || /(^|[.-])gitlab([.-]|$)/.test(h)) return 'gitlab'
  if (h === 'codeberg.org' || /(^|[.-])(gitea|forgejo)([.-]|$)/.test(h)) return 'gitea'
  return null
}

const TOKEN_HINT: Record<ForgeKind, string> = {
  github: 'github.com 的仓库留空则用设置页的全局 GitHub Token，Enterprise 请单独填写。需要 Contents 与 Pull requests 读写权限',
  gitlab: 'Project / Personal Access Token，权限选 api 和 write_repository（Developer 及以上角色）',
  gitea: '应用令牌，权限选 repository 读写'
}

const EMPTY = {
  name: '', url: '', forge: '' as Repo['forge'], token: '', default_branch: 'main', services: '',
  test_cmd: '', lint_cmd: '', build_cmd: '',
  policy: 'pr' as Repo['policy'], deny_paths: '', max_daily_fixes: 5, enabled: true
}

export default function Repos({ tick }: { tick: number }) {
  const [list, setList] = useState<Repo[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState({ ...EMPTY })
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [toolsRepo, setToolsRepo] = useState<Repo | null>(null)
  const [rulesRepo, setRulesRepo] = useState<Repo | null>(null)

  useEffect(() => { get<Repo[]>('/api/repos').then(setList).catch(() => {}) }, [tick])

  const open = (r?: Repo) => {
    setErr('')
    if (r) {
      setEditing(r.id)
      setForm({
        name: r.name, url: r.url, forge: r.forge ?? '', token: r.token ?? '', default_branch: r.default_branch,
        services: r.services.join(', '), test_cmd: r.test_cmd, lint_cmd: r.lint_cmd, build_cmd: r.build_cmd,
        policy: r.policy, deny_paths: r.deny_paths.join(', '), max_daily_fixes: r.max_daily_fixes, enabled: !!r.enabled
      })
    } else {
      setEditing(null)
      setForm({ ...EMPTY })
    }
    setShow(true)
  }

  const save = async () => {
    const body = {
      name: form.name, url: form.url, forge: form.forge, token: form.token, default_branch: form.default_branch,
      services: form.services.split(/[,，]/).map(s => s.trim()).filter(Boolean),
      test_cmd: form.test_cmd, lint_cmd: form.lint_cmd, build_cmd: form.build_cmd,
      policy: form.policy,
      deny_paths: form.deny_paths.split(',').map(s => s.trim()).filter(Boolean),
      max_daily_fixes: Number(form.max_daily_fixes) || 5,
      enabled: form.enabled ? 1 : 0
    }
    try {
      if (editing) await put(`/api/repos/${editing}`, body)
      else await post('/api/repos', body)
      setShow(false)
      get<Repo[]>('/api/repos').then(setList)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存失败')
    }
  }

  const remove = async (r: Repo) => {
    if (!confirm(`删除仓库 ${r.name}？历史事件会保留。`)) return
    await del(`/api/repos/${r.id}`)
    setList(list.filter(x => x.id !== r.id))
  }

  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }))
  const detected = detectForge(form.url)
  const kind = form.forge || detected
  const isGithubCom = /(^|@|\/\/)github\.com[:/]/i.test(form.url.trim())

  return (
    <div>
      <h1 className="page-title">仓库</h1>
      <div className="toolbar">
        <button className="btn primary" onClick={() => open()}>新建仓库</button>
        <span className="muted">服务名通过逗号分隔绑定；* 表示兜底匹配所有服务</span>
      </div>
      <Card>
        {list.length === 0 ? <Empty text="暂无仓库配置" /> : (
          <table>
            <thead><tr><th>名称</th><th>平台</th><th>Git 地址</th><th>服务</th><th>策略</th><th>验证命令</th><th>状态</th><th></th></tr></thead>
            <tbody>
              {list.map(r => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{(r.forge || detectForge(r.url)) ? FORGE_LABEL[(r.forge || detectForge(r.url))!] : '-'}</td>
                  <td className="mono">{r.url}</td>
                  <td>{r.services.join(', ') || '-'}</td>
                  <td>{{ notify: '仅通知', pr: '开PR', direct: '直推主分支' }[r.policy]}</td>
                  <td className="mono">{[r.build_cmd, r.lint_cmd, r.test_cmd].filter(Boolean).join(' && ') || '-'}</td>
                  <td>{r.enabled ? '启用' : '停用'}{r.consecutive_fails >= 2 ? '（冷却中）' : ''}</td>
                  <td>
                    <button className="btn" onClick={() => setToolsRepo(r)}>技能{r.skills?.length ? `(${r.skills.length})` : ''}</button>{' '}
                    <button className="btn" onClick={() => setRulesRepo(r)}>
                      规范{r.rules?.some(x => x.status === 'active') ? `(${r.rules.filter(x => x.status === 'active').length})` : ''}
                      {r.rules?.some(x => x.status === 'pending') && <span className="badge orange" style={{ marginLeft: 4 }}>{r.rules.filter(x => x.status === 'pending').length} 待确认</span>}
                    </button>{' '}
                    <button className="btn" onClick={() => open(r)}>编辑</button>{' '}
                    <button className="btn danger" onClick={() => remove(r)}>删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {show && (
        <Modal title={editing ? '编辑仓库' : '新建仓库'} onClose={() => setShow(false)}>
          <div className="form-grid">
            <Field label="名称"><input value={form.name} onChange={e => set('name', e.target.value)} /></Field>
            <Field label="默认分支"><input value={form.default_branch} onChange={e => set('default_branch', e.target.value)} /></Field>
          </div>
          <Field label="Git 地址（https 或 ssh）">
            <input value={form.url} onChange={e => set('url', e.target.value)} placeholder="https://github.com/org/repo.git 或 https://gitlab.example.com/group/repo.git" />
          </Field>
          <div className="form-grid">
            <Field label={`代码平台${!form.forge && detected ? `（已识别为 ${FORGE_LABEL[detected]}）` : ''}`}>
              <select value={form.forge} onChange={e => set('forge', e.target.value)}>
                <option value="">按地址自动识别</option>
                {(Object.keys(FORGE_LABEL) as ForgeKind[]).map(k => <option key={k} value={k}>{FORGE_LABEL[k]}</option>)}
              </select>
            </Field>
            <Field label="访问令牌（用于拉取私有库、推送和开 PR）">
              <input type="password" value={form.token} onChange={e => set('token', e.target.value)}
                placeholder={form.token === '***' ? '' : isGithubCom ? '留空用全局 GitHub Token' : '留空则只推送分支，不开 PR'} />
            </Field>
          </div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
            {kind ? TOKEN_HINT[kind] : '自建实例的域名里没有 gitlab / gitea 字样时，请手动选择平台，否则无法自动开 PR。'}
            {' '}已保存的令牌显示为 ***，不改就保持原样。ssh 地址且不填令牌时使用本机的 ssh 密钥。
          </div>
          <Field label="绑定服务名（逗号分隔，* 兜底）">
            <input value={form.services} onChange={e => set('services', e.target.value)} placeholder="order-api, pay-api" />
          </Field>
          <div className="form-grid">
            <Field label="构建命令（可选）"><input value={form.build_cmd} onChange={e => set('build_cmd', e.target.value)} placeholder="npm run build" /></Field>
            <Field label="Lint 命令（可选）"><input value={form.lint_cmd} onChange={e => set('lint_cmd', e.target.value)} /></Field>
            <Field label="测试命令（强烈建议）"><input value={form.test_cmd} onChange={e => set('test_cmd', e.target.value)} placeholder="npm test" /></Field>
            <Field label="每日修复上限"><input type="number" value={form.max_daily_fixes} onChange={e => set('max_daily_fixes', e.target.value)} /></Field>
          </div>
          {form.policy === 'direct' && !form.test_cmd.trim() && <div className="error-text" style={{ marginBottom: 8 }}>没有配置测试命令时不会直推主分支，会改为提交分支或开 PR。</div>}
          <Field label="提交策略">
            <select value={form.policy} onChange={e => set('policy', e.target.value)}>
              <option value="pr">开 PR（推荐，人工审查合并）</option>
              <option value="notify">仅通知（不修代码）</option>
              <option value="direct">直推主分支（危险）</option>
            </select>
          </Field>
          <Field label="禁止修改路径（glob，逗号分隔）">
            <input value={form.deny_paths} onChange={e => set('deny_paths', e.target.value)} placeholder="migrations/**, .github/**, *.lock" />
          </Field>
          <Field label="启用">
            <input type="checkbox" style={{ width: 'auto' }} checked={form.enabled} onChange={e => set('enabled', e.target.checked)} />
          </Field>
          {err && <div className="error-text">{err}</div>}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={save}>保存</button>
            <button className="btn" onClick={() => setShow(false)}>取消</button>
          </div>
        </Modal>
      )}
      {rulesRepo && <Rules repo={rulesRepo} onClose={() => setRulesRepo(null)} onChanged={() => get<Repo[]>('/api/repos').then(setList)} />}
      {toolsRepo && <Tools repo={toolsRepo} onClose={() => setToolsRepo(null)} onSaved={() => { setToolsRepo(null); get<Repo[]>('/api/repos').then(setList) }} />}
    </div>
  )
}