import { useState } from 'react'
import { Link, useNavigate, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Plus, RotateCw } from 'lucide-react'
import { post, type Source, type SourceKind, type SourceView } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { Field, FormSelect, Input, Textarea } from '@/components/ui/form'
import { useRepos, useSourceMutation, useSources } from '@/lib/queries'
import { relativeTime } from '@/lib/time'
import { cn, errorText, isTouch } from '@/lib/utils'
import { t, tr } from '@/i18n'
import { CONN_LABEL, connState, Stepper } from './Connection'
import { KIND_ORDER, KindIcon, KINDS, randomHex, repoChoice, repoLabel } from './kinds'
import { ISSUE_DEFAULTS, issueMapping, IssueOptionsFields, type IssueOptions } from './IssueOptions'
import { TICKET_DEFAULTS, ticketMapping, TicketOptionsFields, type TicketOptions } from './TicketOptions'

function SourceRow({ s, repoName }: { s: SourceView; repoName: string }) {
  const state = connState(s)
  const c = CONN_LABEL[state]
  return (
    <li>
      <Link to="/sources/$id" params={{ id: s.id }}
        className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-5 py-4 text-fg no-underline transition-colors hover:bg-surface-2/60 max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-3.5 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <KindIcon kind={s.kind} />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{s.name}</div>
            <div className="mt-0.5 truncate text-xs text-fg-3">{KINDS[s.kind]?.label ?? s.kind} · {repoName}</div>
          </div>
        </div>
        <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-2 text-xs max-md:pl-11 @2xl:col-span-1 @2xl:row-start-auto">
          <span className={cn('size-2 shrink-0 rounded-full', c.dot)} aria-hidden />
          <span className={c.text}>{c.label}</span>
          {s.stats.last_at && state !== 'off' && <span className="truncate text-fg-3">· {t('最近 {time}', { time: relativeTime(s.stats.last_at) })}</span>}
        </div>
        <div className="flex items-center gap-4 text-xs text-fg-3">
          <span className="text-right">{tr(s.kind === 'ticket' ? '{n} 张 / 24 小时' : '{n} 条 / 24 小时', { n: <span className="font-medium text-fg tabular-nums">{s.stats.events_24h}</span>, count: s.stats.events_24h })}</span>
          <ChevronRight className="hidden size-4 transition-transform group-hover:translate-x-0.5 @2xl:block" aria-hidden />
        </div>
      </Link>
    </li>
  )
}

function KindPicker({ compact }: { compact?: boolean }) {
  return (
    <div className={cn('grid gap-3', compact ? 'sm:grid-cols-2 @4xl:grid-cols-4' : 'sm:grid-cols-2')}>
      {KIND_ORDER.map(k => (
        <Link key={k} to="/sources/new" search={{ kind: k }}
          className="group flex items-start gap-3 rounded-xl border border-line bg-surface p-4 text-fg no-underline transition-colors hover:border-accent/60 hover:bg-accent/[0.04] focus-visible:ring-3 focus-visible:ring-accent/40 focus-visible:outline-none">
          <KindIcon kind={k} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-sm font-medium">{KINDS[k].label}<ChevronRight className="size-3.5 text-fg-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden /></div>
            <p className="mt-1 mb-0 text-xs leading-relaxed text-fg-3">{KINDS[k].description}</p>
          </div>
        </Link>
      ))}
    </div>
  )
}

export function SourcesPage() {
  const sources = useSources()
  const repos = useRepos().data
  const repoName = (id: string | null) => id ? repos?.find(r => r.id === id)?.name ?? t('已删除的仓库') : t('按服务名匹配仓库')
  return (
    <div className="flex flex-col gap-5 max-md:gap-3">
      <div className={cn('flex flex-wrap items-end gap-4 max-md:items-center', !sources.data?.length && 'max-md:hidden')}>
        <div className="min-w-60 flex-1 max-md:hidden">
          <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('日志源')}</h1>
          <p className="mt-1 mb-0 text-fg-2">{t('报错和工单从这里进来。每个日志源有一个专属接入地址，填到 Sentry、告警系统或你的服务里。')}</p>
        </div>
        <span className="flex-1 text-[13px] text-fg-3 md:hidden">{t('共 {n} 个日志源', { n: sources.data?.length ?? 0 })}</span>
        {!!sources.data?.length && <Button variant="primary" asChild><Link to="/sources/new"><Plus />{t('接入日志源')}</Link></Button>}
      </div>

      {sources.isError ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <div className="text-fg-2">{t('日志源加载失败：{error}', { error: errorText(sources.error) })}</div>
          <Button size="sm" onClick={() => sources.refetch()}><RotateCw />{t('重试')}</Button>
        </Card>
      ) : sources.isPending ? (
        <Card className="divide-y divide-surface-3">
          {[0, 1].map(i => <div key={i} className="flex gap-3 px-5 py-5"><Skeleton className="size-8" /><div className="flex-1"><Skeleton className="h-4 w-40" /><Skeleton className="mt-2 h-3 w-56" /></div></div>)}
        </Card>
      ) : sources.data.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-fg-2">{t('还没有日志源。选一个报错从哪来：')}</p>
          <KindPicker compact />
        </div>
      ) : (
        <Card className="overflow-hidden">
          <ul className="m-0 list-none divide-y divide-surface-3 p-0">
            {/* 停用的排到最后 */}
            {[...sources.data].sort((a, b) => b.enabled - a.enabled).map(s => <SourceRow key={s.id} s={s} repoName={repoName(s.repo_id)} />)}
          </ul>
        </Card>
      )}
    </div>
  )
}

// ---- 接入向导第 1、2 步。建好后跳到日志源详情页的接入模式（第 3 步），刷新也不丢

export const validateNewSourceSearch = (s: Partial<{ kind: SourceKind }> & SearchSchemaInput): { kind?: SourceKind } =>
  KIND_ORDER.includes(s.kind as SourceKind) ? { kind: s.kind as SourceKind } : {}

function NewSourceForm({ kind }: { kind: SourceKind }) {
  const [issue, setIssue] = useState<IssueOptions>(ISSUE_DEFAULTS)
  const [ticket, setTicket] = useState<TicketOptions>(TICKET_DEFAULTS)
  const navigate = useNavigate()
  const repos = useRepos().data ?? []
  const meta = KINDS[kind]
  const [name, setName] = useState(meta.defaultName)
  const [repoId, setRepoId] = useState('')
  const [secret, setSecret] = useState(() => meta.secret.preset ? randomHex() : '')
  const [mapping, setMapping] = useState('')
  const [error, setError] = useState('')
  const create = useSourceMutation((body: Partial<Source>) => post<Source>('/api/sources', body), {
    onSuccess: data => navigate({ to: '/sources/$id', params: { id: (data as Source).id }, search: { setup: true } })
  })
  const submit = () => {
    setError('')
    if (!name.trim()) return setError(t('请填写名称'))
    let parsed: Record<string, string> = {}
    if (mapping.trim()) {
      try { parsed = JSON.parse(mapping) } catch { return setError(t('字段映射不是合法的 JSON')) }
    }
    create.mutate({ name: name.trim(), kind, repo_id: repoId || null, secret: secret.trim(), mapping: kind === 'github' ? issueMapping(issue) : kind === 'ticket' ? ticketMapping(ticket) : parsed })
  }
  const Icon = meta.icon
  return (
    <Card className="flex flex-col gap-5 p-5 max-md:p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-fg-2"><Icon className="size-5" /></span>
        <div>
          <div className="text-[15px] font-semibold">{meta.label}</div>
          <div className="text-xs text-fg-3">{meta.description}</div>
        </div>
      </div>
      <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); submit() }}>
        <Field label={t('名称')} hint={t('自己认得出就行，比如「生产 Sentry」。')}>
          {id => <Input id={id} value={name} onChange={e => setName(e.target.value)} autoFocus={!isTouch()} />}
        </Field>
        <Field label={repoLabel(kind)} hint={kind === 'github' || kind === 'ticket' ? repoChoice(kind, !!repoId).hint
          : repoId ? t('这个日志源的报错都进这个仓库，不看服务名。') : t('按日志里的服务名去匹配仓库绑定的服务。多个项目共用一个日志源时选这个。')}>
          {id => <FormSelect id={id} value={repoId} onChange={setRepoId}
            options={[{ value: '', label: repoChoice(kind, false).auto }, ...repos.map(r => ({ value: r.id, label: r.name }))]} />}
        </Field>
        <Field label={meta.secret.label} hint={meta.secret.hint}>
          {id => (
            <div className="flex gap-2">
              <Input id={id} mono autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} placeholder={kind === 'sentry' ? t('可以下一步再填') : t('留空则不校验')} />
              {meta.secret.random && <Button onClick={() => setSecret(randomHex())}>{t('随机生成')}</Button>}
            </div>
          )}
        </Field>
        {(kind === 'generic' || kind === 'alertmanager') && (
          <details className="rounded-lg border border-line px-4 py-3 [&[open]>summary]:mb-3">
            <summary className="cursor-pointer text-[13px] text-fg-2">{t('字段映射（可选）')}</summary>
            <Field label={t('字段映射')} hint={kind === 'generic'
              ? t('字段名和默认的 service / message / level / stack 不一样时填。值支持 a.b 点路径，例如 {"message": "msg", "service": "app.name"}。')
              : t('路径相对单条告警，例如 {"service": "labels.app"}。')}>
              {id => <Textarea id={id} mono rows={3} value={mapping} onChange={e => setMapping(e.target.value)} placeholder='{"service": "labels.app"}' />}
            </Field>
          </details>
        )}
        {kind === 'github' && (
          <div className="flex flex-col gap-3 rounded-lg border border-line p-4">
            <div className="text-[13px] font-medium">{t('哪些 Issue 交给 AI')}</div>
            <IssueOptionsFields value={issue} onChange={setIssue} />
          </div>
        )}
        {kind === 'ticket' && (
          <div className="rounded-lg border border-line p-4 max-md:border-0 max-md:p-0"><TicketOptionsFields value={ticket} onChange={setTicket} /></div>
        )}
        {error && <p className="m-0 text-[13px] text-bad" role="alert">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button variant="ghost" asChild><Link to="/sources/new"><ChevronLeft />{t('换个平台')}</Link></Button>
          <span className="flex-1" />
          <Button type="submit" variant="primary" disabled={create.isPending}>{create.isPending ? t('创建中…') : t('创建，获取接入地址')}<ChevronRight /></Button>
        </div>
      </form>
    </Card>
  )
}

export function NewSourcePage() {
  const { kind } = useSearch({ from: '/sources/new' })
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold tracking-tight max-md:text-xl">{t('接入日志源')}</h1>
        <p className="mt-1 mb-0 text-fg-2">{t('三步：选报错从哪来、填几项信息、把接入地址配到那边，然后在这里等第一条报错进来。')}</p>
      </div>
      <Stepper step={kind ? 2 : 1} />
      {kind ? <NewSourceForm key={kind} kind={kind} /> : <KindPicker />}
    </div>
  )
}
