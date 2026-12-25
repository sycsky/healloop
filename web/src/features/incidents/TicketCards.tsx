import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Check, ExternalLink, LoaderCircle, Reply, RotateCw, Send, TriangleAlert } from 'lucide-react'
import type { Incident, TicketClick, TicketView } from '@/api'
import { useNow } from '@/lib/hooks'
import { BUSY, type Tone } from '@/lib/status'
import { dateTime, relativeTime } from '@/lib/time'
import { cn, parseJson } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { Field, RadioCards, Textarea } from '@/components/ui/form'
import { t, tr, tServer } from '@/i18n'

const TEXT_MAX = 2000

// 工单原文（最近一次发来的）：分诊和修复都照它来，审批前要先读
export function TicketCard({ ticket }: { ticket: TicketView }) {
  const fields = parseJson<Record<string, unknown>>(ticket.extra)
  const extra = Object.entries(fields ?? {}).filter(([, v]) => v !== null && v !== '')
  return (
    <Card className="p-4">
      <CardHeader title={t('工单内容')} extra={
        ticket.url && <a href={ticket.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-accent-fg">{t('打开工单')}<ExternalLink className="size-3.5" /></a>
      } />
      {ticket.content
        ? <p className="mt-3 mb-0 max-h-96 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-fg-soft [overflow-wrap:anywhere]">{ticket.content}</p>
        : <p className="mt-3 mb-0 text-[13px] text-fg-3">{t('工单只有标题，没有内容。')}</p>}
      {(extra.length > 0 || (ticket.extra && !fields)) && (
        <dl className="mt-3 mb-0 grid max-h-48 grid-cols-[minmax(40px,max-content)_1fr] gap-x-3 gap-y-1.5 overflow-y-auto border-t border-line pt-3 text-xs">
          {/* 太长被截断的不是合法 JSON，原样显示 */}
          {extra.length ? extra.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-fg-3">{k}</dt>
              <dd className="m-0 min-w-0 text-fg-2 [overflow-wrap:anywhere]">{typeof v === 'string' ? v : JSON.stringify(v)}</dd>
            </div>
          )) : <dd className="col-span-2 m-0 font-mono text-fg-2 [overflow-wrap:anywhere]">{ticket.extra}</dd>}
        </dl>
      )}
    </Card>
  )
}

const TONE: Record<Tone, { box: string; icon: string }> = {
  warn: { box: 'border-warn/40 bg-warn/[0.06]', icon: 'bg-warn/15 text-warn' },
  bad: { box: 'border-bad/35 bg-bad/[0.06]', icon: 'bg-bad/12 text-bad' },
  ok: { box: 'border-line bg-surface', icon: 'bg-ok/12 text-ok' },
  accent: { box: 'border-line bg-surface', icon: 'bg-accent/15 text-accent-fg' },
  muted: { box: 'border-line bg-surface', icon: 'bg-fg-2/12 text-fg-2' }
}

const who = (c: TicketClick) => c.actor === 'ai' ? t('AI 点的') : t('人工点的')

function ClickStatus({ click }: { click: TicketClick }) {
  const waiting = click.status === 'sending' && click.attempts > 0
  const now = useNow(waiting ? 1000 : null)
  if (click.status === 'delivered') {
    return <span title={dateTime(click.delivered_at ?? click.created_at)}>{t('{who}，{time}送达', { who: who(click), time: relativeTime(click.delivered_at ?? click.created_at) })}</span>
  }
  if (!waiting) return <span>{t('{who}，正在回调业务系统…', { who: who(click) })}</span>
  const sec = Math.max(0, Math.round((Date.parse(click.next_at) - now) / 1000))
  return <span>{sec > 0
    ? t('{who}，发了 {n} 次没成功，{time}后再试', { who: who(click), n: click.attempts, time: sec < 60 ? t('{n} 秒', { n: sec }) : t('{n} 分钟', { n: Math.round(sec / 60) }) })
    : t('{who}，正在重新发送…', { who: who(click) })}</span>
}

function ReplyForm({ ticket, busy, prefill, onPress, onCancel }: {
  ticket: TicketView; busy: boolean; prefill: { button: string; text: string } | null
  onPress: (button: string, text: string) => void; onCancel?: () => void
}) {
  const [button, setButton] = useState(prefill?.button ?? '')
  const [text, setText] = useState(prefill?.text ?? '')
  // 停在这一页时 AI 刚选好，或者工单又来了新的一轮：换成新的内容
  useEffect(() => { setButton(prefill?.button ?? ''); setText(prefill?.text ?? '') }, [prefill?.button, prefill?.text, ticket.round])
  const picked = ticket.buttons.find(b => b.id === button)
  return (
    <form className="mt-4 flex flex-col gap-4" onSubmit={e => { e.preventDefault(); if (picked && !busy) onPress(picked.id, text) }}>
      <RadioCards label={t('选一个按钮')} value={button} onChange={setButton} className="@2xl:grid-cols-2"
        options={ticket.buttons.map(b => ({
          value: b.id,
          title: <>{b.name}<span className="ml-2 font-mono text-xs font-normal text-fg-3">{b.id}</span></>,
          description: b.hint ? <span className="line-clamp-2">{b.hint}</span> : undefined
        }))} />
      <Field label={t('说明')} hint={t('会随按钮发给业务系统，提单的人可能看得到，别写内部信息。')}>
        {id => <Textarea id={id} rows={4} maxLength={TEXT_MAX} value={text} onChange={e => setText(e.target.value)} placeholder={t('可以不填')} />}
      </Field>
      {picked?.merged && !ticket.merged && (
        <p className="m-0 text-xs leading-relaxed text-warn" role="alert">{t('healloop 这边还没有合并的改动。你确认已经在别处修好了，再点它。')}</p>
      )}
      {!ticket.source?.callback && (
        <p className="m-0 text-xs leading-relaxed text-warn" role="alert">
          {tr('日志源还没填回调地址，点了也发不出去。先到「{link}」填好。', { link: <Link to="/sources/$id" params={{ id: ticket.source!.id }} search={{ setup: false, tab: 'settings' }} className="text-warn underline underline-offset-2">{ticket.source!.name}</Link> })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={!picked || busy}><Send />{picked ? t('回复「{name}」', { name: picked.name }) : t('先选一个按钮')}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>{t('取消')}</Button>}
        <span className="text-xs text-fg-3">{t('点了会立刻回调业务系统')}</span>
      </div>
    </form>
  )
}

// 怎么回复工单：等人确认或选择、正在回调、没送达、已经回复。跑着的时候不能点，只说明接下来会怎样
export function ReplyCard({ inc, ticket, busy, onPress, onResend }: {
  inc: Incident; ticket: TicketView; busy: boolean
  onPress: (button: string, text: string) => void; onResend: () => void
}) {
  const [open, setOpen] = useState(false)
  const click = ticket.clicks.find(c => c.current && c.status !== 'canceled')
  // 换了状态、点过之后收起来
  useEffect(() => { setOpen(false) }, [ticket.state, ticket.round, click?.id])
  const { state } = ticket
  const running = BUSY.includes(inc.status)
  const canPress = !running && !!ticket.source && ticket.buttons.length > 0
  const wantsHuman = state === 'confirm' || state === 'choose' || (!click && (inc.status === 'escalated' || inc.status === 'failed'))
  const show = canPress && (wantsHuman || open)
  const pickName = ticket.buttons.find(b => b.id === ticket.pick?.button)?.name

  const head = ((): { tone: Tone; icon: ReactNode; title: string; sub?: ReactNode; body?: ReactNode } => {
    if (state === 'picking') return { tone: 'accent', icon: <LoaderCircle className="motion-safe:animate-spin" />, title: t('改动已合并，AI 正在选按钮'), sub: t('选好后自动回调，你也可以自己点') }
    if (state === 'linked') return { tone: 'accent', icon: <Reply />, title: t('和之前的事件重复，等那边有结果'), sub: t('有结果后 AI 会再核对一遍，然后选按钮回复，你也可以自己点') }
    if (state === 'confirm') return { tone: 'warn', icon: <Reply />, title: t('AI 选了「{name}」，等你确认', { name: pickName ?? ticket.pick?.button ?? '' }), body: ticket.pick?.why }
    if (state === 'choose') return { tone: 'warn', icon: <Reply />, title: t('等你选一个按钮回复工单'), body: ticket.pick?.why }
    if (click?.status === 'failed') {
      return { tone: 'bad', icon: <TriangleAlert />, title: t('「{name}」的回调没有送达', { name: click.name }), sub: who(click), body: <>{click.text}<span className="mt-1.5 block font-mono text-xs text-bad">{tServer(click.error)}</span></> }
    }
    if (click) {
      return {
        tone: click.status === 'delivered' ? 'ok' : 'accent', icon: click.status === 'delivered' ? <Check /> : <Send />,
        title: click.status === 'delivered' ? t('已回复「{name}」', { name: click.name }) : t('正在回复「{name}」', { name: click.name }), sub: <ClickStatus click={click} />,
        body: <>{click.text}{click.status === 'sending' && click.error && <span className="mt-1.5 block font-mono text-xs text-fg-3">{tServer(click.error)}</span>}</>
      }
    }
    if (inc.status === 'pending') return { tone: 'warn', icon: <Reply />, title: t('AI 判断要改代码，等你批准'), sub: t('不打算改就直接点按钮回复') }
    if (inc.status === 'pr_opened' || inc.status === 'pushed') {
      return {
        tone: 'muted', icon: <Reply />, title: t('等改动合并后回复工单'),
        sub: inc.pr_url ? t('PR 合并后 AI 会选按钮、写说明') : t('推到分支的改动 healloop 不知道什么时候合并，合并后要你来点')
      }
    }
    if (inc.status === 'skipped' || inc.status === 'resolved') return { tone: 'muted', icon: <Reply />, title: t('还没有回复工单'), sub: t('业务系统还不知道处理结果') }
    if (inc.status === 'escalated' || inc.status === 'failed') return { tone: 'muted', icon: <Reply />, title: t('回复工单'), sub: t('让 AI 修，或者直接点按钮回复') }
    return { tone: 'muted', icon: <Reply />, title: t('还在处理'), sub: t('处理完 AI 会选按钮、写说明，再回调业务系统') }
  })()

  const tone = TONE[head.tone]
  return (
    <section className={cn('rounded-xl border p-5', tone.box)} aria-labelledby="reply-title">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4', tone.icon)} aria-hidden>{head.icon}</span>
        <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 id="reply-title" className="m-0 text-[15px] font-semibold">{head.title}</h2>
          {head.sub && <span className="text-xs text-fg-3">{head.sub}</span>}
        </div>
        {click?.status === 'failed' && <Button size="sm" variant="primary" disabled={busy} onClick={onResend}><RotateCw />{t('重新发送')}</Button>}
        {canPress && !wantsHuman && !open && (
          <Button size="sm" onClick={() => setOpen(true)}><Reply />{click ? t('改选') : t('点按钮回复')}</Button>
        )}
      </div>
      {head.body && <div className="mt-3 text-[13px] leading-relaxed whitespace-pre-wrap text-fg-2 [overflow-wrap:anywhere]">{typeof head.body === 'string' ? tServer(head.body) : head.body}</div>}
      {show && (
        <ReplyForm ticket={ticket} busy={busy} prefill={ticket.pick ?? (click ? { button: click.button, text: click.text } : null)}
          onPress={onPress} onCancel={wantsHuman ? undefined : () => setOpen(false)} />
      )}
      {!ticket.source && <p className="mt-3 mb-0 text-xs text-fg-3">{t('日志源已经删除，没有按钮可以点了。')}</p>}
    </section>
  )
}
