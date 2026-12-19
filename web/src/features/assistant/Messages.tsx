import { useEffect, useState } from 'react'
import { ArrowUpRight, Ban, Check, ChevronRight, CircleDot, Clock, CornerDownRight, Link2, Loader2, X } from 'lucide-react'
import type { ActionPart, ActionStatus, ChatMessage, ChatPart } from '@/api'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Markdown } from '@/components/Markdown'
import { t, tr, tServer } from '@/i18n'
import type { Tone } from '@/lib/status'
import { cn } from '@/lib/utils'

// 工具名换成人话：MCP 工具名会带服务前缀（mcp__healloop-author__register_skill、healloop-author_register_skill）
const TOOL_LABEL: Record<string, string> = {
  list_repos: t('查看仓库'), get_env_keys: t('查看环境变量'), set_env: t('设置环境变量'), register_skill: t('注册技能'), test_skill: t('试跑技能'),
  get_overview: t('查看总览'), list_incidents: t('查看事件'), get_incident: t('查看事件详情'), get_postmortem: t('生成复盘'), get_repo: t('查看仓库详情'),
  list_sources: t('查看日志源'), get_source: t('查看日志源详情'), get_settings: t('查看设置'), get_selftest: t('查看自检结果'),
  create_task: t('请求提需求'), fix_incident: t('请求修复事件'), repush_incident: t('请求重新推送'), skip_incident: t('请求跳过事件'), resolve_incident: t('请求关闭事件'), delete_incident: t('请求删除事件'), answer_question: t('请求回答提问'),
  create_repo: t('请求新建仓库'), update_repo: t('请求修改仓库'), delete_repo: t('请求删除仓库'), reset_repo_cooldown: t('请求结束冷却'),
  add_rule: t('请求添加规范'), update_rule: t('请求修改规范'), delete_rule: t('请求删除规范'),
  create_source: t('请求新建日志源'), update_source: t('请求修改日志源'), rotate_source_token: t('请求更换接入地址'), delete_source: t('请求删除日志源'),
  update_settings: t('请求修改设置'), run_selftest: t('请求运行自检'), test_notify: t('请求发测试通知'),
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

// 助手请求的改动：等你确认时给出按钮，处理后显示结果
const ACTION_STATE: Record<ActionStatus, { label: string; tone: Tone }> = {
  pending: { label: t('等你确认'), tone: 'warn' },
  running: { label: t('执行中'), tone: 'accent' },
  done: { label: t('已执行'), tone: 'ok' },
  failed: { label: t('执行失败'), tone: 'bad' },
  rejected: { label: t('没有执行'), tone: 'muted' },
  expired: { label: t('已作废'), tone: 'muted' }
}

function ActionIcon({ status }: { status: ActionStatus }) {
  if (status === 'pending') return <CircleDot className="text-warn" />
  if (status === 'running') return <Loader2 className="animate-spin text-accent-fg" />
  if (status === 'done') return <Check className="text-ok" strokeWidth={3} />
  if (status === 'failed') return <X className="text-bad" strokeWidth={3} />
  if (status === 'rejected') return <Ban className="text-fg-3" />
  return <Clock className="text-fg-3" />
}

export interface ActionControl {
  // 回复还在生成时不能处理
  enabled: boolean
  busy: string | null
  decide: (id: string, approve: boolean) => void
}

function ActionCard({ p, control }: { p: ActionPart; control?: ActionControl }) {
  const state = ACTION_STATE[p.status] ?? ACTION_STATE.expired
  const pending = p.status === 'pending'
  const busy = control?.busy === p.id
  return (
    <div className={cn('rounded-lg border bg-bg/60 text-xs', pending && p.danger ? 'border-bad/40' : pending ? 'border-warn/40' : 'border-line')}
      role="group" aria-label={p.title}>
      <div className="flex items-start gap-2 px-3 pt-2.5">
        <span className="mt-0.5 grid size-4 shrink-0 place-items-center [&_svg]:size-3.5"><ActionIcon status={p.status} /></span>
        <span className="min-w-0 flex-1 text-[13px] leading-snug font-medium text-fg [overflow-wrap:anywhere]">{p.title}</span>
        <Chip tone={state.tone}>{state.label}</Chip>
      </div>
      {!!p.details?.length && (
        <ul className="m-0 mt-1.5 flex list-none flex-col gap-0.5 py-0 pr-3 pl-9 font-mono text-[11px] leading-relaxed text-fg-2">
          {p.details.map((d, i) => <li key={i} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{d}</li>)}
        </ul>
      )}
      {p.result && !pending && (
        <div className={cn('mt-1.5 pr-3 pl-9 leading-relaxed [overflow-wrap:anywhere]', p.status === 'failed' ? 'text-bad' : 'text-fg-3')}>{tServer(p.result)}</div>
      )}
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2.5 pb-2.5 pl-9">
        {pending && control && (
          <>
            <Button size="sm" variant={p.danger ? 'danger' : 'primary'} disabled={!control.enabled || !!control.busy}
              title={control.enabled ? undefined : t('等这条回复结束再处理')} onClick={() => control.decide(p.id, true)}>
              {busy ? <Loader2 className="animate-spin" /> : <Check />}{t('确认执行')}
            </Button>
            <Button size="sm" variant="ghost" disabled={!control.enabled || !!control.busy} onClick={() => control.decide(p.id, false)}>{t('不执行')}</Button>
          </>
        )}
        {p.link && (
          <a href={`#${p.link}`} className="ml-auto inline-flex items-center gap-0.5 text-fg-3 no-underline hover:text-fg">
            {t('打开@@action')}<ArrowUpRight className="size-3.5" />
          </a>
        )}
      </div>
    </div>
  )
}

// 把改动结果交回给 AI 的那条消息：不是用户打的字，显示成一行，点开看原文
function ActionResult({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="w-full">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="flex items-center gap-1.5 text-[11px] text-fg-3 hover:text-fg">
        <CornerDownRight className="size-3.5" />{t('已把改动结果交给 AI')}
        <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <pre className="m-0 mt-1.5 max-h-60 overflow-auto rounded-lg border border-line bg-bg/60 px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-fg-2 [overflow-wrap:anywhere]">{text}</pre>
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

function Reply({ m, control }: { m: ChatMessage; control?: ActionControl }) {
  return (
    <div className="flex flex-col gap-2">
      {m.parts
        ? m.parts.map(p => p.type === 'text'
          ? <Markdown key={p.id} className="gap-2 text-[13px] leading-relaxed" text={p.text} />
          : p.type === 'action' ? <ActionCard key={p.id} p={p} control={control} />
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

export function MessageList({ messages, control }: { messages: ChatMessage[]; control?: ActionControl }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-5 p-0">
      {messages.map((m, i) => (
        <li key={i} className={cn('flex min-w-0 flex-col', m.role === 'user' && m.kind !== 'action_result' && 'items-end')}>
          {m.kind === 'action_result' ? <ActionResult text={m.text ?? ''} /> : m.role === 'user' ? (
            <>
              <div className="max-w-[88%] rounded-2xl rounded-br-md border border-accent/30 bg-accent/10 px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</div>
              {m.context && <div className="mt-1 flex max-w-[88%] items-center gap-1 text-[11px] text-fg-3"><Link2 className="size-3 shrink-0" /><span className="truncate">{t('附带了{context}', { context: m.context })}</span></div>}
            </>
          ) : <div className="w-full min-w-0"><Reply m={m} control={control} /></div>}
        </li>
      ))}
    </ol>
  )
}
