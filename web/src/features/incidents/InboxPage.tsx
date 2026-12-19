import { useEffect, useState, type MouseEvent } from 'react'
import { Link, useNavigate, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Plus, RotateCw, Search, X } from 'lucide-react'
import { SELFTEST_REPO_ID, type IncidentGroup, type IncidentListItem } from '@/api'
import { PAGE_SIZE, useIncidentPage, useRepos } from '@/lib/queries'
import { useStreamStatus } from '@/lib/live'
import { useDebounced, useNow } from '@/lib/hooks'
import { GROUPS } from '@/lib/status'
import { dateTime, relativeTime } from '@/lib/time'
import { cn, compactNumber, errorText, prNumber } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { Chip, StatusChip, Tag } from '@/components/ui/chip'
import { Select } from '@/components/ui/menu'
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { NewTaskDialog } from './NewTaskDialog'
import { rowProgress, rowVerdicts, TOTAL_STEPS } from './progress'
import { lang, t } from '@/i18n'

export interface InboxSearch { tab: IncidentGroup; q: string; service: string; repo: string; page: number }

const GROUP_KEYS = GROUPS.map(g => g.key) as string[]
// 英文的状态名和「yesterday 14:56」比中文长，这两列按语言给宽度，中文界面不留多余空白
const COL = lang === 'en' ? { status: 'w-[156px]', updated: 'w-[132px]' } : { status: 'w-[120px]', updated: 'w-[112px]' }

// 等于默认值的参数不写进地址栏
export const INBOX_DEFAULTS: InboxSearch = { tab: 'all', q: '', service: '', repo: '', page: 1 }

export function validateInboxSearch(s: Partial<InboxSearch> & SearchSchemaInput): InboxSearch {
  const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, 200)
  return {
    tab: GROUP_KEYS.includes(str(s.tab)) ? str(s.tab) as IncidentGroup : INBOX_DEFAULTS.tab,
    q: str(s.q),
    service: str(s.service),
    repo: str(s.repo),
    page: Math.max(1, Math.floor(Number(s.page) || 1))
  }
}

function LiveBadge() {
  const s = useStreamStatus()
  const [label, cls] = s === 'open' ? [t('实时'), 'text-ok'] : s === 'connecting' ? [t('连接中'), 'text-fg-3'] : [t('重连中'), 'text-warn']
  return (
    <span className="flex items-center gap-2 text-[13px] text-fg-2" role="status">
      <span className={cn('size-2 rounded-full bg-current', cls, s === 'open' && 'motion-safe:animate-pulse-ring')} />{label}
    </span>
  )
}

function Progress({ inc }: { inc: IncidentListItem }) {
  const p = rowProgress(inc)
  const fill = { accent: 'bg-accent', done: 'bg-accent', warn: 'bg-warn', bad: 'bg-bad', ok: 'bg-ok', muted: 'bg-fg-3/50' }[p.tone]
  return (
    <div className="flex flex-col gap-1.5" aria-label={t('{label}，第 {step} 步，共 {total} 步', { label: p.label, step: p.step, total: TOTAL_STEPS })}>
      <div className="h-1 w-24 overflow-hidden rounded-full bg-surface-3">
        <div className={cn('h-full rounded-full', fill)} style={{ width: `${(p.step / TOTAL_STEPS) * 100}%` }} />
      </div>
      <span className="truncate text-xs text-fg-2">{p.label}</span>
    </div>
  )
}

function Row({ inc, repoName, now }: { inc: IncidentListItem; repoName: string; now: number }) {
  const navigate = useNavigate()
  const open = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button')) return
    void navigate({ to: '/incidents/$id', params: { id: inc.id } })
  }
  const verdicts = rowVerdicts(inc)
  const prNum = prNumber(inc.pr_url)
  return (
    <tr onClick={open} className="group cursor-pointer [&>td]:border-b [&>td]:border-surface-3 [&>td]:px-4 [&>td]:py-3 [&>td]:align-middle hover:[&>td]:bg-surface-2/60 last:[&>td]:border-b-0">
      <td><StatusChip status={inc.status} direct={inc.direct} /></td>
      <td>
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link to="/incidents/$id" params={{ id: inc.id }} className="truncate font-mono text-[13px] font-medium text-fg no-underline hover:underline">
            {inc.repo_id === SELFTEST_REPO_ID && <Chip className="mr-2 h-5 align-[1px] font-sans">{t('自检')}</Chip>}
            {inc.kind === 'task' && <Chip tone="accent" className="mr-2 h-5 align-[1px] font-sans">{t('需求')}</Chip>}
            {inc.issue_url && <Chip className="mr-2 h-5 align-[1px] font-sans">Issue</Chip>}
            {inc.title}
          </Link>
          <span className="truncate text-xs text-fg-3">{inc.service}{repoName ? ` · ${repoName}` : ''}</span>
        </div>
      </td>
      <td><Progress inc={inc} /></td>
      <td className="hidden @4xl:table-cell">
        <div className="flex flex-wrap gap-1">
          {verdicts.length ? verdicts.map(v => <Tag key={v.label} tone={v.tone}>{v.label}</Tag>) : <span className="text-fg-3">—</span>}
        </div>
      </td>
      <td className="hidden @4xl:table-cell text-right font-mono text-[13px]">{inc.kind === 'task' || inc.issue_url ? <span className="text-fg-3">—</span> : compactNumber(inc.event_count)}</td>
      <td className="hidden @4xl:table-cell">
        {inc.pr_url
          ? <a href={inc.pr_url} target="_blank" rel="noreferrer" className="font-mono text-[13px] text-accent-fg no-underline hover:underline">{prNum ? `#${prNum}` : 'PR'}</a>
          : <span className="text-fg-3">—</span>}
      </td>
      <td className="text-[13px] whitespace-nowrap text-fg-2" title={dateTime(inc.updated_at)}>{relativeTime(inc.updated_at, now)}</td>
    </tr>
  )
}

export function InboxPage() {
  const search = useSearch({ from: '/incidents' })
  const navigate = useNavigate({ from: '/incidents' })
  const [q, setQ] = useState(search.q)
  const [newTask, setNewTask] = useState(false)
  const debouncedQ = useDebounced(q.trim(), 250)
  const now = useNow(30_000)
  const { data: repos } = useRepos()
  const page = useIncidentPage({ group: search.tab, q: search.q, service: search.service, repo: search.repo, page: search.page })

  // 输入停下来再改地址栏，避免每敲一个字就请求一次
  useEffect(() => {
    if (debouncedQ !== search.q) void navigate({ to: '.', search: s => ({ ...s, q: debouncedQ, page: 1 }), replace: true })
  }, [debouncedQ])
  useEffect(() => { if (search.q !== q.trim()) setQ(search.q) }, [search.q])

  const set = (patch: Partial<InboxSearch>) => navigate({ to: '.', search: s => ({ ...s, page: 1, ...patch }) })
  const filtered = !!(search.q || search.service || search.repo)
  const repoName = (id: string | null) => !id ? '' : id === SELFTEST_REPO_ID ? t('链路自检') : repos?.find(r => r.id === id)?.name ?? ''
  const data = page.data
  const counts = data?.counts
  const group = GROUPS.find(g => g.key === search.tab)!
  const from = (search.page - 1) * PAGE_SIZE

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-60 flex-1">
          <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('事件')}</h1>
          <p className="mt-1 mb-0 text-fg-2">{t('相同的报错自动合并成一个事件；AI 处理中的事件实时更新，不用刷新。')}</p>
        </div>
        <LiveBadge />
        <Button variant="primary" onClick={() => setNewTask(true)}><Plus />{t('新建需求')}</Button>
      </div>
      <NewTaskDialog open={newTask} onOpenChange={setNewTask} repoId={search.repo} />

      <Tabs value={search.tab} onValueChange={v => set({ tab: v as IncidentGroup })}>
        <TabsList aria-label={t('事件分组')}>
          {GROUPS.map(g => (
            <TabsTrigger key={g.key} value={g.key}>
              {g.label}
              {counts && <TabCount tone={g.key === 'attention' ? 'warn' : undefined}>{counts[g.key] ?? 0}</TabCount>}
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="relative block min-w-56 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
            <input
              type="search" value={q} onChange={e => setQ(e.target.value)} aria-label={t('搜索事件')} placeholder={t('搜索标题、服务、指纹或事件 ID')}
              className="h-9 w-full rounded-lg border border-line bg-surface pr-3 pl-8 text-[13px] outline-none placeholder:text-fg-3 focus:border-accent focus:ring-3 focus:ring-accent/25" />
          </label>
          <Select label={t('服务')} value={search.service} onChange={v => set({ service: v })}
            options={(data?.services ?? []).map(s => ({ value: s, label: s }))} />
          <Select label={t('仓库@@one')} value={search.repo} onChange={v => set({ repo: v })}
            options={[...(repos ?? []).map(r => ({ value: r.id, label: r.name })), { value: SELFTEST_REPO_ID, label: t('链路自检') }]} />
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => { setQ(''); set({ q: '', service: '', repo: '' }) }}>
              <X />{t('清除筛选')}
            </Button>
          )}
          {page.isFetching && !page.isPending && <span className="text-xs text-fg-3">{t('更新中…')}</span>}
        </div>

        <TabsContent value={search.tab} className="mt-4">
          {page.isError ? (
            <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <div className="text-fg-2">{t('事件列表加载失败：{error}', { error: errorText(page.error) })}</div>
              <Button size="sm" onClick={() => page.refetch()}><RotateCw />{t('重试')}</Button>
            </Card>
          ) : (
            <Card className="overflow-x-auto">
              {/* 内容区窄（手机、助手抽屉停靠）时收起核实、报错数、PR 三列，留下状态、问题、进度、更新 */}
              <table className="w-full min-w-[700px] table-fixed border-separate border-spacing-0 @4xl:min-w-[960px]">
                <colgroup>
                  <col className={COL.status} /><col /><col className="w-[160px]" /><col className="hidden w-[190px] @4xl:table-column" />
                  <col className="hidden w-[76px] @4xl:table-column" /><col className="hidden w-[72px] @4xl:table-column" /><col className={COL.updated} />
                </colgroup>
                <thead>
                  <tr className="[&>th]:border-b [&>th]:border-line [&>th]:px-4 [&>th]:py-2.5 [&>th]:text-left [&>th]:text-xs [&>th]:font-medium [&>th]:text-fg-3">
                    <th scope="col">{t('状态')}</th><th scope="col">{t('问题')}</th><th scope="col">{t('进度')}</th><th scope="col" className="hidden @4xl:table-cell">{t('核实')}</th>
                    <th scope="col" className="hidden @4xl:table-cell !text-right">{t('报错数')}</th><th scope="col" className="hidden @4xl:table-cell">PR</th><th scope="col">{t('更新')}</th>
                  </tr>
                </thead>
                <tbody>
                  {page.isPending && Array.from({ length: 8 }, (_, i) => (
                    <tr key={i} className="[&>td]:border-b [&>td]:border-surface-3 [&>td]:px-4 [&>td]:py-4">
                      <td><Skeleton className="h-5 w-16" /></td>
                      <td><Skeleton className="h-4 w-4/5" /><Skeleton className="mt-2 h-3 w-1/3" /></td>
                      <td><Skeleton className="h-1 w-24" /><Skeleton className="mt-2 h-3 w-16" /></td>
                      <td className="hidden @4xl:table-cell"><Skeleton className="h-5 w-24" /></td><td className="hidden @4xl:table-cell"><Skeleton className="ml-auto h-4 w-8" /></td>
                      <td className="hidden @4xl:table-cell"><Skeleton className="h-4 w-10" /></td><td><Skeleton className="h-4 w-16" /></td>
                    </tr>
                  ))}
                  {data?.items.map(inc => <Row key={inc.id} inc={inc} repoName={repoName(inc.repo_id)} now={now} />)}
                </tbody>
              </table>
              {data && data.items.length === 0 && (
                <div className="flex flex-col items-center gap-3 px-6 py-14 text-center text-fg-2">
                  {filtered ? t('没有符合筛选条件的事件。') : group.empty}
                  {filtered && <Button size="sm" onClick={() => { setQ(''); set({ q: '', service: '', repo: '' }) }}>{t('清除筛选')}</Button>}
                  {!filtered && search.tab === 'all' && <Link to="/sources" className="text-accent-fg no-underline hover:underline">{t('去创建日志源')}</Link>}
                </div>
              )}
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {data && data.total > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-fg-3">
          <span className="flex-1">{t('第 {from}–{to} 条，共 {total} 条', { from: from + 1, to: from + data.items.length, total: data.total })}</span>
          <Button size="sm" disabled={search.page <= 1} onClick={() => navigate({ to: '.', search: s => ({ ...s, page: s.page - 1 }) })}><ChevronLeft />{t('上一页')}</Button>
          <Button size="sm" disabled={from + data.items.length >= data.total} onClick={() => navigate({ to: '.', search: s => ({ ...s, page: s.page + 1 }) })}>{t('下一页')}<ChevronRight /></Button>
        </div>
      )}
    </div>
  )
}
