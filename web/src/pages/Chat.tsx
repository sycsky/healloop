import { useEffect, useRef, useState } from 'react'
import { del, get, post } from '../api.js'

interface Msg { role: 'user' | 'assistant'; text: string; tools?: string[] }
interface SessionMeta { id: string; title: string; count: number; updated_at: string }

export default function FloatingChat() {
  const [open, setOpen] = useState(false)
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [activeId, setActiveId] = useState<string | null>(localStorage.getItem('ad-chat-active'))
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, busy, open])

  const loadSessions = async (pick?: string) => {
    const list = await get<SessionMeta[]>('/api/chat/sessions')
    setSessions(list)
    const want = pick ?? activeId
    const target = list.find(s => s.id === want) ?? list[0]
    if (target) {
      setActiveId(target.id)
      localStorage.setItem('ad-chat-active', target.id)
      const s = await get<{ messages: Msg[] }>(`/api/chat/sessions/${target.id}`)
      setMsgs(s.messages)
    } else {
      setActiveId(null)
      setMsgs([])
    }
  }

  useEffect(() => { if (open) loadSessions().catch(() => {}) }, [open])

  const switchSession = async (id: string) => {
    setActiveId(id)
    localStorage.setItem('ad-chat-active', id)
    const s = await get<{ messages: Msg[] }>(`/api/chat/sessions/${id}`)
    setMsgs(s.messages)
    setErr('')
  }

  const newSession = async () => {
    const s = await post<{ id: string }>('/api/chat/sessions', { title: '新会话' })
    setActiveId(s.id)
    localStorage.setItem('ad-chat-active', s.id)
    setMsgs([])
    setErr('')
    await loadSessions(s.id)
  }

  const removeSession = async () => {
    if (!activeId || !confirm('删除当前会话？')) return
    await del(`/api/chat/sessions/${activeId}`)
    localStorage.removeItem('ad-chat-active')
    setActiveId(null)
    await loadSessions()
  }

  const send = async () => {
    const text = input.trim()
    if (!text || busy) return
    setInput(''); setErr('')
    setMsgs(m => [...m, { role: 'user', text }])
    setBusy(true)
    try {
      const r = await post<{ reply: string; tools: string[]; sessionId: string }>('/api/chat', { sessionId: activeId, message: text })
      setActiveId(r.sessionId)
      localStorage.setItem('ad-chat-active', r.sessionId)
      setMsgs(m => [...m, { role: 'assistant', text: r.reply, tools: r.tools }])
      await loadSessions(r.sessionId)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '发送失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {open && (
        <div className="chat-panel">
          <div className="chat-head">
            <select value={activeId ?? ''} onChange={e => switchSession(e.target.value)} style={{ maxWidth: 180 }}>
              {sessions.length === 0 && <option value="">（无会话）</option>}
              {sessions.map(s => <option key={s.id} value={s.id}>{s.title}（{s.count}）</option>)}
            </select>
            <span>
              <button className="btn ghost" onClick={newSession}>新建</button>
              <button className="btn ghost" onClick={removeSession} disabled={!activeId}>删除</button>
              <button className="btn ghost" onClick={() => setOpen(false)}>收起</button>
            </span>
          </div>
          <div className="chat-body">
            {msgs.length === 0 && <div className="muted" style={{ fontSize: 12, padding: 8 }}>直接说需求，例如「给 order-api 仓库加个查生产日志的技能，地址从环境变量 LOG_URL 读」。AI 会编写脚本+文档并注册。会话已持久化，刷新不丢。</div>}
            {msgs.map((m, i) => (
              <div key={i} style={{ marginBottom: 10 }}>
                <div className="muted" style={{ fontSize: 11, marginBottom: 2 }}>{m.role === 'user' ? '你' : 'AI'}{m.tools?.length ? ` · ${m.tools.join(', ')}` : ''}</div>
                <div className={m.role === 'user' ? 'chat-msg user' : 'chat-msg'}>{m.text}</div>
              </div>
            ))}
            {busy && <div className="muted" style={{ fontSize: 12 }}>AI 正在思考/编写…（可能几十秒）</div>}
            <div ref={endRef} />
          </div>
          {err && <div className="error-text" style={{ padding: '0 10px 6px' }}>{err}</div>}
          <div className="chat-input">
            <textarea rows={2} value={input} placeholder="描述需求… Enter 发送"
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
            <button className="btn primary" onClick={send} disabled={busy}>{busy ? '…' : '发送'}</button>
          </div>
        </div>
      )}
      <button className="chat-fab" onClick={() => setOpen(o => !o)}>{open ? '×' : 'AI 助手'}</button>
    </>
  )
}