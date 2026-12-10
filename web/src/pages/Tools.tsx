import { useState } from 'react'
import { put, type Repo } from '../api.js'
import { Field, Modal } from '../components.js'

interface Skill { name: string; description: string; doc: string; script: string }
const EMPTY: Skill = { name: '', description: '', doc: '', script: '' }

export default function Tools({ repo, onClose, onSaved }: { repo: Repo; onClose: () => void; onSaved: () => void }) {
  const [skills, setSkills] = useState<Skill[]>(JSON.parse(JSON.stringify(repo.skills ?? [])))
  const [editing, setEditing] = useState<Skill | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [env, setEnv] = useState<Record<string, string>>({ ...(repo.env ?? {}) })
  const [nk, setNk] = useState('')
  const [nv, setNv] = useState('')
  const [err, setErr] = useState('')

  const persistSkills = async (next: Skill[]) => {
    try { await put(`/api/repos/${repo.id}`, { skills: next }); onSaved() }
    catch (e) { setErr(e instanceof Error ? e.message : '保存失败') }
  }
  const saveEnv = async () => {
    try { await put(`/api/repos/${repo.id}`, { env }); onSaved() }
    catch (e) { setErr(e instanceof Error ? e.message : '保存环境变量失败') }
  }

  const saveSkill = () => {
    if (!editing) return
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(editing.name)) { setErr('技能名只能用字母/数字/下划线'); return }
    if (!editing.script.trim()) { setErr('脚本不能为空'); return }
    if (isNew && skills.some(s => s.name === editing.name)) { setErr('技能名已存在'); return }
    const next = isNew ? [...skills, editing] : skills.map(s => s.name === editing.name ? editing : s)
    setSkills(next); setEditing(null); void persistSkills(next)
  }

  return (
    <Modal title={`技能与环境变量 · ${repo.name}`} onClose={onClose}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
        技能 = 说明文档 + 脚本，修复时以编码引擎的原生 skill 提供給 AI。脚本从 .devops-env.json 读下方环境变量、process.argv[2] 读 JSON 参数。也可在「AI 工坊」让 AI 直接造技能。
      </div>

      <div className="section-sub">技能</div>
      <table>
        <thead><tr><th>名称</th><th>说明</th><th></th></tr></thead>
        <tbody>
          {skills.map(s => (
            <tr key={s.name}>
              <td className="mono">{s.name}</td>
              <td>{s.description || '-'}</td>
              <td>
                <button className="btn" onClick={() => { setEditing(JSON.parse(JSON.stringify(s))); setIsNew(false); setErr('') }}>编辑</button>{' '}
                <button className="btn danger" onClick={() => { const next = skills.filter(x => x.name !== s.name); setSkills(next); void persistSkills(next) }}>删除</button>
              </td>
            </tr>
          ))}
          {skills.length === 0 && <tr><td colSpan={3} className="muted">暂无技能</td></tr>}
        </tbody>
      </table>
      <div className="btn-row" style={{ margin: '10px 0' }}>
        <button className="btn primary" onClick={() => { setEditing({ ...EMPTY }); setIsNew(true); setErr('') }}>添加技能</button>
      </div>

      {editing && (
        <div className="card" style={{ background: '#0d1117' }}>
          <div className="section-sub">{isNew ? '新增技能' : `编辑 ${editing.name}`}</div>
          <div className="form-grid">
            <Field label="技能名"><input value={editing.name} disabled={!isNew} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="prod_logs" /></Field>
            <Field label="一句话说明"><input value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} placeholder="查询生产日志链路" /></Field>
          </div>
          <Field label="说明文档（Markdown：用途/用法/参数/所需env/示例）">
            <textarea rows={5} className="mono" value={editing.doc} onChange={e => setEditing({ ...editing, doc: e.target.value })} />
          </Field>
          <Field label="脚本（Node ESM，读 .devops-env.json + argv[2]，结果打印 stdout）">
            <textarea rows={8} className="mono" value={editing.script} onChange={e => setEditing({ ...editing, script: e.target.value })} />
          </Field>
          {err && <div className="error-text">{err}</div>}
          <div className="btn-row" style={{ marginTop: 8 }}>
            <button className="btn primary" onClick={saveSkill}>保存技能</button>
            <button className="btn" onClick={() => setEditing(null)}>取消</button>
          </div>
        </div>
      )}

      <div className="section-sub">仓库环境变量（技能脚本的配置参数）</div>
      <table>
        <thead><tr><th>Key</th><th>Value</th><th></th></tr></thead>
        <tbody>
          {Object.entries(env).map(([k, v]) => (
            <tr key={k}>
              <td className="mono">{k}</td>
              <td><input value={v} onChange={e => setEnv({ ...env, [k]: e.target.value })} /></td>
              <td><button className="btn danger" onClick={() => { const n = { ...env }; delete n[k]; setEnv(n) }}>删</button></td>
            </tr>
          ))}
          <tr>
            <td><input value={nk} onChange={e => setNk(e.target.value)} placeholder="LOG_URL" /></td>
            <td><input value={nv} onChange={e => setNv(e.target.value)} placeholder="https://..." /></td>
            <td><button className="btn" onClick={() => { if (nk.trim()) { setEnv({ ...env, [nk.trim()]: nv }); setNk(''); setNv('') } }}>加</button></td>
          </tr>
        </tbody>
      </table>
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn primary" onClick={saveEnv}>保存环境变量</button>
        <button className="btn" onClick={onClose}>关闭</button>
      </div>
    </Modal>
  )
}