import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import { Ban, Check, ChevronRight, KeyRound, MoreHorizontal, Power, RefreshCw, RotateCw, Trash2 } from 'lucide-react'
import { del, post, put, type Source, type SourceDetail, type SourceKind } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, Skeleton } from '@/components/ui/card'
import { RowStatus } from '@/components/ui/chip'
import { CopyField, Field, FormSelect, Input, SaveBar, Switch, Textarea } from '@/components/ui/form'
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { publicBase, useRepos, useSettings, useSource, useSourceMutation } from '@/lib/queries'
import { dateTime, relativeTime } from '@/lib/time'
import { cn, errorText, isLoopback } from '@/lib/utils'
import { t, tr } from '@/i18n'
import { CONN_LABEL, ConnectionStatus, connState, Stepper } from './Connection'
import { Guide, KindIcon, KINDS, randomHex, repoChoice, repoLabel, TestHint } from './kinds'
import { issueMapping, issueOptions, IssueOptionsFields, type IssueOptions } from './IssueOptions'
import { ticketMapping, ticketOptions, TicketOptionsFields, TicketWarnings, type TicketOptions } from './TicketOptions'

const TABS = ['events', 'guide', 'settings'] as const
type SourceTab = (typeof TABS)[number]
export const SOURCE_DEFAULTS = { setup: false }
export const validateSourceSearch = (s: Partial<{ setup: boolean; tab: SourceTab }> & SearchSchemaInput): { setup: boolean; tab?: SourceTab } => ({
  setup: s.setup === true,
  ...(TABS.includes(s.tab as SourceTab) ? { tab: s.tab as SourceTab } : {})
})

const verifyLabel = (s: Source) => !s.secret ? t('不校验')
  : s.kind === 'alertmanager' || s.kind === 'otlp' ? t('校验 Bearer 令牌')
    : s.kind === 'sentry' ? t('校验 Sentry 签名') : s.kind === 'github' ? t('校验 GitHub 签名') : t('校验 HMAC 签名')

// Sentry 的 Client Secret 要先建好集成才有，所以在接入步骤里就地填
function SentrySecret({ source }: { source: Source }) {
  const [value, setValue] = useState('')
  const [editing, setEditing] = useState(!source.secret)
  const save = useSourceMutation((secret: string) => put(`/api/sources/${source.id}`, { secret }), {
    done: s => s ? t('已保存 Client Secret') : t('已清除'), onSuccess: () => { setEditing(false); setValue('') }
  })
  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-ok"><Check className="size-4" />{t('已填写')}</span>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{t('修改')}</Button>
      </div>
    )
  }
  return (
    <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (value.trim()) save.mutate(value.trim()) }}>
      <Input mono autoComplete="off" aria-label="Sentry Client Secret" value={value} onChange={e => setValue(e.target.value)} placeholder={t('粘贴 Client Secret')} className="flex-1" />
      <Button type="submit" disabled={!value.trim() || save.isPending}>{t('保存')}</Button>
      {source.secret && <Button variant="ghost" onClick={() => setEditing(false)}>{t('取消')}</Button>}
    </form>
  )
}

function EventsTab({ source }: { source: SourceDetail }) {
  if (!source.events.length) {
    return <Card className="px-6 py-12 text-center text-[13px] text-fg-3">{source.kind === 'ticket' ? t('还没收到工单。怎么对接在「接入说明」里。') : t('还没收到报错。接入说明在「接入说明」里。')}</Card>
  }
  return (
    <Card className="overflow-hidden">
      <ul className="m-0 list-none divide-y divide-surface-3 p-0">
        {source.events.map(e => (
          <li key={e.id}>
            <Link to="/incidents/$id" params={{ id: e.incident_id }}
              className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-fg no-underline hover:bg-surface-2/60">
              <div className="min-w-0">
                <div className="truncate font-mono text-xs max-md:text-[13px]">{e.message}</div>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-fg-3">
                  {source.kind !== 'ticket' && <><span className={cn(/^(error|fatal|critical|err|alert|emergency)$/i.test(e.level) ? 'text-bad' : 'text-fg-2')}>{e.level}</span><span>·</span></>}
                  <span className="font-mono">{e.service || t('没带服务名')}</span>
                  <span>·</span><time dateTime={e.received_at} title={dateTime(e.received_at)}>{relativeTime(e.received_at)}</time>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {e.incident_status && <RowStatus status={e.incident_status} ticket={e.ticket_state ? { state: e.ticket_state } : null} />}
                <ChevronRight className="size-4 text-fg-3" aria-hidden />
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {source.events.length >= 20 && <p className="m-0 border-t border-line px-4 py-2.5 text-xs text-fg-3">{t('只列最近 20 条。完整记录在每个事件的「报错」里。')}</p>}
    </Card>
  )
}

interface SettingsForm { name: string; repo_id: string; secret: string; mapping: string; issue: IssueOptions; ticket: TicketOptions; enabled: boolean }
const toForm = (s: Source): SettingsForm => ({
  name: s.name, repo_id: s.repo_id ?? '', secret: s.secret,
  mapping: s.kind !== 'github' && s.kind !== 'ticket' && Object.keys(s.mapping ?? {}).length ? JSON.stringify(s.mapping, null, 2) : '',
  issue: issueOptions(s.mapping), ticket: ticketOptions(s.mapping), enabled: !!s.enabled
})

// 设置表单的状态放在页面这一层，切到别的标签再回来不丢；没改动时跟着服务端数据走（比如在接入步骤里填了 Client Secret）
function useSettingsForm(source: SourceDetail | undefined) {
  const [base, setBase] = useState<SettingsForm | null>(null)
  const [form, setForm] = useState<SettingsForm | null>(null)
  const dirty = !!form && !!base && JSON.stringify(form) !== JSON.stringify(base)
  useEffect(() => {
    if (!source || dirty) return
    const f = toForm(source)
    setBase(f); setForm(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])
  const [error, setError] = useState('')
  const save = useSourceMutation((body: Partial<Source>) => put(`/api/sources/${source!.id}`, body), {
    done: t('已保存'), onSuccess: () => { setBase(form); setError('') }
  })
  const onSave = () => {
    if (!form) return
    if (!form.name.trim()) return setError(t('名称不能为空'))
    let mapping: Record<string, string> = {}
    if (source!.kind === 'github') {
      mapping = issueMapping(form.issue)
    } else if (source!.kind === 'ticket') {
      mapping = ticketMapping(form.ticket)
    } else if (form.mapping.trim()) {
      try { mapping = JSON.parse(form.mapping) } catch { return setError(t('字段映射不是合法的 JSON')) }
      if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) return setError(t('字段映射要是一个对象，例如 {"service": "app"}'))
    }
    setError('')
    save.mutate({ name: form.name.trim(), repo_id: form.repo_id || null, secret: form.secret.trim(), mapping, enabled: form.enabled ? 1 : 0 })
  }
  return {
    form, dirty, error, saving: save.isPending, onSave,
    set: (p: Partial<SettingsForm>) => setForm(f => f && { ...f, ...p }),
    reset: () => { setForm(base); setError('') }
  }
}

function SettingsTab({ source, form, set, onRotate, onDelete }: {
  source: SourceDetail; form: SettingsForm; set: (p: Partial<SettingsForm>) => void; onRotate: () => void; onDelete: () => void
}) {
  const repos = useRepos().data ?? []
  const meta = KINDS[source.kind]
  const choice = repoChoice(source.kind, !!form.repo_id)
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4 p-5">
        <Field label={t('名称')}>{id => <Input id={id} value={form.name} onChange={e => set({ name: e.target.value })} />}</Field>
        <Field label={repoLabel(source.kind)} hint={choice.hint}>
          {id => <FormSelect id={id} value={form.repo_id} onChange={repo_id => set({ repo_id })}
            options={[{ value: '', label: choice.auto }, ...repos.map(r => ({ value: r.id, label: r.name }))]} />}
        </Field>
        <Field label={meta.secret.label} hint={meta.secret.settingsHint}>
          {id => (
            <div className="flex gap-2">
              <Input id={id} mono autoComplete="off" value={form.secret} onChange={e => set({ secret: e.target.value })} placeholder={t('留空则不校验')} />
              {meta.secret.random && <Button onClick={() => set({ secret: randomHex() })}>{t('随机生成')}</Button>}
            </div>
          )}
        </Field>
        {(source.kind === 'generic' || source.kind === 'alertmanager') && (
          <Field label={t('字段映射')} hint={source.kind === 'generic' ? t('值支持 a.b 点路径，例如 {"message": "msg", "service": "app.name"}。留空用默认字段。') : t('路径相对单条告警，例如 {"service": "labels.app"}。')}>
            {id => <Textarea id={id} mono rows={4} value={form.mapping} onChange={e => set({ mapping: e.target.value })} placeholder="{}" />}
          </Field>
        )}
        <label className="flex items-center gap-3 text-[13px]">
          <Switch checked={form.enabled} onCheckedChange={enabled => set({ enabled })} label={t('启用这个日志源')} />
          {form.enabled ? source.kind === 'ticket' ? t('启用：接收工单') : t('启用：接收报错') : t('已停用：打到接入地址的请求都会被拒绝')}
        </label>
      </Card>
      {source.kind === 'github' && (
        <Card className="flex flex-col gap-4 p-5">
          <CardHeader title={t('哪些 Issue 交给 AI')} />
          <IssueOptionsFields value={form.issue} onChange={issue => set({ issue })} />
        </Card>
      )}
      {source.kind === 'ticket' && (
        <Card className="flex flex-col gap-4 p-5">
          <CardHeader title={t('回调和按钮')} />
          <TicketOptionsFields value={form.ticket} onChange={ticket => set({ ticket })} />
        </Card>
      )}
      <Card className="flex flex-col gap-4 border-bad/25 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-60 flex-1">
            <div className="text-[13px] font-medium">{t('更换接入地址')}</div>
            <p className="mt-0.5 mb-0 text-xs text-fg-3">{t('地址泄露时用。旧地址立刻失效，要到发送方改成新地址。')}</p>
          </div>
          <Button onClick={onRotate}><RefreshCw />{t('更换地址')}</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <div className="min-w-60 flex-1">
            <div className="text-[13px] font-medium">{t('删除日志源')}</div>
            <p className="mt-0.5 mb-0 text-xs text-fg-3">{t('之后打到这个地址的请求都会被拒绝。已经收到的报错和事件会保留。')}</p>
          </div>
          <Button variant="danger" onClick={onDelete}><Trash2 />{t('删除')}</Button>
        </div>
      </Card>
    </div>
  )
}

export function SourceDetailPage() {
  const { id } = useParams({ from: '/sources/$id' })
  const search = useSearch({ from: '/sources/$id' })
  const navigate = useNavigate()
  const repos = useRepos().data
  const q = useSource(id, search.setup)
  const appSettings = useSettings().data
  const s = q.data
  const settings = useSettingsForm(s)
  const [confirm, setConfirm] = useState<'rotate' | 'delete' | null>(null)
  const rotate = useSourceMutation(() => post(`/api/sources/${id}/rotate`), { done: t('已更换接入地址。记得到发送方改成新地址') })
  const toggle = useSourceMutation((on: boolean) => put(`/api/sources/${id}`, { enabled: on ? 1 : 0 }), { done: on => on ? t('已启用') : t('已停用') })
  const remove = useSourceMutation(() => del(`/api/sources/${id}`), { done: t('日志源已删除'), removed: id, onSuccess: () => navigate({ to: '/sources' }) })

  if (q.isError) {
    const missing = /not found|404/i.test(errorText(q.error))
    return (
      <Card className="mx-auto mt-8 flex max-w-md flex-col items-center gap-3 px-6 py-12 text-center">
        <div className="text-[15px] font-medium">{missing ? t('找不到这个日志源') : t('日志源加载失败')}</div>
        <p className="m-0 text-[13px] text-fg-2">{missing ? t('它可能已经被删除了。') : errorText(q.error)}</p>
        <div className="flex gap-2">
          {!missing && <Button size="sm" onClick={() => q.refetch()}><RotateCw />{t('重试')}</Button>}
          <Button size="sm" variant="primary" asChild><Link to="/sources">{t('回到日志源列表')}</Link></Button>
        </div>
      </Card>
    )
  }
  if (!s) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex gap-3"><Skeleton className="size-10" /><div className="flex-1"><Skeleton className="h-6 w-56" /><Skeleton className="mt-2 h-4 w-72" /></div></div>
        <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[minmax(0,1fr)_340px]"><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-40 rounded-xl" /></div>
      </div>
    )
  }

  const base = publicBase(appSettings)
  const url = `${base}/api/webhook/${s.token}`
  const state = connState(s)
  const c = CONN_LABEL[state]
  const repoLabel = s.repo_id ? repos?.find(r => r.id === s.repo_id)?.name ?? t('已删除的仓库') : t('按服务名匹配仓库')
  const kindMeta = KINDS[s.kind as SourceKind]
  const tab: SourceTab = search.tab ?? (s.stats.last_at ? 'events' : 'guide')
  const setTab = (t: string) => navigate({ to: '.', search: { setup: false, tab: t as SourceTab }, replace: true })
  const finish = () => navigate({ to: '.', search: { setup: false, tab: 'events' }, replace: true })
  const guide = <Guide kind={s.kind} url={url} secret={s.secret} secretSlot={s.kind === 'sentry' ? <SentrySecret source={s} /> : undefined} />

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-4 max-md:gap-3">
        <KindIcon kind={s.kind} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 min-w-0 truncate text-2xl font-semibold tracking-tight max-md:text-xl">{s.name}</h1>
            <span className={cn('inline-flex items-center gap-1.5 text-xs', c.text)}><span className={cn('size-2 rounded-full', c.dot)} />{c.label}</span>
          </div>
          <div className="mt-1 text-[13px] text-fg-3">{kindMeta?.label ?? s.kind} · {repoLabel}</div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="icon" aria-label={t('更多操作')}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setConfirm('rotate')}><RefreshCw />{t('更换接入地址')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => toggle.mutate(!s.enabled)} disabled={settings.dirty}>{s.enabled ? <><Ban />{t('停用')}</> : <><Power />{t('启用@@action')}</>}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem danger onSelect={() => setConfirm('delete')}><Trash2 />{t('删除日志源')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {search.setup && <Stepper step={3} />}

      <div className="grid grid-cols-1 items-start gap-5 @3xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="flex flex-col gap-3 p-5">
            <CardHeader title={t('接入地址')} extra={<span className="inline-flex items-center gap-1.5 text-xs text-fg-3"><KeyRound className="size-3.5" />{verifyLabel(s)}</span>} />
            <CopyField value={url} label={t('接入地址')} />
            <p className="m-0 text-xs text-fg-3">{t('地址里带着这个日志源专属的密钥，别贴到公开的地方。泄露了可以在「设置」里更换。')}</p>
            {isLoopback(new URL(base).hostname) && (
              <p className="m-0 text-xs text-warn-fg">
                {tr('这个地址只有运行 healloop 的机器能访问。报错要从别的地方发过来，先{link}。', { link: <Link to="/settings" search={{ section: 'access' }} className="text-accent-fg">{t('配置外网访问')}</Link> })}
              </p>
            )}
          </Card>

          {search.setup ? (
            <Card className="flex flex-col gap-5 p-5">
              <CardHeader title={s.kind === 'generic' ? t('把报错发过来') : s.kind === 'ticket' ? t('对接业务系统') : t('在 {name} 那边配置', { name: kindMeta?.label ?? t('发送方') })} />
              {guide}
            </Card>
          ) : (
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList aria-label={t('日志源')}>
                <TabsTrigger value="events">{t('最近收到@@tab')}</TabsTrigger>
                <TabsTrigger value="guide">{t('接入说明')}</TabsTrigger>
                <TabsTrigger value="settings">{t('设置')}</TabsTrigger>
              </TabsList>
              <TabsContent value="events" className="mt-4"><EventsTab source={s} /></TabsContent>
              <TabsContent value="guide" className="mt-4"><Card className="p-5">{guide}</Card></TabsContent>
              <TabsContent value="settings" className="mt-4">
                {settings.form && <SettingsTab source={s} form={settings.form} set={settings.set} onRotate={() => setConfirm('rotate')} onDelete={() => setConfirm('delete')} />}
              </TabsContent>
            </Tabs>
          )}
        </div>

        <div className="flex flex-col gap-4 @3xl:sticky @3xl:top-[76px]">
          {s.kind === 'ticket' && <TicketWarnings options={ticketOptions(s.mapping)} onSettings={() => setTab('settings')} />}
          <ConnectionStatus source={s}
            hint={(state === 'waiting' || state === 'ignored') && <div className="mt-1 flex flex-col gap-2 border-t border-line pt-3"><span className="text-xs font-medium text-fg">{t('想马上验证？')}</span><TestHint kind={s.kind} url={url} secret={s.secret} bound={!!s.repo_id} /></div>}
            done={search.setup && <Button variant="primary" size="sm" className="self-start" onClick={finish}><Check />{t('完成接入')}</Button>} />
          <Card className="grid grid-cols-2 gap-4 p-4 text-xs">
            <div><div className="text-fg-3">{t('24 小时')}</div><div className="mt-0.5 text-lg font-semibold tabular-nums text-fg">{s.stats.events_24h}<span className="ml-1 text-xs font-normal text-fg-3">{t(s.kind === 'ticket' ? '张' : '条', { count: s.stats.events_24h })}</span></div></div>
            <div><div className="text-fg-3">{t('最近收到')}</div><div className="mt-1 text-[13px] text-fg">{s.stats.last_at ? relativeTime(s.stats.last_at) : '—'}</div></div>
            <div className="col-span-2 border-t border-line pt-3 text-fg-3">{t('创建于 {time}', { time: dateTime(s.created_at) })}</div>
          </Card>
          {search.setup && state !== 'ok' && (
            <button type="button" onClick={finish} className="self-center text-xs text-fg-3 underline-offset-2 hover:text-fg hover:underline">{t('先跳过，稍后再验证')}</button>
          )}
        </div>
      </div>

      {/* 删除时不再拦着离开 */}
      <SaveBar dirty={settings.dirty && remove.isIdle} saving={settings.saving} error={settings.error} onSave={settings.onSave} onReset={settings.reset} />

      <ConfirmDialog open={confirm === 'rotate'} onOpenChange={o => !o && setConfirm(null)}
        title={t('更换接入地址？')} description={t('旧地址会立刻失效，发送方要改成新地址才能继续推送报错。')} confirmText={t('更换')}
        onConfirm={() => rotate.mutate(undefined)} />
      <ConfirmDialog open={confirm === 'delete'} onOpenChange={o => !o && setConfirm(null)} danger
        title={t('删除日志源 {name}？', { name: s.name })} description={t('之后打到这个地址的请求都会被拒绝。已经收到的报错和事件会保留。')} confirmText={t('删除')}
        onConfirm={() => remove.mutate(undefined)} />
    </div>
  )
}
