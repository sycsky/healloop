import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Copy, Download, FileCode2, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { get, type EventRow, type Run } from '@/api'
import { useLiveLines } from '@/lib/live'
import { dateTime, relativeTime } from '@/lib/time'
import { cn, copyText, errorText, money, parseJson, shortId } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { Markdown } from '@/components/Markdown'
import { DiffViewer, useDiffFiles } from './DiffViewer'
import { LogViewer } from './LogViewer'
import { t, tr } from '@/i18n'

const RUN_STATUS: Record<string, string> = {
  running: t('运行中'), waiting: t('等你选择'), success: t('成功'), failed: t('失败'), no_change: t('无需改动')
}

// 有多次运行时切换看哪一次；runs 按开始时间倒序
export function RunPicker({ runs, value, onChange, extra }: {
  runs: Run[]; value: string; onChange: (id: string) => void; extra?: { value: string; label: string }[]
}) {
  const options = [
    ...runs.map((r, i) => ({ value: r.id, label: t('第 {n} 次 · {status} · {time}', { n: runs.length - i, status: RUN_STATUS[r.status] ?? r.status, time: dateTime(r.started_at) }) })),
    ...(extra ?? [])
  ]
  if (options.length < 2) return null
  return (
    <label className="flex items-center gap-2 text-[13px] text-fg-2">
      {t('查看')}
      <select value={value} onChange={e => onChange(e.target.value)}
        className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-fg outline-none hover:border-line-strong focus:border-accent">
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-[13px] text-fg-3">{children}</div>
)

export function ChangesTab({ run }: { run: Run | undefined }) {
  const files = useDiffFiles(run?.diff ?? '')
  if (!run) return <Empty>{t('还没有修复运行，没有代码改动。')}</Empty>
  if (!files.length) return <Empty>{run.status === 'running' ? t('修复还在进行，改动会在验证前出现。') : t('这次运行没有代码改动。')}</Empty>
  const added = files.reduce((n, f) => n + f.added, 0)
  const removed = files.reduce((n, f) => n + f.removed, 0)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-[13px] text-fg-2">
        <FileCode2 className="size-4 text-fg-3" aria-hidden />
        {t('{n} 个文件', { n: files.length })}
        <span className="font-mono text-xs"><span className="text-ok">+{added}</span> <span className="text-bad">−{removed}</span></span>
      </div>
      <DiffViewer files={files} />
    </div>
  )
}

// 运行日志：结束的运行看落库的日志；进行中的运行 = 落库部分（接着上次跑的）+ 接口快照 + 之后推送来的行
export function runLines(run: Run, snapshot: Record<string, string[]>, fresh: Record<string, string[]>): string[] {
  return [
    ...(run.log ? run.log.split('\n') : []),
    ...(run.finished_at ? [] : [...(snapshot[run.id] ?? []), ...(fresh[run.id] ?? [])])
  ]
}

export function LogsTab({ incidentId, run, snapshot, since, triage }: {
  incidentId: string
  run: Run | undefined
  snapshot: Record<string, string[]>
  since: number
  triage: { lines: string[]; live: boolean } | null
}) {
  const fresh = useLiveLines(incidentId, since)
  if (!run && !triage) return <Empty>{t('还没有运行日志。')}</Empty>
  if (!run) return <LogViewer lines={triage!.lines} live={triage!.live} empty={t('（分诊没有留下日志）')} />
  const lines = runLines(run, snapshot, fresh)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-3">
        <span>{tr('运行 {id}', { id: <span className="font-mono text-fg-2">{shortId(run.id)}</span> })}</span>
        <span>{t('开始于 {time}', { time: dateTime(run.started_at) })}</span>
        {run.tokens > 0 && <span className="font-mono">{run.tokens.toLocaleString()} tokens</span>}
        {run.cost > 0 && <span className="font-mono">{money(run.cost)}</span>}
      </div>
      <LogViewer lines={lines} live={!run.finished_at && run.status === 'running'} />
    </div>
  )
}

function pretty(payload: string): string {
  const v = parseJson<unknown>(payload)
  return v == null ? payload : JSON.stringify(v, null, 2)
}

function EventItem({ e, defaultOpen, ticket }: { e: EventRow; defaultOpen: boolean; ticket?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const tone = /fatal|crit|error|err/i.test(e.level) ? 'bad' : /warn/i.test(e.level) ? 'warn' : 'muted'
  return (
    <li className="border-b border-surface-3 last:border-b-0">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60">
        {open ? <ChevronDown className="size-4 shrink-0 text-fg-3" aria-hidden /> : <ChevronRight className="size-4 shrink-0 text-fg-3" aria-hidden />}
        {!ticket && <Chip tone={tone} className="h-5 uppercase">{e.level || 'log'}</Chip>}
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{e.message}</span>
        <time dateTime={e.received_at} title={dateTime(e.received_at)} className="shrink-0 text-xs text-fg-3">{relativeTime(e.received_at)}</time>
      </button>
      {open && (
        <div className="px-4 pb-4">
          <LogViewer lines={pretty(e.payload).split('\n')} />
        </div>
      )}
    </li>
  )
}

export function EventsTab({ events, total, ticket }: { events: EventRow[]; total: number; ticket?: boolean }) {
  if (!events.length) return <Empty>{ticket ? t('没有保存收到的数据。') : t('没有保存原始报错。')}</Empty>
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] text-fg-2">
        {ticket ? t('这张工单共收到 {total} 次，最新的在最上面。处理时用最新一次的内容。', { total })
          : <>{total > events.length ? t('共出现 {total} 次，这里保留最近 {n} 条。', { total, n: events.length }) : t('共 {n} 条。', { n: events.length })}{t('原始数据只保留排查需要的字段。')}</>}
      </p>
      <Card className="overflow-hidden">
        <ul className="m-0 list-none p-0">
          {events.map((e, i) => <EventItem key={e.id} e={e} defaultOpen={i === 0} ticket={ticket} />)}
        </ul>
      </Card>
    </div>
  )
}

// 复盘报告：后端根据处理记录拼出来，不调用 AI；事件有变化时重新生成
export function PostmortemTab({ incidentId, version }: { incidentId: string; version: string }) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const q = useQuery({
    queryKey: ['postmortem', incidentId, version],
    queryFn: () => get<{ markdown: string }>(`/api/incidents/${incidentId}/postmortem?tz=${encodeURIComponent(tz)}`)
  })
  const md = q.data?.markdown ?? ''
  const copy = async () => {
    if (await copyText(md)) toast.success(t('已复制 Markdown'))
    else toast.error(t('复制失败，请手动选择文本复制'))
  }
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }))
    a.download = `postmortem-${incidentId}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="m-0 min-w-0 flex-1 text-[13px] text-fg-2">{t('根据处理记录生成：影响、根因、处理过程、修复、验证、预防措施和待跟进事项。不调用 AI。')}</p>
        <Button size="sm" onClick={copy} disabled={!md}><Copy />{t('复制 Markdown')}</Button>
        <Button size="sm" onClick={download} disabled={!md}><Download />{t('下载 .md')}</Button>
      </div>
      <Card className={cn('p-6', q.isFetching && md && 'opacity-70')}>
        {q.isPending && <div className="flex flex-col gap-3"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-2/3" /></div>}
        {q.isError && (
          <div className="flex items-center gap-3 text-[13px] text-bad">
            {t('生成失败：{error}', { error: errorText(q.error) })}
            <Button size="sm" onClick={() => void q.refetch()}><RotateCw />{t('重试')}</Button>
          </div>
        )}
        {md && <Markdown text={md} />}
      </Card>
    </div>
  )
}
