import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowUp, Check, ChevronDown, Link2, Loader2, Plus, Sparkles, Square, Trash2, X } from 'lucide-react'
import { del, post } from '@/api'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { t } from '@/i18n'
import { ENGINE_LABEL, engineProblem } from '@/features/settings/EngineInstall'
import { useChatSession, useChatSessions, useHealth, useRepos } from '@/lib/queries'
import { relativeTime } from '@/lib/time'
import { cn, errorText, isTouch } from '@/lib/utils'
import { MessageList } from './Messages'
import { usePageContext, type PageContext } from './pageContext'

const ACTIVE_KEY = 'ad-chat-active'

function suggestions(ctx: PageContext | null, firstRepo: string): string[] {
  if (ctx?.kind === 'incident') {
    return ctx.repoName
      ? [t('这个事件为什么没修好？看看修复记录'), t('重新修复这个事件'), t('给 {repo} 加一个能查这类报错相关日志的技能', { repo: ctx.repoName })]
      : [t('这个报错的服务还没有对应的仓库，列出现有的仓库看看')]
  }
  if (ctx?.kind === 'repo') return [t('这个仓库最近的事件怎么样？'), t('我想给这个仓库加个功能，先帮我把需求理清楚再提'), t('给这个仓库加一个查生产日志的技能，地址从环境变量 LOG_URL 读'), t('这个仓库现在有哪些技能和环境变量？')]
  return [
    t('现在有哪些事件要我处理？'),
    t('最近两周修复得怎么样？哪个仓库失败最多？'),
    t('给 {repo} 仓库加个查生产日志的技能，地址从环境变量 LOG_URL 读', { repo: firstRepo || 'order-api' })
  ]
}

// 编码引擎没准备好时助手也用不了：和修复用的是同一个引擎
function EngineWarning() {
  const health = useHealth().data
  const problem = health && engineProblem(health)
  if (!problem) return null
  const name = ENGINE_LABEL[health.engine.name]
  return (
    <div className="mx-4 mt-3 flex gap-2.5 rounded-lg border border-warn/30 bg-warn/[0.06] px-3 py-2.5 text-xs leading-relaxed text-warn-fg">
      <AlertTriangle className="mt-px size-3.5 shrink-0" />
      <div>
        {problem === 'login' ? t('Claude Code 要重新登录，AI 助手和修复都用不了。')
          : problem === 'installing' ? t('正在安装 {name}，装好后 AI 助手和修复就能用。', { name })
          : problem === 'missing' ? t('服务器上没有 {name}，AI 助手和修复都用不了。', { name })
          : t('{name} 启动不了，AI 助手和修复都用不了。', { name })}
        <Link to="/settings" search={{ section: 'engine' }} className="ml-1 text-warn-fg underline">{t('去设置')}</Link>
      </div>
    </div>
  )
}

// 侧栏右边那块内容区的正中间
const CENTER = 'md:left-[calc(50%+116px)] md:-translate-x-1/2'

// 收起时浮在每一页底部中间的一条，点开就从这里展开成对话。只在电脑上有，手机上用底栏的「问 AI」
function AskBar({ running, unread, drafted, onOpen, autoFocus }: { running: boolean; unread: boolean; drafted: boolean; onOpen: () => void; autoFocus: boolean }) {
  const ref = useRef<HTMLButtonElement>(null)
  // 刚从面板收起来的：焦点接回这里，键盘用户不用从页首重新走一遍
  useEffect(() => { if (autoFocus && document.activeElement === document.body) ref.current?.focus({ preventScroll: true }) }, [autoFocus])
  return (
    <div className={cn('fixed bottom-[calc(20px+env(safe-area-inset-bottom))] isolate z-30 hidden w-[min(352px,calc(100vw-264px))] md:block', CENTER,
      'before:pointer-events-none before:absolute before:inset-x-[6%] before:top-[30%] before:-bottom-1.5 before:-z-10 before:rounded-full before:bg-accent before:opacity-25 before:blur-lg before:transition-opacity hover:before:opacity-45',
      running && 'before:opacity-45')}>
      <button ref={ref} type="button" onClick={onOpen} aria-expanded={false}
        className="flex h-11 w-full animate-in items-center gap-2.5 rounded-full border border-line-strong bg-surface-2/90 px-4 text-left text-[13px] text-fg-2 shadow-xl shadow-shade backdrop-blur-xl transition-colors duration-200 fade-in slide-in-from-bottom-2 hover:border-line-hover hover:bg-surface-3 hover:text-fg motion-reduce:animate-none">
        <Sparkles className="size-4 shrink-0 text-accent" aria-hidden />
        <span className={cn('min-w-0 flex-1 truncate', (running || unread) && 'text-fg')} aria-live="polite">
          {running ? t('AI 正在处理…') : unread ? t('AI 回复你了') : drafted ? t('接着写没发出去的消息') : t('问 AI，或让它替你操作')}
        </span>
        {running ? <Loader2 className="size-4 shrink-0 animate-spin text-accent-fg" aria-hidden /> : unread && <span className="size-2 shrink-0 rounded-full bg-accent" aria-hidden />}
      </button>
    </div>
  )
}

// AI 助手：点底部中间的「问 AI」或用 ⌘K 打开，从底部展开，浮在页面上；手机上是底部导航栏的一项，占满导航栏以上的整个屏幕。
// 回复在服务端后台生成，收起面板、刷新页面都不会中断
export function AssistantPanel({ open, onOpen, onClose, draft }: { open: boolean; onOpen: () => void; onClose: () => void; draft: { text: string; n: number } | null }) {
  const qc = useQueryClient()
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))
  const [input, setInput] = useState('')
  const [err, setErr] = useState('')
  const [detached, setDetached] = useState<string[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const sessions = useChatSessions(open).data ?? []
  const sq = useChatSession(activeId)
  const session = sq.data
  const messages = session?.messages ?? []
  const ctx = usePageContext()
  const firstRepo = useRepos().data?.find(r => r.id !== 'repo_selftest')?.name ?? ''
  const asideRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)

  const select = (id: string | null) => {
    setActiveId(id)
    if (id) localStorage.setItem(ACTIVE_KEY, id)
    else localStorage.removeItem(ACTIVE_KEY)
    setErr('')
    follow.current = true
  }
  // 会话被删了（别的标签页、或数据目录换了）：回到新会话
  useEffect(() => { if (sq.isError && /not found|404/i.test(errorText(sq.error))) select(null) }, [sq.isError, sq.error])

  // 同一个会话里已经带过这个上下文就不再重复带
  const sentBefore = !!ctx && messages.some(m => m.context === ctx.label)
  const attach = !!ctx && !sentBefore && !detached.includes(ctx.key)

  const send = useMutation({
    mutationFn: (v: { text: string; context?: PageContext }) => post<{ sessionId: string }>('/api/chat', {
      sessionId: activeId, message: v.text, context: v.context && { label: v.context.label, prompt: v.context.prompt }
    }),
    onSuccess: r => {
      select(r.sessionId)
      void qc.invalidateQueries({ queryKey: ['chat'] })
    },
    onError: (e, v) => { setInput(v.text); setErr(errorText(e, t('发送失败'))) }
  })
  const running = messages.at(-1)?.status === 'running'
  const busy = running || send.isPending
  // 收起的时候回复完了：在底部那一条上提示，打开就算看过
  const [unread, setUnread] = useState(false)
  const last = useRef({ running, open })
  useEffect(() => {
    if (open) setUnread(false)
    else if (last.current.running && !running) setUnread(true)
    last.current = { running, open }
  }, [open, running])

  // 确认或拒绝助手请求的改动。确认后服务端执行并把结果交回给 AI，AI 接着回复
  const [deciding, setDeciding] = useState<string | null>(null)
  const decide = async (actionId: string, approve: boolean) => {
    if (!activeId) return
    setDeciding(actionId); setErr('')
    try {
      await post(`/api/chat/sessions/${activeId}/actions/${actionId}`, { approve })
      follow.current = true
    } catch (e) {
      setErr(errorText(e, t('操作失败')))
    } finally {
      setDeciding(null)
      void qc.invalidateQueries({ queryKey: ['chat'] })
    }
  }

  const submit = () => {
    const text = input.trim()
    if (!text || busy) return
    setInput(''); setErr('')
    follow.current = true
    send.mutate({ text, context: attach ? ctx! : undefined })
  }
  const stop = async () => {
    if (!activeId) return
    await post(`/api/chat/sessions/${activeId}/stop`).catch(() => {})
    void qc.invalidateQueries({ queryKey: ['chat', activeId] })
  }
  const remove = async () => {
    if (!activeId) return
    try {
      await del(`/api/chat/sessions/${activeId}`)
      qc.removeQueries({ queryKey: ['chat', activeId] })
      select(null)
      void qc.invalidateQueries({ queryKey: ['chat'], exact: true })
    } catch (e) {
      setErr(errorText(e, t('删除失败')))
    }
  }

  // 停在底部时跟着新内容走，往上翻看时不打扰
  useEffect(() => {
    const el = bodyRef.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [messages, send.isPending, open])
  // 打开时、从别处带着草稿打开时，把焦点放到输入框。触屏上直接打开不抢焦点：一弹键盘，建议的问题就看不到了
  useEffect(() => { if (open && !isTouch()) inputRef.current?.focus() }, [open])
  useEffect(() => {
    if (!draft) return
    setInput(draft.text)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) }
    })
  }, [draft])
  // 输入框随内容长高，最多 8 行左右
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [input, open])

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // 中文输入法选词时的回车不算发送
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault()
      submit()
    }
  }

  if (!open) return <AskBar running={busy} unread={unread} drafted={!!input.trim()} onOpen={onOpen} autoFocus={last.current.open} />
  const title = session?.title || (activeId ? '…' : t('新会话'))
  const pending = send.isPending ? send.variables : undefined
  const shown = pending
    ? [...messages, { role: 'user' as const, text: pending.text, context: pending.context?.label }]
    : messages

  return (
    <aside ref={asideRef} aria-label={t('AI 助手')}
      className={cn('fixed inset-x-0 top-0 bottom-(--tabbar) z-40 flex animate-in flex-col bg-surface pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] duration-200 transition-none fade-in motion-reduce:animate-none',
        'md:top-auto md:right-auto md:bottom-[calc(20px+env(safe-area-inset-bottom))] md:max-h-[min(100dvh-84px,max(74dvh,28rem),56rem)] md:w-[min(752px,calc(100vw-264px))] md:origin-bottom md:overflow-hidden md:rounded-2xl md:border md:border-line-strong md:p-0 md:shadow-[0_20px_60px_-8px_var(--color-shade),0_10px_56px_-14px_color-mix(in_oklab,var(--color-accent)_50%,transparent)] md:zoom-in-95 md:slide-in-from-bottom-4', CENTER)}
      onKeyDown={e => {
        // 只处理面板自己里面的 Esc：菜单、对话框是挂在别处的，它们自己关
        if (e.key === 'Escape' && asideRef.current?.contains(e.target as Node)) { e.stopPropagation(); onClose() }
      }}>
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-surface-3 pr-2 pl-4 md:h-[52px]">
        <Sparkles className="mr-1 size-4 shrink-0 text-accent-fg" aria-hidden />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex h-8 min-w-0 items-center gap-1 rounded-lg px-2 text-[13px] font-medium hover:bg-surface-2" aria-label={t('切换会话，当前：{title}', { title })}>
              <span className="truncate">{title}</span><ChevronDown className="size-3.5 shrink-0 text-fg-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            {sessions.length === 0 && <div className="px-2.5 py-2 text-xs text-fg-3">{t('还没有会话')}</div>}
            <div className="max-h-72 overflow-y-auto">
              {sessions.map(s => (
                <DropdownMenuItem key={s.id} onSelect={() => select(s.id)}>
                  <span className="grid size-4 shrink-0 place-items-center">{s.id === activeId && <Check className="size-3.5" />}</span>
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  <span className="shrink-0 text-[11px] text-fg-3">{relativeTime(s.updated_at)}</span>
                </DropdownMenuItem>
              ))}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => select(null)}><Plus />{t('新会话')}</DropdownMenuItem>
            <DropdownMenuItem danger disabled={!activeId} onSelect={() => setConfirmDelete(true)}><Trash2 />{t('删除当前会话')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex-1" />
        <Button variant="ghost" size="icon-sm" onClick={() => select(null)} disabled={!activeId} aria-label={t('新会话')} title={t('新会话')}><Plus /></Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t('收起 AI 助手')} title={t('收起（Esc）')}><ChevronDown /></Button>
      </div>

      <EngineWarning />

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:flex-auto md:px-5"
        onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {shown.length === 0 ? (
          <div className="flex flex-col gap-4 pt-6 md:pt-1">
            <span className="grid size-10 place-items-center rounded-xl border border-line bg-surface-2"><Sparkles className="size-5 text-accent-fg" /></span>
            <div>
              <h2 className="m-0 text-[15px] font-semibold">{t('问 AI，或让它替你操作')}</h2>
              <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-fg-2">
                {t('AI 能查看事件、仓库、日志源和设置，也能替你修复事件、改配置、写技能。会改动东西的操作，默认先给你一张确认卡片，你点了才执行。')}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {suggestions(ctx, firstRepo).map(s => (
                <button key={s} type="button" onClick={() => { setInput(s); inputRef.current?.focus() }}
                  className="rounded-lg border border-line bg-bg/50 px-3 py-2 text-left text-[13px] text-fg-2 transition-colors hover:border-line-strong hover:text-fg">
                  {s}
                </button>
              ))}
            </div>
            <p className="m-0 text-xs text-fg-3">{t('收起面板、刷新页面都不会打断回复。')}</p>
          </div>
        ) : <MessageList messages={shown} control={{ enabled: !busy, busy: deciding, decide: (id, approve) => void decide(id, approve) }} />}
      </div>

      <div className="shrink-0 border-t border-surface-3 p-3">
        {err && <div role="alert" className="mb-2 text-xs text-bad">{err}</div>}
        <div className="rounded-xl border border-line-strong bg-bg focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/25">
          {ctx && !sentBefore && (
            <div className="px-2.5 pt-2.5">
              {attach ? (
                <span className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-md bg-surface-2 pr-1 pl-2 text-xs text-fg-2">
                  <Link2 className="size-3 shrink-0" /><span className="truncate">{t('附带{label}', { label: ctx.label })}</span>
                  <button type="button" onClick={() => setDetached(d => [...d, ctx.key])} aria-label={t('不附带{label}', { label: ctx.label })}
                    className="relative grid size-4 shrink-0 place-items-center rounded text-fg-3 after:absolute after:-inset-2.5 hover:bg-surface-3 hover:text-fg"><X className="size-3" /></button>
                </span>
              ) : (
                <button type="button" onClick={() => setDetached(d => d.filter(k => k !== ctx.key))}
                  className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-dashed border-line-strong px-2 text-xs text-fg-3 hover:text-fg">
                  <Plus className="size-3 shrink-0" /><span className="truncate">{t('附带{label}@@add', { label: ctx.label })}</span>
                </button>
              )}
            </div>
          )}
          <textarea ref={inputRef} rows={1} value={input} aria-label={t('消息')} enterKeyHint="send"
            placeholder={busy ? t('等这条回复完再发…') : t('问点什么，或让 AI 帮你做')}
            onChange={e => setInput(e.target.value)} onKeyDown={onKeyDown}
            className="block max-h-[200px] w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[13px] leading-relaxed text-fg outline-none placeholder:text-fg-3" />
          <div className="flex items-center gap-2 px-2 pb-2">
            <span className="flex-1 pl-1 text-[11px] text-fg-3"><span className="max-md:hidden">{t('Enter 发送 · Shift+Enter 换行')}</span></span>
            {running ? (
              <Button size="sm" onClick={() => void stop()} aria-label={t('停止回复')}><Square className="size-3 fill-current" />{t('停止')}</Button>
            ) : (
              <Button size="icon-sm" variant="primary" onClick={submit} disabled={!input.trim() || busy} aria-label={t('发送')}>
                <ArrowUp />
              </Button>
            )}
          </div>
        </div>
      </div>
      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} danger title={t('删除这个会话？')}
        description={t('「{title}」的对话记录会被删掉，AI 已经做过的改动不受影响。', { title })} confirmText={t('删除')} onConfirm={() => void remove()} />
    </aside>
  )
}
