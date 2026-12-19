import { createChatSession, db, getChatSession, updateChatSession } from './db.js'
import { authorChat } from './engine.js'
import { L } from './i18n.js'
import { now, tail } from './util.js'

// AI 助手对话：发送后立即返回，回复在后台生成并边生成边落库，页面轮询读取。
// 这样耗时再长也不会被反向代理掐断，刷新或关掉页面也不影响

// 助手请求的改动：pending 等用户确认；expired 是用户没处理就发了新消息
export type ActionStatus = 'pending' | 'running' | 'done' | 'failed' | 'rejected' | 'expired'

export interface ActionPart {
  type: 'action'
  id: string
  tool: string
  args: Record<string, unknown>
  title: string
  details?: string[]
  danger?: boolean
  // 操作对象在界面上的页面
  link?: string
  status: ActionStatus
  // 执行结果的一句话说明（给人看）
  result?: string
  // 交给 AI 的完整结果（密钥已抹掉）
  output?: string
  // 结果已经交回给 AI
  reported?: boolean
}

// 把操作的处理结果写成一条消息交给 AI。continuing：确认完马上接着做；否则是附在用户下一条消息前面
export function actionReport(parts: ActionPart[], continuing: boolean): string {
  const line = (p: ActionPart) => {
    const head = `- ${p.title}`
    switch (p.status) {
      case 'done': return `${head}${L({ zh: '：用户确认，已执行成功。', en: ': approved by the user and done.' })}${p.output ? `\n${L({ zh: '  结果：', en: '  Result: ' })}${p.output.length > 2000 ? `${p.output.slice(0, 2000)}…` : p.output}` : ''}`
      case 'failed': return `${head}${L({ zh: '：用户确认，但执行失败：', en: ': approved by the user, but it failed: ' })}${p.output || p.result || ''}`
      case 'rejected': return `${head}${L({ zh: '：用户拒绝，没有执行。', en: ': rejected by the user, not done.' })}`
      default: return `${head}${L({ zh: '：用户没有处理就发了新消息，没有执行。', en: ': the user moved on without deciding, not done.' })}`
    }
  }
  return [
    L({ zh: '[操作结果] 你请求的改动处理如下：', en: '[Action results] Here is what happened to the changes you asked for:' }),
    ...parts.map(line),
    continuing
      ? L({ zh: '根据结果继续完成用户的请求；已经完成的话，简要告诉用户结果。', en: 'Carry on with the user\'s request based on these results; if it\'s done, briefly tell the user the outcome.' })
      : L({ zh: '（以上是之前改动的结果，供参考。用户的新消息在下面。）', en: '(These are the results of earlier changes, for reference. The user\'s new message follows.)' })
  ].join('\n')
}

export type ChatEvent =
  | { type: 'text'; id: string; text: string }
  | { type: 'tool'; id: string; name?: string; detail?: string; output?: string; status: 'running' | 'done' | 'error' }
  | ActionPart

export interface ChatHooks {
  chatId: string
  onEvent: (e: ChatEvent) => void
  onSession: (sid: string) => void
  signal: AbortSignal
}

const running = new Map<string, { abort: AbortController; onEvent: (e: ChatEvent) => void }>()

export const isChatRunning = (id: string) => running.has(id)
export const anyChatRunning = () => running.size > 0
export const runningChats = () => [...running.keys()]
export const stopChat = (id: string) => running.get(id)?.abort.abort()

// 往正在生成的回复里加一段（或按 id 更新已有的一段）。对话不在回复中时返回 false
export function pushChatEvent(chatId: string, e: ChatEvent): boolean {
  const r = running.get(chatId)
  if (!r) return false
  r.onEvent(e)
  return true
}

// 上次进程退出时没生成完的回复、没执行完的操作
export function recoverChats(): void {
  for (const row of db.prepare('SELECT id FROM chat_sessions').all() as { id: string }[]) {
    const s = getChatSession(row.id)!
    const broken = (m: any) => m.status === 'running' || (m.parts ?? []).some((p: any) => p.type === 'action' && p.status === 'running')
    if (!s.messages.some(broken)) continue
    updateChatSession(s.id, {
      messages: s.messages.map(m => broken(m) ? {
        ...m,
        ...(m.status === 'running' ? { status: 'stopped', error: '服务重启，对话中断' } : {}),
        parts: (m.parts ?? []).map((p: any) => p.type === 'action' && p.status === 'running'
          ? { ...p, status: 'failed', result: L({ zh: '执行中服务重启了，不确定有没有生效，请到对应页面核对', en: 'The server restarted while this was running. Check the page to see whether it took effect.' }) }
          : p)
      } : m)
    })
  }
}

// 页面上下文：用户在事件或仓库页打开助手时附带。label 显示在消息下面，prompt 拼在发给模型的消息前面
export interface ChatContext { label: string; prompt: string }

// actionResult：不是用户打的字，是把操作结果交回给 AI 的消息，界面上显示成一行说明
export function startChat(sessionId: string | undefined, text: string, context?: ChatContext, opts: { actionResult?: boolean } = {}): { sessionId: string } | null {
  const existing = sessionId ? getChatSession(sessionId) : null
  if (existing && running.has(existing.id)) return null
  const session = existing ?? createChatSession(text.slice(0, 30))
  const id = session.id
  const reply = { role: 'assistant', parts: [] as ChatEvent[], status: 'running', error: '', ts: now() }
  // 用户发了新消息，之前没处理的确认就作废：对话已经往下走了，再执行容易出乎意料。
  // 还没告诉 AI 的结果（拒绝的、作废的）附在这条消息前面，免得它以为已经做了
  const unreported: ActionPart[] = []
  const previous = opts.actionResult ? session.messages : session.messages.map(m => {
    if (!(m.parts ?? []).some((p: any) => p.type === 'action' && !p.reported)) return m
    return {
      ...m,
      parts: m.parts.map((p: any) => {
        if (p.type !== 'action' || p.reported || p.status === 'running') return p
        const next = { ...p, status: p.status === 'pending' ? 'expired' : p.status, reported: true }
        unreported.push(next)
        return next
      })
    }
  })
  const report = unreported.length ? actionReport(unreported, false) : ''
  const user = { role: 'user', text, ...(context ? { context: context.label } : {}), ...(opts.actionResult ? { kind: 'action_result' } : {}), ts: now() }
  const messages = [...previous, user, reply]
  const save = () => updateChatSession(id, { messages })
  updateChatSession(id, { messages, title: session.messages.length ? session.title : text.slice(0, 30) })

  const abort = new AbortController()
  const onEvent = (e: ChatEvent) => {
    const next = e.type === 'tool' && e.output ? { ...e, output: tail(e.output, 4000) } : e
    const i = reply.parts.findIndex(p => p.id === next.id)
    // 同一个 id 是对已有内容的更新（工具完成、文字增长）
    if (i < 0) reply.parts.push(next)
    else reply.parts[i] = { ...reply.parts[i], ...next } as ChatEvent
    save()
  }
  running.set(id, { abort, onEvent })

  void authorChat([report, context?.prompt, text].filter(Boolean).join('\n\n'), session.opencode_sid, {
    chatId: id,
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
