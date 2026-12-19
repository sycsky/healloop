import { useEffect, useState } from 'react'
import { Check, ChevronRight, Link2, Loader2, X } from 'lucide-react'
import type { ChatMessage, ChatPart } from '@/api'
import { Markdown } from '@/components/Markdown'
import { t, tr, tServer } from '@/i18n'
import { cn } from '@/lib/utils'

// 工具名换成人话：MCP 工具名会带服务前缀（mcp__healloop-author__register_skill、healloop-author_register_skill）
const TOOL_LABEL: Record<string, string> = {
  list_repos: t('查看仓库'), get_env_keys: t('查看环境变量'), set_env: t('设置环境变量'), register_skill: t('注册技能'), test_skill: t('试跑技能'),
  bash: t('运行命令'), read: t('读文件'), write: t('写文件'), edit: t('改文件'), multiedit: t('改文件'), glob: t('找文件'), grep: t('搜索代码'),
  list: t('列目录'), ls: t('列目录'), webfetch: t('读网页'), websearch: t('搜索网页'), todowrite: t('记待办'), todoread: t('看待办'), task: t('派子任务')
}
export function toolLabel(name = ''): string {
  const bare = name.replace(/^mcp__.+?__/, '').replace(/^healloop[-_]author[-_]/, '')
  return TOOL_LABEL[bare.toLowerCase()] ?? (bare || t('工具'))
}

function Tool({ p }: { p: Extract<ChatPart, { type: 'tool' }> }) {
  const [open, setOpen] = useState(false)
  const first = p.detail?.split('\n')[0] ?? ''
  const body = [p.detail, p.output].filter(Boolean).join('\n\n')
  return (
    <div className="rounded-lg border border-line bg-bg/60 text-xs">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left hover:bg-surface-2/60">
        <span className="grid size-4 shrink-0 place-items-center [&_svg]:size-3.5">
          {p.status === 'running' ? <Loader2 className="animate-spin text-accent-fg" /> : p.status === 'done' ? <Check className="text-ok" strokeWidth={3} /> : <X className="text-bad" strokeWidth={3} />}
        </span>
        <span className="shrink-0 font-medium text-fg">{toolLabel(p.name)}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-3">{first}</span>
        <ChevronRight className={cn('size-3.5 shrink-0 text-fg-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <pre className="m-0 max-h-60 overflow-auto border-t border-line px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-fg-2 [overflow-wrap:anywhere]">
          {body || t('（还没有输出）')}
        </pre>
      )}
    </div>
  )
}

// 生成中每秒刷新一次计时
function Elapsed({ since }: { since?: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const s = Math.max(0, Math.round((now - new Date(since ?? now).getTime()) / 1000))
  return <>{s < 60 ? t('{s} 秒', { s }) : t('{m} 分 {s} 秒@@timer', { m: Math.floor(s / 60), s: s % 60 })}</>
}

function Reply({ m }: { m: ChatMessage }) {
  return (
    <div className="flex flex-col gap-2">
      {m.parts
        ? m.parts.map(p => p.type === 'text'
          ? <Markdown key={p.id} className="gap-2 text-[13px] leading-relaxed" text={p.text} />
          : <Tool key={p.id} p={p} />)
        : <Markdown className="gap-2 text-[13px] leading-relaxed" text={m.text ?? ''} />}
      {m.status === 'running' && (
        <div className="flex items-center gap-2 text-xs text-fg-3" role="status">
          <Loader2 className="size-3.5 animate-spin text-accent-fg" />{tr('正在回复 · {elapsed}', { elapsed: <Elapsed since={m.ts} /> })}
        </div>
      )}
      {m.status === 'stopped' && <div className="text-xs text-fg-3">{tServer(m.error) || t('已停止')}</div>}
      {m.status === 'error' && <div className="rounded-lg border border-bad/30 bg-bad/[0.06] px-3 py-2 text-xs text-bad [overflow-wrap:anywhere]">{tServer(m.error) || t('出错了')}</div>}
    </div>
  )
}

export function MessageList({ messages }: { messages: ChatMessage[] }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-5 p-0">
      {messages.map((m, i) => (
        <li key={i} className={cn('flex min-w-0 flex-col', m.role === 'user' && 'items-end')}>
          {m.role === 'user' ? (
            <>
              <div className="max-w-[88%] rounded-2xl rounded-br-md border border-accent/30 bg-accent/10 px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</div>
              {m.context && <div className="mt-1 flex max-w-[88%] items-center gap-1 text-[11px] text-fg-3"><Link2 className="size-3 shrink-0" /><span className="truncate">{t('附带了{context}', { context: m.context })}</span></div>}
            </>
          ) : <div className="w-full min-w-0"><Reply m={m} /></div>}
        </li>
      ))}
    </ol>
  )
}
