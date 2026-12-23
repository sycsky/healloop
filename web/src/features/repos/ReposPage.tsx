import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { AlertTriangle, ChevronRight, FolderGit2, Plus, RotateCw } from 'lucide-react'
import { post, type Repo, type RepoView } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { Chip, Tag } from '@/components/ui/chip'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, TagInput } from '@/components/ui/form'
import { useRepoMutation, useRepos } from '@/lib/queries'
import { POLICY_LABEL } from '@/lib/status'
import { relativeTime } from '@/lib/time'
import { cn, errorText } from '@/lib/utils'
import { t, tr } from '@/i18n'
import { detectForge, displayUrl, FORGE_LABEL, forgeOf, isGithubCom, nameFromUrl, TOKEN_HINT } from './repo'

export function RepoStatus({ repo }: { repo: RepoView }) {
  if (!repo.enabled) return <Chip tone="muted" dot>{t('已停用')}</Chip>
  if (repo.cooling_until) return <Chip tone="warn" dot>{t('冷却中')}</Chip>
  return <Chip tone="ok" dot>{t('启用@@chip')}</Chip>
}

function RepoRow({ r }: { r: RepoView }) {
  const forge = forgeOf(r)
  const pending = r.rules.filter(x => x.status === 'pending').length
  return (
    <li>
      <Link to="/repos/$id" params={{ id: r.id }}
        className="group grid grid-cols-1 gap-x-6 gap-y-2.5 px-5 py-4 text-fg no-underline transition-colors hover:bg-surface-2/60 max-md:gap-y-1 max-md:px-4 max-md:py-3.5 @2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] @2xl:items-center">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-fg-2"><FolderGit2 className="size-4" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium">{r.name}</span>
              <RepoStatus repo={r} />
              {r.policy !== 'pr' && <Tag tone={r.policy === 'direct' ? 'bad' : 'muted'}>{POLICY_LABEL[r.policy]}</Tag>}
              {pending > 0 && <Tag tone="warn">{t('{n} 条规范待确认', { n: pending })}</Tag>}
            </div>
            <div className="mt-0.5 truncate font-mono text-xs text-fg-3">{forge ? `${FORGE_LABEL[forge]} · ` : ''}{displayUrl(r.url)}</div>
          </div>
        </div>

        {/* 手机上只留要紧的：绑了哪些服务、测试命令是什么点进去看，没配测试命令要提醒 */}
        <div className="min-w-0 text-xs max-md:hidden">
          <div className="mb-1 text-fg-3">{t('服务@@list')}</div>
          <div className="flex flex-wrap gap-1">
            {r.services.length === 0 && <span className="text-fg-3">{t('没有绑定')}</span>}
            {r.services.slice(0, 3).map(s => <span key={s} className="rounded-[5px] bg-surface-3 px-1.5 py-px font-mono text-fg-2">{s}</span>)}
            {r.services.length > 3 && <span className="text-fg-3">+{r.services.length - 3}</span>}
          </div>
        </div>

        <div className={cn('min-w-0 text-xs max-md:order-last max-md:pl-11', r.test_cmd && 'max-md:hidden')}>
          <div className="mb-1 text-fg-3 max-md:hidden">{t('测试命令')}</div>
          {r.test_cmd
            ? <div className="truncate font-mono text-fg-2">{r.test_cmd}</div>
            : <div className="flex items-center gap-1 text-warn"><AlertTriangle className="size-3.5" />{t('没有测试命令')}</div>}
        </div>

        <div className="flex items-center gap-4 text-xs text-fg-3 max-md:pl-11 @2xl:justify-end">
          <div className="max-md:flex max-md:flex-wrap max-md:gap-x-3 @2xl:text-right">
            <div>{tr('{n} 个事件 · 修复 {m}', {
              n: <span className="font-medium text-fg tabular-nums">{r.stats.incidents_30d}</span>,
              m: <span className="text-fg tabular-nums">{r.stats.fixed_30d}</span>,
              count: r.stats.incidents_30d
            })}</div>
            <div className="md:mt-0.5">{r.stats.attention > 0
              ? <span className="text-warn">{t('{n} 个要处理', { n: r.stats.attention })}</span>
              : r.stats.last_incident_at ? t('最近 {time}@@incident', { time: relativeTime(r.stats.last_incident_at) }) : t('近 30 天没有')}</div>
          </div>
          <ChevronRight className="hidden size-4 text-fg-3 transition-transform group-hover:translate-x-0.5 @2xl:block" aria-hidden />
        </div>
      </Link>
    </li>
  )
}

// 先填最少的信息建好仓库，其余（验证命令、策略、技能）到详情页配
function AddRepoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [token, setToken] = useState('')
  const [services, setServices] = useState<string[]>([])
  const [error, setError] = useState('')
  const create = useRepoMutation((body: Partial<Repo>) => post<Repo>('/api/repos', body), {
    onSuccess: data => {
      onOpenChange(false)
      setUrl(''); setName(''); setToken(''); setServices([])
      void navigate({ to: '/repos/$id', params: { id: (data as Repo).id } })
    },
    done: t('仓库已添加。建议接着设置测试命令，修复后才能自动验证')
  })
  const forge = detectForge(url)
  const autoName = nameFromUrl(url)
  const submit = () => {
    setError('')
    if (!url.trim()) return setError(t('请填写 Git 地址'))
    if (!(name.trim() || autoName)) return setError(t('请填写名称'))
    create.mutate({ url: url.trim(), name: name.trim() || autoName, token: token.trim(), services, policy: 'pr' }, {
      onError: e => setError(errorText(e))
    })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('添加仓库')}
      description={t('报错按服务名匹配到仓库。修复时 healloop 会把仓库拉到本机，在独立的工作区里改代码、跑验证、开 PR。')}
      footer={<>
        {error && <span className="mr-auto text-[13px] text-bad" role="alert">{error}</span>}
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('取消')}</Button>
        <Button variant="primary" onClick={submit} disabled={create.isPending}>{create.isPending ? t('添加中…') : t('添加')}</Button>
      </>}>
      <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); submit() }}>
        <Field label={t('Git 地址')} hint={forge ? t('识别为 {forge}', { forge: FORGE_LABEL[forge] }) : t('https 或 ssh 地址。自建实例的域名里没有 gitlab / gitea 字样时，添加后到配置里手动选平台。')}>
          {id => <Input id={id} mono autoFocus value={url} onChange={e => setUrl(e.target.value)} placeholder="https://github.com/acme/order-api.git" />}
        </Field>
        <Field label={t('名称')}>
          {id => <Input id={id} value={name} onChange={e => setName(e.target.value)} placeholder={autoName || 'acme/order-api'} />}
        </Field>
        <Field label={t('访问令牌')} hint={forge ? TOKEN_HINT[forge] : t('用来拉取私有仓库、推送分支和开 PR。ssh 地址且不填令牌时用本机的 ssh 密钥。')}>
          {id => <Input id={id} type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)}
            placeholder={isGithubCom(url) ? t('留空则用全局 GitHub Token') : t('留空则只推送分支，不开 PR')} />}
        </Field>
        <Field label={t('绑定服务')} hint={t('日志里的服务名，回车添加多个。* 表示没匹配上其他仓库的服务都归它。')}>
          {id => <TagInput id={id} value={services} onChange={setServices} placeholder="order-api" mono />}
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

export function ReposPage() {
  const repos = useRepos()
  const [adding, setAdding] = useState(false)
  return (
    <div className="flex flex-col gap-5 max-md:gap-3">
      {/* 手机上标题在顶栏，这里只留总数和按钮；空列表自己带说明和按钮 */}
      <div className={cn('flex flex-wrap items-end gap-4 max-md:items-center', !repos.data?.length && 'max-md:hidden')}>
        <div className="min-w-60 flex-1 max-md:hidden">
          <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('仓库')}</h1>
          <p className="mt-1 mb-0 text-fg-2">{t('报错按服务名匹配到仓库，AI 在这里拉代码、修复、跑验证命令，再按提交策略开 PR。')}</p>
        </div>
        <span className="flex-1 text-[13px] text-fg-3 md:hidden">{t('共 {n} 个仓库', { n: repos.data?.length ?? 0 })}</span>
        <Button variant="primary" onClick={() => setAdding(true)}><Plus />{t('添加仓库')}</Button>
      </div>

      {repos.isError ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <div className="text-fg-2">{t('仓库列表加载失败：{error}', { error: errorText(repos.error) })}</div>
          <Button size="sm" onClick={() => repos.refetch()}><RotateCw />{t('重试')}</Button>
        </Card>
      ) : repos.isPending ? (
        <Card className="divide-y divide-surface-3">
          {[0, 1, 2].map(i => <div key={i} className="flex gap-3 px-5 py-5"><Skeleton className="size-8" /><div className="flex-1"><Skeleton className="h-4 w-48" /><Skeleton className="mt-2 h-3 w-72" /></div></div>)}
        </Card>
      ) : repos.data.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <span className="grid size-11 place-items-center rounded-xl border border-line bg-surface-2 text-fg-2"><FolderGit2 className="size-5" /></span>
          <div className="text-[15px] font-medium">{t('还没有仓库')}</div>
          <p className="m-0 max-w-md text-[13px] text-fg-2">{t('添加一个代码仓库，并绑定会报错的服务名。之后这些服务的报错就会由 AI 在这个仓库里修复。')}</p>
          <Button variant="primary" className="mt-1" onClick={() => setAdding(true)}><Plus />{t('添加仓库')}</Button>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="m-0 list-none divide-y divide-surface-3 p-0">
            {repos.data.map(r => <RepoRow key={r.id} r={r} />)}
          </ul>
        </Card>
      )}

      <AddRepoDialog open={adding} onOpenChange={setAdding} />
    </div>
  )
}
