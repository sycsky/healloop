import { createChatSession, db, getChatSession, updateChatSession } from './db.js'
import { authorChat } from './engine.js'
import { now, tail } from './util.js'

// AI 助手对话：发送后立即返回，回复在后台生成并边生成边落库，页面轮询读取。
// 这样耗时再长也不会被反向代理掐断，刷新或关掉页面也不影响

export type ChatEvent =
  | { type: 'text'; id: string; text: string }
  | { type: 'tool'; id: string; name?: string; detail?: string; output?: string; status: 'running' | 'done' | 'error' }

export interface ChatHooks {
  onEvent: (e: ChatEvent) => void
  onSession: (sid: string) => void
  signal: AbortSignal
}

const running = new Map<string, AbortController>()

export const isChatRunning = (id: string) => running.has(id)
export const anyChatRunning = () => running.size > 0
export const stopChat = (id: string) => running.get(id)?.abort()

// 上次进程退出时没生成完的回复
export function recoverChats(): void {
  for (const row of db.prepare('SELECT id FROM chat_sessions').all() as { id: string }[]) {
    const s = getChatSession(row.id)!
    if (!s.messages.some(m => m.status === 'running')) continue
    updateChatSession(s.id, {
      messages: s.messages.map(m => m.status === 'running' ? { ...m, status: 'stopped', error: '服务重启，对话中断' } : m)
    })
  }
}

// 页面上下文：用户在事件或仓库页打开助手时附带。label 显示在消息下面，prompt 拼在发给模型的消息前面
export interface ChatContext { label: string; prompt: string }

export function startChat(sessionId: string | undefined, text: string, context?: ChatContext): { sessionId: string } | null {
  const existing = sessionId ? getChatSession(sessionId) : null
  if (existing && running.has(existing.id)) return null
  const session = existing ?? createChatSession(text.slice(0, 30))
  const id = session.id
  const reply = { role: 'assistant', parts: [] as ChatEvent[], status: 'running', error: '', ts: now() }
  const messages = [...session.messages, { role: 'user', text, ...(context ? { context: context.label } : {}), ts: now() }, reply]
  const save = () => updateChatSession(id, { messages })
  updateChatSession(id, { messages, title: session.messages.length ? session.title : text.slice(0, 30) })

  const abort = new AbortController()
  running.set(id, abort)
  const onEvent = (e: ChatEvent) => {
    const next = e.type === 'tool' && e.output ? { ...e, output: tail(e.output, 4000) } : e
    const i = reply.parts.findIndex(p => p.id === next.id)
    // 同一个 id 是对已有内容的更新（工具完成、文字增长）
    if (i < 0) reply.parts.push(next)
    else reply.parts[i] = { ...reply.parts[i], ...next } as ChatEvent
    save()
  }

  void authorChat(context ? `${context.prompt}\n\n${text}` : text, session.opencode_sid, {
    onEvent,
    onSession: sid => updateChatSession(id, { opencode_sid: sid }),
    signal: abort.signal
  }).then(
    () => { reply.status = 'done' },
    e => {
      reply.status = abort.signal.aborted ? 'stopped' : 'error'
      if (!abort.signal.aborted) reply.error = e instanceof Error ? e.message : String(e)
    }
  ).finally(() => {
    for (const p of reply.parts) if (p.type === 'tool' && p.status === 'running') p.status = 'error'
    running.delete(id)
    save()
  })
  return { sessionId: id }
}
