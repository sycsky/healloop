import { useEffect, useRef, useState } from 'react'
import { Plus, Sparkles, Trash2, X } from 'lucide-react'
import { del, get, post } from '../api.js'
import { Markdown } from '@/components/Markdown'

type Part =
  | { type: 'text'; id: string; text: string }
  | { type: 'tool'; id: string; name: string; detail?: string; output?: string; status: 'running' | 'done' | 'error' }
interface Msg {
  role: 'user' | 'assistant'; text?: string; ts?: string
  parts?: Part[]; status?: 'running' | 'done' | 'stopped' | 'error'; error?: string
  tools?: string[] // 旧版本保存的消息
}
interface SessionMeta { id: string; title: string; count: number; updated_at: string }

function Reply({ m }: { m: Msg }) {
  if (!m.parts) return <div className="chat-msg"><Markdown className="gap-2 text-[13px]" text={m.text ?? ''} /></div>
  const seconds = Math.max(0, Math.round((Date.now() - new Date(m.ts ?? Date.now()).getTime()) / 1000))
  return (
    <>
      {m.parts.map(p => p.type === 'text'
        ? <div key={p.id} className="chat-msg"><Markdown className="gap-2 text-[13px]" text={p.text} /></div>
        : (
          <details key={p.id} className={`chat-tool ${p.status}`}>
            <summary><span className="dot">●</span> <b>{p.name}</b> <span className="mono">{p.detail?.split('\n')[0]}</span></summary>
            <pre className="pre-box">{[p.detail, p.output].filter(Boolean).join('\n\n') || '（暂无输出）'}</pre>
          </details>
        ))}
      {m.status === 'running' && <div className="muted chat-working">运行中… {seconds}s（Esc 停止）</div>}
      {m.status === 'stopped' && <div className="muted chat-working">{m.error || '已停止'}</div>}
      {m.status === 'error' && <div className="error-text">{m.error}</div>}
    </>
  )
}

// 右侧抽屉：从顶栏的「问 AI」打开，收起或刷新页面不会中断回复
export default function ChatDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [activeId, setActiveId] = useState<string | null>(localStorage.getItem('ad-chat-active'))
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const busy = sending || msgs[msgs.length - 1]?.status === 'running'

  // 停在底部时跟随新内容，往上翻看时不打扰
  useEffect(() => {
    const el = bodyRef.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [msgs, open])

  useEffect(() => {
    if (!open || !activeId || msgs[msgs.length - 1]?.status !== 'running') return
    let stale = false
    const timer = setTimeout(async () => {
      try {
        const s = await get<{ messages: Msg[] }>(`/api/chat/sessions/${activeId}`)
        if (!stale) setMsgs(s.messages)
      } catch {
        if (!stale) setMsgs(m => [...m]) // 网络抖动，下一轮再拉
      }
    }, 1000)
    return () => { stale = true; clearTimeout(timer) }
  }, [msgs, open, activeId])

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
    follow.current = true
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
    setInput(''); setErr(''); setSending(true)
    follow.current = true
    try {
      const r = await post<{ sessionId: string }>('/api/chat', { sessionId: activeId, message: text })
      localStorage.setItem('ad-chat-active', r.sessionId)
      await loadSessions(r.sessionId)
    } catch (e) {
      setInput(text)
      setErr(e instanceof Error ? e.message : '发送失败')
    } finally {
      setSending(false)
    }
  }

  const stop = () => { if (activeId) void post(`/api/chat/sessions/${activeId}/stop`) }

  if (!open) return null
  return (
    <aside aria-label="AI 助手"
      className="legacy fixed inset-y-0 right-0 z-40 flex w-full max-w-[460px] flex-col border-l border-line-strong bg-surface shadow-2xl shadow-black/50 animate-in slide-in-from-right duration-200 motion-reduce:animate-none"
      onKeyDown={e => { if (e.key === 'Escape') { if (busy) stop(); else onClose() } }}>
      <div className="flex h-[60px] shrink-0 items-center gap-2 border-b border-line px-4">
        <Sparkles className="size-4 text-accent" aria-hidden />
        <span className="font-semibold">AI 助手</span>
        <select aria-label="会话" value={activeId ?? ''} onChange={e => switchSession(e.target.value)} style={{ width: 'auto', maxWidth: 170, marginLeft: 'auto' }}>
          {sessions.length === 0 && <option value="">（无会话）</option>}
          {sessions.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
        <button className="btn ghost" onClick={newSession} aria-label="新建会话" title="新建会话"><Plus className="size-4" /></button>
        <button className="btn ghost" onClick={removeSession} disabled={!activeId} aria-label="删除当前会话" title="删除当前会话"><Trash2 className="size-4" /></button>
        <button className="btn ghost" onClick={onClose} aria-label="收起" title="收起（Esc）"><X className="size-4" /></button>
      </div>
      <div className="flex-1 overflow-auto px-4 py-3" ref={bodyRef}
        onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {msgs.length === 0 && <div className="muted" style={{ fontSize: 13, padding: 8 }}>直接说需求，例如「给 order-api 仓库加个查生产日志的技能，地址从环境变量 LOG_URL 读」。AI 会编写脚本和文档并注册。收起或刷新页面不会中断回复。</div>}
        {msgs.map((m, i) => (
          <div key={i} style={{ marginBottom: 12 }}>
            <div className="muted" style={{ fontSize: 11, marginBottom: 3 }}>{m.role === 'user' ? '你' : 'AI'}{m.tools?.length ? ` · ${m.tools.join(', ')}` : ''}</div>
            {m.role === 'user' ? <div className="chat-msg user">{m.text}</div> : <Reply m={m} />}
          </div>
        ))}
      </div>
      {err && <div className="error-text" style={{ padding: '0 16px 6px' }}>{err}</div>}
      <div className="flex shrink-0 gap-2 border-t border-line p-3">
        <textarea rows={3} value={input} placeholder="描述需求，Enter 发送，Shift+Enter 换行" aria-label="消息" style={{ flex: 1, resize: 'none' }}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        {busy
          ? <button className="btn danger" style={{ alignSelf: 'flex-end' }} onClick={stop}>停止</button>
          : <button className="btn primary" style={{ alignSelf: 'flex-end' }} onClick={send}>发送</button>}
      </div>
    </aside>
  )
}