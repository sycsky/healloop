import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import { ArrowRight, CircleCheck, CircleDot, Copy, Ellipsis, ExternalLink, FileText, Hand, OctagonX, Play, RotateCw, ShieldCheck, SkipForward, Ticket, Trash2, TriangleAlert, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { SELFTEST_REPO_ID, type AuditRow, type EventRow, type Incident, type IncidentDetail, type Repo, type Run, type TicketView } from '@/api'
import { useIncident, useIncidentAction, useRepos } from '@/lib/queries'
import { useLiveLines } from '@/lib/live'
import { buildPipeline, currentRound, isDirectPush, stageElapsed } from '@/lib/pipeline'
import { BUSY, CAN_FIX, TICKET_TODO, type Tone } from '@/lib/status'
import { dateTime, duration, relativeTime } from '@/lib/time'
import { cn, compactNumber, copyText, errorText, money, parseJson } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, Skeleton } from '@/components/ui/card'
import { Chip, StatusChip } from '@/components/ui/chip'
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DiffViewer, useDiffFiles } from './DiffViewer'
import { buildDelivery } from './delivery'
import { DeliveryCard } from './DeliveryCard'
import { ActivityCard, DetailsCard, SampleCard } from './DetailRail'
import { ChangesTab, EventsTab, LogsTab, PostmortemTab, RunPicker, runLines } from './DetailTabs'
import { LogViewer } from './LogViewer'
import { PipelineCard } from './Pipeline'
import { QuestionCard } from './QuestionCard'
import { AttackCard, ChangeCard, DecisionCard, Disclosure, ReproCard, ReviewCard } from './Results'
import { ReplyCard, TicketCard } from './TicketCards'
import { t, tServer } from '@/i18n'

const TABS = ['overview', 'changes', 'logs', 'events', 'postmortem'] as const
export type DetailTab = typeof TABS[number]
export interface DetailSearch { tab: DetailTab; run: string }
export const DETAIL_DEFAULTS: DetailSearch = { tab: 'overview', run: '' }

export function validateDetailSearch(s: Partial<DetailSearch> & SearchSchemaInput): DetailSearch {
  const tab = String(s.tab ?? '')
  return {
    tab: (TABS as readonly string[]).includes(tab) ? tab as DetailTab : DETAIL_DEFAULTS.tab,
    run: typeof s.run === 'string' ? s.run.slice(0, 64) : DETAIL_DEFAULTS.run
  }
}

const TRIAGE_RUN = 'triage'

// 事件停下来的原因：失败、转人工、跳过、仅通知时，取最近一条对应记录里的说明
function stopReason(inc: Incident, audit: AuditRow[], run: Run | undefined, ticket: TicketView | null): { tone: Tone; title: string; text: string; hint?: string } | null {
  const last = (kinds: string[]) => {
    for (let i = audit.length - 1; i >= 0; i--) {
      if (!kinds.includes(audit[i].kind)) continue
      const d = parseJson<{ note?: string; reason?: string }>(audit[i].detail)
      const text = d?.note || d?.reason
      if (text) return text
    }
    return ''
  }
  const replied = !!ticket?.clicks.some(c => c.current && c.status !== 'canceled')
  switch (inc.status) {
    case 'pending': return ticket ? {
      tone: 'muted', title: t('批准前先看一下'),
      text: t('工单是外部的人写的：先确认是真实的问题、没有让 AI 做别的事，再核对下面分析的根因。')
    } : {
      tone: 'warn', title: t('这个 GitHub Issue 等你审批'),
      text: t('批准后才会分诊和修复。先读一下下面的 Issue 内容：它是外部的人写的，确认是真实的问题、没有让 AI 做别的事。不想处理就跳过，healloop 会在 Issue 下留言说明。')
    }
    case 'failed': return { tone: 'bad', title: inc.kind === 'task' ? t('没有做成') : t('修复失败'), text: tServer(run?.error || last(['status_failed'])) }
    case 'escalated': {
      const text = last(['status_escalated', 'triage_escalated'])
      // 工单在等人点按钮：上面的回复卡已经说了要做什么，理由和分诊结论里的一样就不重复
      return ticket?.state && text === inc.decision?.reason ? null : { tone: 'warn', title: t('需要人工处理'), text: tServer(text) }
    }
    // 工单已经回复过的，看上面的回复卡
    case 'skipped': return replied ? null : { tone: 'muted', title: inc.decision?.duplicate_of ? t('和之前的事件重复，已排除') : ticket ? t('没有改代码') : t('已跳过'), text: tServer(last(['status_skipped', 'triage_skipped'])) }
    case 'notified': return { tone: 'muted', title: t('只发了通知，没有自动修复'), text: tServer(last(['status_notified', 'triage_notified'])) }
    default: return null
  }
}

const BANNER: Record<Tone, string> = {
  bad: 'border-bad/35 bg-bad/[0.06] [&>svg]:text-bad',
  warn: 'border-warn/35 bg-warn/[0.06] [&>svg]:text-warn',
  muted: 'border-line-strong bg-surface [&>svg]:text-fg-2',
  ok: 'border-ok/35 bg-ok/[0.06] [&>svg]:text-ok',
  accent: 'border-accent/35 bg-accent/[0.06] [&>svg]:text-accent-fg'
}

function StopBanner({ reason }: { reason: NonNullable<ReturnType<typeof stopReason>> }) {
  const Icon = reason.tone === 'bad' ? OctagonX : reason.tone === 'warn' ? Hand : TriangleAlert
  return (
    <div role="status" className={cn('flex items-start gap-3 rounded-xl border px-4 py-3.5 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0', BANNER[reason.tone])}>
      <Icon aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{reason.title}</div>
        {reason.text && <p className="mt-1 mb-0 text-[13px] leading-relaxed whitespace-pre-wrap text-fg-2 [overflow-wrap:anywhere]">{reason.text}</p>}
        {reason.hint && <p className="mt-2 mb-0 text-[13px] leading-relaxed font-medium text-fg">{reason.hint}</p>}
      </div>
    </div>
  )
}

function triageLines(d: IncidentDetail, fresh: Record<string, string[]>): { lines: string[]; live: boolean; cost: number | null } {
  const key = `triage_${d.incident.id}`
  const live = d.incident.status === 'triaging'
  const streamed = [...(d.live[key] ?? []), ...(fresh[key] ?? [])]
  const saved = [...d.audit].reverse().find(a => a.kind === 'triage_log')
  const detail = parseJson<{ log?: string; cost?: number }>(saved?.detail)
  if (live || (streamed.length && !detail?.log)) return { lines: streamed, live, cost: null }
  return { lines: detail?.log ? detail.log.split('\n') : [], live: false, cost: typeof detail?.cost === 'number' ? detail.cost : null }
}

function totalCost(d: IncidentDetail): number {
  const triage = d.audit
    .filter(a => a.kind === 'triage_log' || a.kind === 'ticket_ask')
    .reduce((n, a) => n + (parseJson<{ cost?: number }>(a.detail)?.cost ?? 0), 0)
  return d.runs.reduce((n, r) => n + r.cost, 0) + triage
}

function Overview({ d, run, repo, fresh, onTab }: {
  d: IncidentDetail; run: Run | undefined; repo: Repo | undefined; fresh: Record<string, string[]>; onTab: (tab: DetailTab) => void
}) {
  const inc = d.incident
  const files = useDiffFiles(run?.diff ?? '')
  const stopped = stopReason(inc, d.audit, run, d.ticket)
  const reason = stopped && d.repushable
    ? { ...stopped, hint: t('改动已经提交在 healloop 本地，点「重新推送」只重做推送，不用重新修复。') }
    : stopped
  const triage = triageLines(d, fresh)
  const change = [...d.audit].reverse().find(a => a.kind === 'change_summary')
  const changeDetail = parseJson<{ note?: string; commit?: string }>(change?.detail)
  // 推送前变基过的，提交号以最后一次为准
  const rebasedCommit = parseJson<{ commit?: string }>([...d.audit].reverse().find(a => a.kind === 'rebased')?.detail)?.commit
  const running = run?.status === 'running' && !run.finished_at
  // 三张结论卡都空着时没有信息量：修复成功才保留（说明这次没做复现、对抗测试或审查）
  const showResults = !!run && (run.status === 'success' || !!(run.repro || run.attack || run.review))
  // 链路自检修的是演示项目，不用交付
  const delivery = inc.repo_id === SELFTEST_REPO_ID ? null : buildDelivery({ inc, run, audit: d.audit, landing: d.landing, repo, ticket: d.ticket })
  const decision = <DecisionCard decision={inc.decision} triageLog={triage.lines} triageLive={triage.live} triageCost={triage.cost} />

  return (
    <div className="flex flex-col gap-4">
      {reason && <StopBanner reason={reason} />}
      {delivery && <DeliveryCard delivery={delivery} />}
      {d.ticket ? <TicketCard ticket={d.ticket} /> : inc.issue_url ? <IssueCard inc={inc} event={d.events[0]} /> : inc.kind === 'task' && <TaskCard inc={inc} />}
      {!run && inc.kind !== 'task' && decision}
      {run && (
        <>
          {running && (
            <Card className="flex flex-col gap-3 p-4">
              <CardHeader title={t('正在进行')} extra={<Button size="sm" variant="ghost" onClick={() => onTab('logs')}>{t('完整日志')}<ArrowRight /></Button>} />
              <LogViewer lines={runLines(run, d.live, fresh).slice(-14)} live />
            </Card>
          )}

          {showResults && (
            <div className="flex flex-col gap-3">
              {/* 需求没有线上报错可复现 */}
              {inc.kind !== 'task' && <ReproCard run={run} />}
              <AttackCard run={run} />
              <ReviewCard run={run} />
            </div>
          )}

          {changeDetail?.note && <ChangeCard note={changeDetail.note} commit={rebasedCommit ?? changeDetail.commit} />}

          {files.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <h2 className="m-0 flex-1 text-[15px] font-semibold">{t('代码改动')}</h2>
                <Button size="sm" variant="ghost" onClick={() => onTab('changes')}>
                  {files.length > 1 ? t('全部 {n} 个文件', { n: files.length }) : t('展开查看')}<ArrowRight />
                </Button>
              </div>
              <DiffViewer files={files} limitFiles={1} maxLines={40} />
            </div>
          )}

          {run.test_output && (
            <Card className="p-4">
              <Disclosure label={t('验证命令的输出')}>
                <LogViewer lines={run.test_output.split('\n')} />
              </Disclosure>
            </Card>
          )}

          {inc.kind !== 'task' && decision}
        </>
      )}
      {!run && inc.kind === 'task' && !reason && (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-[13px] text-fg-3">
          {inc.status === 'queued' ? t('需求已提交，排队等 AI 开始。') : t('还没有运行记录。')}
        </div>
      )}
      {!run && inc.kind !== 'task' && !inc.decision && !triage.lines.length && !reason && (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-[13px] text-fg-3">
          {inc.status === 'received' ? d.ticket ? t('工单已收到，等待分诊。') : t('报错已收到，等待分诊。') : inc.status === 'triaging' ? t('正在分诊…') : t('还没有分诊和修复记录。')}
        </div>
      )}
    </div>
  )
}

// GitHub Issue 原文（最近一次触发时的快照）：分诊和修复都照它来，审批前要先读
function IssueCard({ inc, event }: { inc: Incident; event: EventRow | undefined }) {
  const issue = parseJson<{ title?: string; body?: string; labels?: string[]; author?: string; type?: string }>(event?.payload)
  const typeLabel: Record<string, string> = { bug: t('缺陷'), feature: t('功能需求'), other: t('其他') }
  return (
    <Card className="p-4">
      <CardHeader title={t('GitHub Issue')} extra={
        <a href={inc.issue_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-accent-fg">{t('在 GitHub 打开')}<ExternalLink className="size-3.5" /></a>
      } />
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-fg-3">
        {issue?.author && <span>{t('提出人 {name}', { name: issue.author })}</span>}
        {issue?.type && <Chip tone="accent">{typeLabel[issue.type] ?? issue.type}</Chip>}
        {(issue?.labels ?? []).map(l => <Chip key={l}>{l}</Chip>)}
      </div>
      {issue?.body
        ? <p className="mt-3 mb-0 max-h-96 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-fg-soft [overflow-wrap:anywhere]">{issue.body}</p>
        : <p className="mt-3 mb-0 text-[13px] text-fg-3">{t('Issue 没有写正文。')}</p>}
    </Card>
  )
}

// 需求原文：AI 照着它写代码，审查和对抗测试也拿它对照
function TaskCard({ inc }: { inc: Incident }) {
  return (
    <Card className="p-4">
      <CardHeader title={t('需求描述')} />
      {inc.description
        ? <p className="mt-3 mb-0 max-h-96 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-fg-soft [overflow-wrap:anywhere]">{inc.description}</p>
        : <p className="mt-3 mb-0 text-[13px] text-fg-3">{t('没有写描述，AI 只按标题去做。')}</p>}
    </Card>
  )
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy>
      <div className="flex flex-col gap-3"><Skeleton className="h-5 w-40" /><Skeleton className="h-7 w-2/3" /><Skeleton className="h-4 w-80" /></div>
      <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-4"><Skeleton className="h-28 rounded-xl" /><Skeleton className="h-10 w-96" /><Skeleton className="h-64 rounded-xl" /></div>
        <div className="flex flex-col gap-4"><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-48 rounded-xl" /></div>
      </div>
    </div>
  )
}

export function DetailPage() {
  const { id } = useParams({ from: '/incidents/$id' })
  const search = useSearch({ from: '/incidents/$id' })
  const navigate = useNavigate({ from: '/incidents/$id' })
  const q = useIncident(id)
  const { data: repos } = useRepos()
  const act = useIncidentAction(id)
  const fresh = useLiveLines(id, q.dataUpdatedAt)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmRefix, setConfirmRefix] = useState(false)

  const d = q.data
  const pipeline = useMemo(() => d && buildPipeline(d.incident, d.audit, d.runs), [d])

  if (q.isPending) return <DetailSkeleton />
  if (q.isError || !d || !pipeline) {
    const missing = /not found/i.test(errorText(q.error, ''))
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <div className="text-base font-medium">{missing ? t('找不到这个事件') : t('加载失败')}</div>
        <p className="m-0 text-[13px] text-fg-2">{missing ? t('它可能已经被删除了。') : errorText(q.error)}</p>
        <div className="flex gap-2">
          {!missing && <Button onClick={() => void q.refetch()}><RotateCw />{t('重试')}</Button>}
          <Button asChild variant={missing ? 'primary' : 'secondary'}><Link to="/incidents">{t('回到事件列表')}</Link></Button>
        </div>
      </div>
    )
  }

  const inc = d.incident
  const repo = repos?.find(r => r.id === inc.repo_id)
  const selftest = inc.repo_id === SELFTEST_REPO_ID
  const busy = BUSY.includes(inc.status)
  const canFix = CAN_FIX.includes(inc.status)
  const canClose = !busy && inc.status !== 'resolved'
  const canSkip = canClose && inc.status !== 'skipped'
  const severity = inc.decision?.severity || inc.severity
  const pickedRun = d.runs.find(r => r.id === search.run)
  const run = pickedRun ?? d.runs[0]
  // 工单重新发来之后，概览只看这一轮；之前的运行在代码改动和运行日志里还能选到
  const current = { ...d, ...currentRound(d.audit, d.runs) }
  const latestRun = current.runs[0]
  const ticket = d.ticket
  const files = (run?.diff.match(/^diff --git /gm) ?? []).length
  const triage = triageLines(current, fresh)
  const task = inc.kind === 'task'
  const pending = inc.status === 'pending'
  // 需求没有原始报错和复盘，地址里带着这两个标签页时回到概览
  const tab = task && (search.tab === 'events' || search.tab === 'postmortem') ? 'overview' : search.tab

  const setTab = (tab: DetailTab) => navigate({ to: '.', search: s => ({ ...s, tab }), replace: true })
  const setRun = (runId: string) => navigate({ to: '.', search: s => ({ ...s, run: runId }), replace: true })
  const fix = () => act.mutate({ action: 'fix', done: task ? t('已重新排队') : t('已开始修复') })
  const repush = () => act.mutate({ action: 'repush', done: t('开始重新推送') })
  const approve = () => act.mutate({ action: 'approve', done: ticket ? t('已批准，开始修复') : t('已批准，开始分诊') })
  const cost = totalCost(d)
  const tokens = d.runs.reduce((n, r) => n + r.tokens, 0)
  const summary = (now: number) => [
    t('用时 {time}', { time: duration(pipeline.stages.reduce((n, s) => n + stageElapsed(s, now), 0)) }),
    cost > 0 ? money(cost) : '',
    tokens > 0 ? `${compactNumber(tokens)} tokens` : ''
  ].filter(Boolean).join(' · ')

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-[480px] flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={inc.status} direct={isDirectPush(d.audit)} />
            {severity && <Chip tone={severity === 'P0' ? 'bad' : severity === 'P1' ? 'warn' : 'muted'}>{severity}</Chip>}
            {selftest && <Chip>{t('链路自检')}</Chip>}
            {task && <Chip tone="accent">{t('需求')}</Chip>}
            {inc.issue_url && <Chip><CircleDot className="size-3" aria-hidden />GitHub Issue</Chip>}
            {ticket && <Chip><Ticket className="size-3" aria-hidden />{t('工单 {id}', { id: ticket.external_id })}</Chip>}
            {ticket && ticket.round > 1 && <Chip>{t('第 {n} 轮', { n: ticket.round })}</Chip>}
            {ticket && TICKET_TODO[ticket.state] && <Chip tone={TICKET_TODO[ticket.state]!.tone} dot>{TICKET_TODO[ticket.state]!.label}</Chip>}
          </div>
          <h1 className="m-0 font-mono text-xl leading-snug font-semibold tracking-tight [overflow-wrap:anywhere]">{inc.title}</h1>
          <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-fg-2">
            <span>{inc.service}</span>
            {repo && <><span className="text-fg-3">·</span><span>{repo.name}</span></>}
            {!task && !inc.issue_url && !ticket && <>
              <span className="text-fg-3">·</span>
              <span>{t('出现 {n} 次', { n: compactNumber(inc.event_count), count: inc.event_count })}</span>
            </>}
            <span className="text-fg-3">·</span>
            <span title={dateTime(inc.created_at)}>{task ? t('提交于 {time}', { time: relativeTime(inc.created_at) }) : ticket ? t('收到于 {time}', { time: relativeTime(inc.created_at) }) : t('首次 {time}', { time: relativeTime(inc.created_at) })}</span>
            <span className="text-fg-3">·</span>
            <span title={dateTime(inc.updated_at)}>{t('最近 {time}@@updated', { time: relativeTime(inc.updated_at) })}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {inc.issue_url && !inc.pr_url && (
            <Button asChild>
              <a href={inc.issue_url} target="_blank" rel="noreferrer"><ExternalLink />{t('查看 Issue')}</a>
            </Button>
          )}
          {ticket?.url && !inc.pr_url && (
            <Button asChild>
              <a href={ticket.url} target="_blank" rel="noreferrer"><ExternalLink />{t('查看工单')}</a>
            </Button>
          )}
          {pending && <Button variant="primary" disabled={act.isPending} onClick={approve}><ShieldCheck />{ticket ? t('批准修复') : t('批准处理')}</Button>}
          {pending && !ticket && <Button disabled={act.isPending} onClick={() => act.mutate({ action: 'skip', done: t('已跳过') })}><SkipForward />{t('跳过')}</Button>}
          {inc.pr_url && (
            <Button asChild>
              <a href={inc.pr_url} target="_blank" rel="noreferrer"><ExternalLink />{t('查看 PR')}</a>
            </Button>
          )}
          {d.repushable && <Button variant="primary" disabled={act.isPending} onClick={repush}><Upload />{t('重新推送')}</Button>}
          {canFix && !d.repushable && <Button variant={ticket?.state || ticket?.clicks.some(c => c.current) ? 'secondary' : 'primary'} disabled={act.isPending} onClick={fix}><Play />{task ? t('让 AI 重新做') : inc.status === 'failed' ? t('重新修复') : t('让 AI 修复')}</Button>}
          {/* 工单要回复提单的人，在回复卡片里点按钮；不回复的跳过、关闭收进菜单 */}
          {canClose && !pending && !ticket && (
            <Button disabled={act.isPending} onClick={() => act.mutate({ action: 'resolve', done: t('事件已关闭') })}><CircleCheck />{t('关闭')}</Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" aria-label={t('更多操作')}><Ellipsis /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canFix && d.repushable && <DropdownMenuItem onSelect={() => setConfirmRefix(true)}><Play />{task ? t('让 AI 从头重新做') : t('从头重新修复')}</DropdownMenuItem>}
              {canSkip && (!pending || ticket) && <DropdownMenuItem onSelect={() => act.mutate({ action: 'skip', done: t('已跳过') })}><SkipForward />{ticket ? t('跳过，不回复') : t('跳过')}</DropdownMenuItem>}
              {canClose && ticket && <DropdownMenuItem onSelect={() => act.mutate({ action: 'resolve', done: t('事件已关闭') })}><CircleCheck />{t('标为已解决，不回复')}</DropdownMenuItem>}
              {ticket?.url && inc.pr_url && <DropdownMenuItem asChild><a href={ticket.url} target="_blank" rel="noreferrer"><ExternalLink />{t('查看工单')}</a></DropdownMenuItem>}
              {inc.issue_url && inc.pr_url && <DropdownMenuItem asChild><a href={inc.issue_url} target="_blank" rel="noreferrer"><ExternalLink />{t('查看 Issue')}</a></DropdownMenuItem>}
              {!task && <DropdownMenuItem onSelect={() => setTab('postmortem')}><FileText />{t('生成复盘')}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={async () => { if (await copyText(inc.id)) toast.success(t('已复制事件 ID')) }}><Copy />{t('复制事件 ID')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={() => setConfirmDelete(true)}><Trash2 />{t('删除事件')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 @3xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          {inc.status === 'waiting' && d.question && (
            <QuestionCard question={d.question} busy={act.isPending}
              onAnswer={answer => act.mutate({ action: 'answer', body: { answer }, done: t('已提交，AI 继续修复') })} />
          )}

          {ticket && (
            <ReplyCard inc={inc} ticket={ticket} busy={act.isPending} onResend={() => act.mutate({ action: 'resend', done: t('正在重新发送') })}
              onPress={(button, text) => act.mutate({ action: 'button', body: { button, text }, done: t('正在回复「{name}」', { name: ticket.buttons.find(b => b.id === button)?.name ?? button }) })} />
          )}

          <PipelineCard stages={pipeline.stages} running={pipeline.running} summary={summary} />

          <Tabs value={tab} onValueChange={v => setTab(v as DetailTab)}>
            <TabsList aria-label={t('事件内容')}>
              <TabsTrigger value="overview">{t('概览')}</TabsTrigger>
              <TabsTrigger value="changes">{t('代码改动')}{files > 0 && <TabCount>{files}</TabCount>}</TabsTrigger>
              <TabsTrigger value="logs">{t('运行日志')}{latestRun && !latestRun.finished_at && latestRun.status === 'running' && <span className="size-1.5 rounded-full bg-accent text-accent motion-safe:animate-pulse-ring" aria-label={t('运行中')} />}</TabsTrigger>
              {!task && <TabsTrigger value="events">{ticket ? t('收到的数据') : t('原始报错')}<TabCount>{inc.event_count}</TabCount></TabsTrigger>}
              {!task && <TabsTrigger value="postmortem">{t('复盘')}</TabsTrigger>}
            </TabsList>

            <TabsContent value="overview" className="mt-5">
              <Overview d={current} run={latestRun} repo={repo} fresh={fresh} onTab={setTab} />
            </TabsContent>
            <TabsContent value="changes" className="mt-5 flex flex-col gap-4">
              <RunPicker runs={d.runs} value={run?.id ?? ''} onChange={setRun} />
              <ChangesTab run={run} />
            </TabsContent>
            <TabsContent value="logs" className="mt-5 flex flex-col gap-4">
              <RunPicker runs={d.runs} value={search.run === TRIAGE_RUN ? TRIAGE_RUN : run?.id ?? ''} onChange={setRun}
                extra={triage.lines.length ? [{ value: TRIAGE_RUN, label: t('分诊：读代码的过程') }] : []} />
              <LogsTab incidentId={inc.id} run={search.run === TRIAGE_RUN ? undefined : run} snapshot={d.live} since={q.dataUpdatedAt}
                triage={triage.lines.length || triage.live ? { lines: triage.lines, live: triage.live } : null} />
            </TabsContent>
            <TabsContent value="events" className="mt-5">
              <EventsTab events={d.events} total={inc.event_count} ticket={!!ticket} />
            </TabsContent>
            <TabsContent value="postmortem" className="mt-5">
              <PostmortemTab incidentId={inc.id} version={inc.updated_at} />
            </TabsContent>
          </Tabs>
        </div>

        <aside className="flex min-w-0 flex-col gap-4" aria-label={t('事件信息')}>
          <DetailsCard inc={inc} repo={repo} ticket={ticket} />
          {!ticket && <SampleCard events={d.events} />}
          <ActivityCard audit={d.audit} />
        </aside>
      </div>

      <ConfirmDialog
        open={confirmRefix} onOpenChange={setConfirmRefix} danger
        title={t('丢掉已经提交的改动，从头重新修复？')}
        description={t('上次的改动已经提交，只是没推送出去。从头重新修复会删掉它，再花一遍时间和费用。只想把它推上去的话，点「重新推送」。')}
        confirmText={t('从头重新修复')}
        onConfirm={fix}
      />
      <ConfirmDialog
        open={confirmDelete} onOpenChange={setConfirmDelete} danger
        title={t('删除这个事件？')}
        description={task ? t('需求的运行记录和日志都会删掉，不能恢复。已经开出的 PR 和推送的分支不受影响。')
          : ticket ? t('工单内容、运行记录、日志和回调记录都会删掉，不能恢复，没送达的回调也不会再发。同一张工单再发来时会重新建一个事件。') : t('事件的原始报错、运行记录和日志都会删掉，不能恢复。同样的报错再来时会重新建一个事件。')}
        confirmText={t('删除')}
        onConfirm={() => act.mutate({ action: 'delete', done: t('事件已删除') }, { onSuccess: () => void navigate({ to: '/incidents' }) })}
      />
    </div>
  )
}
