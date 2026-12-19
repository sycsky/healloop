import { useState } from 'react'
import { del, fmtTime, post, put, type Repo, type RepoRule } from '../api.js'
import { Modal } from '../components.js'

// 修复规范：从维护者对 AI 修复的修改中学到的待确认，确认后进入修复、审查、对抗测试的提示词
export default function Rules({ repo, onClose, onChanged }: { repo: Repo; onClose: () => void; onChanged: () => void }) {
  const [rules, setRules] = useState<RepoRule[]>(repo.rules ?? [])
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const base = `/api/repos/${repo.id}/rules`

  const run = async (fn: () => Promise<void>) => {
    setErr('')
    try { await fn(); onChanged() } catch (e) { setErr(e instanceof Error ? e.message : '操作失败') }
  }
  const patch = (id: string, p: Partial<RepoRule>) => run(async () => {
    const r = await put<RepoRule>(`${base}/${id}`, p)
    setRules(rs => rs.map(x => x.id === id ? r : x))
    setEditing(null)
  })
  const remove = (r: RepoRule) => {
    if (!confirm(`删除规范「${r.text.slice(0, 40)}」？`)) return
    void run(async () => {
      await del(`${base}/${r.id}`)
      setRules(rs => rs.filter(x => x.id !== r.id))
    })
  }
  const add = () => run(async () => {
    const r = await post<RepoRule>(base, { text })
    setRules(rs => [...rs, r])
    setText('')
  })

  const item = (r: RepoRule) => (
    <div key={r.id} className="rule">
      {editing === r.id ? (
        <textarea rows={2} value={draft} onChange={e => setDraft(e.target.value)} />
      ) : (
        <div>{r.text}</div>
      )}
      {r.why && <div className="muted" style={{ fontSize: 12 }}>{r.why}</div>}
      <div className="muted" style={{ fontSize: 12 }}>
        {r.pr_url ? <>学自 <a href={r.pr_url} target="_blank" rel="noreferrer">{r.pr_url.replace(/^https?:\/\/[^/]+\//, '')}</a></> : '手动添加'}
        {r.incident_id && <> · <a href={`#/incidents/${r.incident_id}`}>事件</a></>}
        {' · '}{fmtTime(r.created_at)}
      </div>
      <div className="btn-row" style={{ marginTop: 6 }}>
        {editing === r.id ? <>
          <button className="btn primary" onClick={() => patch(r.id, { text: draft })}>保存</button>
          <button className="btn" onClick={() => setEditing(null)}>取消</button>
        </> : <>
          {r.status === 'pending' && <button className="btn primary" onClick={() => patch(r.id, { status: 'active' })}>确认</button>}
          <button className="btn" onClick={() => { setEditing(r.id); setDraft(r.text) }}>编辑</button>
          {r.status === 'active' && <button className="btn" onClick={() => patch(r.id, { status: 'pending' })}>暂停使用</button>}
          <button className="btn danger" onClick={() => remove(r)}>删除</button>
        </>}
      </div>
    </div>
  )

  const pending = rules.filter(r => r.status === 'pending')
  const active = rules.filter(r => r.status === 'active')
  return (
    <Modal title={`修复规范 · ${repo.name}`} onClose={onClose}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
        AI 开的 PR 被你修改后合并时，healloop 会对比 AI 的版本和你合并的版本，总结出这个仓库的修复规范。
        新规范要你确认后才生效；生效的规范会写进以后的修复、审查和对抗测试提示词。
      </div>
      {pending.length > 0 && <>
        <div className="section-sub">待确认（{pending.length}）</div>
        {pending.map(item)}
      </>}
      <div className="section-sub">生效中（{active.length}）</div>
      {active.length ? active.map(item) : <div className="muted" style={{ marginBottom: 8 }}>还没有生效的规范</div>}
      <div className="section-sub">手动添加</div>
      <div className="btn-row">
        <input value={text} onChange={e => setText(e.target.value)} placeholder="例如：查不到记录时抛 NotFoundError，不要返回 null" />
        <button className="btn primary" disabled={!text.trim()} onClick={add}>添加</button>
      </div>
      {err && <div className="error-text" style={{ marginTop: 8 }}>{err}</div>}
    </Modal>
  )
}
