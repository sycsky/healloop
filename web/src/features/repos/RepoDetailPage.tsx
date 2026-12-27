import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import {
  AlertTriangle, Ban, ExternalLink, FolderGit2, GitPullRequest, Inbox, MoreHorizontal, Plus, Power, RotateCw, Send, Trash2, Wrench, X
} from 'lucide-react'
import { del, post, type RepoView } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { Field, FormSelect, Input, RadioCards, SaveBar, Switch, TagInput } from '@/components/ui/form'
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { saveRepo, useRepo, useRepoMutation, useSettings } from '@/lib/queries'
import { clock, relativeTime } from '@/lib/time'
import { cn, errorText } from '@/lib/utils'
import { t, tr } from '@/i18n'
import { RepoStatus } from './ReposPage'
import { RulesTab, SkillsTab } from './RepoExtras'
import { SandboxFields } from './SandboxFields'
import {
  detectForge, displayUrl, FORGE_LABEL, forgeOf, formErrors, fromForm, isGithubCom, toForm, TOKEN_HINT, verifyCommand, type ConfigForm
} from './repo'

const TABS = ['config', 'skills', 'rules', 'env'] as const
type RepoTab = (typeof TABS)[number]
export const REPO_DEFAULTS = { tab: 'config' as RepoTab }
export const validateRepoSearch = (s: Partial<{ tab: RepoTab }> & SearchSchemaInput): { tab: RepoTab } =>
  ({ tab: TABS.includes(s.tab as RepoTab) ? s.tab as RepoTab : 'config' })

// 设置区块：左边标题和说明，右边控件；窄屏上下排
function Section({ title, description, children, className }: { title: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('grid gap-5 p-5 @3xl:grid-cols-[220px_minmax(0,1fr)] @3xl:gap-10 @3xl:p-6', className)}>
      <div>
        <h2 className="m-0 text-sm font-semibold">{title}</h2>
        {description && <p className="mt-1.5 mb-0 text-xs leading-relaxed text-fg-3">{description}</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </Card>
  )
}

function Callout({ tone = 'warn', children }: { tone?: 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div className={cn('flex gap-2.5 rounded-lg border px-3 py-2.5 text-xs leading-relaxed',
      tone === 'bad' ? 'border-bad/30 bg-bad/[0.07] text-bad-fg' : 'border-warn/30 bg-warn/[0.07] text-warn-fg')}>
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  )
}

// 已保存的令牌显示为 ***：输入框留空表示不改，输入新值替换，「清除」改为空
function TokenField({ form, set, saved }: { form: ConfigForm; set: (p: Partial<ConfigForm>) => void; saved: boolean }) {
  const kind = form.forge || detectForge(form.url)
  const cleared = saved && form.token === ''
  return (
    <Field label={t('访问令牌')}
      hint={cleared ? <span className="text-warn">{t('保存后会清除已保存的令牌。')}</span> : <>{kind ? TOKEN_HINT[kind] : t('用来拉取私有仓库、推送分支和开 PR。')}{' '}{t('ssh 地址且不填令牌时用本机的 ssh 密钥。')}</>}>
      {id => (
        <div className="flex gap-2">
          <Input id={id} type="password" autoComplete="off" className="flex-1"
            value={form.token === '***' ? '' : form.token}
            onChange={e => set({ token: e.target.value || (saved ? '***' : '') })}
            placeholder={form.token === '***' ? t('已保存。输入新令牌可替换') : isGithubCom(form.url) ? t('留空则用全局 GitHub Token') : t('留空则只推送分支，不开 PR')} />
          {saved && form.token === '***' && <Button variant="ghost" onClick={() => set({ token: '' })}>{t('清除')}</Button>}
          {cleared && <Button variant="ghost" onClick={() => set({ token: '***' })}>{t('撤销')}</Button>}
        </div>
      )}
    </Field>
  )
}

function ConfigTab({ repo, form, set, errors, dirty, saveFirst, onDelete }: {
  repo: RepoView; form: ConfigForm; set: (p: Partial<ConfigForm>) => void; errors: ReturnType<typeof formErrors>
  dirty: boolean; saveFirst: () => Promise<boolean>; onDelete: () => void
}) {
  const detected = detectForge(form.url)
  const command = verifyCommand(form)
  return (
    <div className="flex flex-col gap-4">
      <Section title={t('代码仓库')} description={t('healloop 修复时把仓库拉到本机，在独立的工作区里改代码，不会动你本地的检出。')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('名称')} error={errors.name}>{id => <Input id={id} value={form.name} aria-invalid={!!errors.name} onChange={e => set({ name: e.target.value })} />}</Field>
          <Field label={t('默认分支')} hint={t('从这个分支拉代码、开 PR 合回这个分支。')}>{id => <Input id={id} mono value={form.default_branch} onChange={e => set({ default_branch: e.target.value })} />}</Field>
        </div>
        <Field label={t('Git 地址')} error={errors.url}>
          {id => <Input id={id} mono value={form.url} aria-invalid={!!errors.url} onChange={e => set({ url: e.target.value })} placeholder="https://github.com/acme/order-api.git" />}
        </Field>
        <Field label={t('代码平台')} hint={!form.forge && !detected ? t('自建实例的域名里没有 gitlab / gitea 字样时请手动选择，否则没法自动开 PR。') : t('用来决定怎么开 PR / 合并请求。')}>
          {id => <FormSelect id={id} value={form.forge} onChange={v => set({ forge: v as ConfigForm['forge'] })}
            options={[
              { value: '', label: detected ? t('按地址识别（{forge}）', { forge: FORGE_LABEL[detected] }) : t('按地址识别（没认出来）') },
              ...(Object.keys(FORGE_LABEL) as (keyof typeof FORGE_LABEL)[]).map(k => ({ value: k, label: FORGE_LABEL[k] }))
            ]} />}
        </Field>
        <TokenField form={form} set={set} saved={repo.token === '***'} />
      </Section>

      <Section title={t('服务绑定')} description={t('日志里的服务名匹配到这里，报错就交给这个仓库。日志源绑定了仓库时，那个日志源的报错直接进对应仓库，不看服务名。')}>
        <Field label={t('服务名')} hint={t('回车添加多个。* 表示没有匹配上其他仓库的服务都归这个仓库。')}>
          {id => <TagInput id={id} mono value={form.services} onChange={services => set({ services })} placeholder="order-api" />}
        </Field>
      </Section>

      <Section title={t('验证命令')} description={t('AI 改完代码后，在工作区里依次运行构建、Lint、测试，全部通过才会提交。失败时 AI 会看输出接着改，最多几轮。')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label={t('构建')}>{id => <Input id={id} mono value={form.build_cmd} onChange={e => set({ build_cmd: e.target.value })} placeholder="npm run build" />}</Field>
          <Field label="Lint">{id => <Input id={id} mono value={form.lint_cmd} onChange={e => set({ lint_cmd: e.target.value })} placeholder="npm run lint" />}</Field>
          <Field label={t('测试')}>{id => <Input id={id} mono value={form.test_cmd} onChange={e => set({ test_cmd: e.target.value })} placeholder="npm test" />}</Field>
        </div>
        {command
          ? <div className="text-xs text-fg-3">{tr('实际运行：{cmd}', { cmd: <code className="rounded-[5px] bg-surface-3 px-1.5 py-px font-mono text-fg-2">{command}</code> })}</div>
          : null}
        {!form.test_cmd.trim() && (
          <Callout>{t('没有测试命令时，修复只能靠 AI 自己判断，也做不了「先复现再修」和对抗测试。')}{form.policy === 'direct' && ' ' + t('直推主分支的仓库会改为推分支或开 PR。')}</Callout>
        )}
      </Section>

      <Section title={<span className="inline-flex items-center gap-2">{t('沙箱')}<Chip tone="accent">{t('测试版')}</Chip></span>} description={t('打开全局沙箱后，这个仓库的修复在什么样的容器里进行。')}>
        <SandboxFields repoId={repo.id} form={form} set={set} errors={errors} dirty={dirty} saveFirst={saveFirst} />
      </Section>

      <Section title={t('提交策略')} description={t('AI 改好、验证通过之后怎么交给你。')}>
        <RadioCards label={t('提交策略')} value={form.policy} onChange={policy => set({ policy })} className="sm:grid-cols-3"
          options={[
            { value: 'pr', icon: <GitPullRequest />, title: t('开 PR'), description: t('推到新分支并开 PR，你审查后合并。推荐。') },
            { value: 'notify', icon: <Send />, title: t('仅通知'), description: t('只分析原因并通知你，不改代码。') },
            { value: 'direct', icon: <Wrench />, title: t('直推主分支'), description: t('验证通过就直接推到默认分支，没人审查。'), tone: 'bad' }
          ]} />
        {form.policy === 'direct' && <Callout tone="bad">{t('直推跳过人工审查，出错会直接进主分支。只建议用在测试覆盖很好的仓库。')}</Callout>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
          <Field label={t('每日修复上限')} hint={t('超过后当天的新报错转人工。')}>
            {id => <Input id={id} type="number" min={1} value={form.max_daily_fixes} onChange={e => set({ max_daily_fixes: Number(e.target.value) })} />}
          </Field>
          <Field label={t('禁止修改的路径')} hint={t('glob，改到这些文件的修复会被拒绝，例如 migrations/**、.github/**、*.lock。')}>
            {id => <TagInput id={id} mono value={form.deny_paths} onChange={deny_paths => set({ deny_paths })} placeholder="migrations/**" />}
          </Field>
        </div>
      </Section>

      <Section title={t('启用@@section')} description={t('停用后，匹配到这个仓库的报错只记录，不会修复。')}>
        <label className="flex items-center gap-3 text-[13px]">
          <Switch checked={form.enabled} onCheckedChange={enabled => set({ enabled })} label={t('启用这个仓库')} />
          {form.enabled ? t('启用中：新报错会自动分诊和修复') : t('已停用')}
        </label>
      </Section>

      <Section title={t('删除仓库')} description={t('删除后不会再修复它的报错。历史事件会保留。')} className="border-bad/25">
        <div><Button variant="danger" onClick={onDelete}><Trash2 />{t('删除仓库')}</Button></div>
      </Section>
    </div>
  )
}

// 环境变量：给技能脚本用的配置，和配置页共用一份表单，一起保存
function EnvTab({ form, set, error }: { form: ConfigForm; set: (p: Partial<ConfigForm>) => void; error?: string }) {
  const rows = form.env
  const boxed = useSettings().data?.sandbox === 'docker'
  const file = <code className="font-mono">.devops-env.json</code>
  const update = (i: number, k: string, v: string) => set({ env: rows.map((r, j) => j === i ? [k, v] : r) })
  return (
    <Section title={t('环境变量')} description={boxed
      ? tr('技能脚本从 {file} 读这些配置，比如日志查询地址、只读账号。沙箱开着，技能由 healloop 在外面代跑，AI 看不到这些值，只能看到脚本的输出。', { file })
      : tr('修复时写进工作区的 {file}，技能脚本从那里读，比如日志查询地址、只读账号。不会提交进 git；AI 在工作区里能读到，别放有写权限的密钥。', { file })}>
      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="hidden gap-2 text-xs text-fg-3 sm:flex"><span className="flex-1 sm:max-w-[38%]">{t('变量名')}</span><span className="flex-1">{t('值')}</span><span className="w-9" /></div>
          {rows.map(([k, v], i) => (
            <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input mono aria-label={t('第 {n} 个变量名', { n: i + 1 })} value={k} onChange={e => update(i, e.target.value, v)} placeholder="LOG_URL"
                className="min-w-0 flex-1 sm:max-w-[38%]" />
              <Input mono aria-label={t('{name}的值', { name: k || t('第 {n} 个变量', { n: i + 1 }) })} value={v} onChange={e => update(i, k, e.target.value)} placeholder="https://…"
                className="order-3 w-full sm:order-none sm:w-auto sm:flex-1" />
              <Button variant="ghost" size="icon" aria-label={t('删除 {name}', { name: k || t('第 {n} 个变量', { n: i + 1 }) })} onClick={() => set({ env: rows.filter((_, j) => j !== i) })}
                className="order-2 sm:order-none"><X /></Button>
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && <p className="m-0 text-[13px] text-fg-3">{t('还没有环境变量。')}</p>}
      {error && <p className="m-0 text-xs text-bad" role="alert">{error}</p>}
      <div><Button size="sm" onClick={() => set({ env: [...rows, ['', '']] })}><Plus />{t('添加变量')}</Button></div>
    </Section>
  )
}

function Stat({ label, value, extra }: { label: string; value: ReactNode; extra?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-fg-3">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1.5 text-lg font-semibold tabular-nums">{value}{extra && <span className="text-xs font-normal text-fg-3">{extra}</span>}</div>
    </div>
  )
}

export function RepoDetailPage() {
  const { id } = useParams({ from: '/repos/$id' })
  const { tab } = useSearch({ from: '/repos/$id' })
  const navigate = useNavigate()
  const q = useRepo(id)
  const repo = q.data

  // 表单从服务端数据初始化；没改动时跟着服务端数据走，改了之后不被实时刷新冲掉
  const [base, setBase] = useState<ConfigForm | null>(null)
  const [form, setForm] = useState<ConfigForm | null>(null)
  const dirty = !!form && !!base && JSON.stringify(form) !== JSON.stringify(base)
  useEffect(() => {
    if (!repo || dirty) return
    const f = toForm(repo)
    setBase(f)
    setForm(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo])
  const set = (p: Partial<ConfigForm>) => setForm(f => f && { ...f, ...p })
  const errors = form ? formErrors(form) : {}
  const [saveError, setSaveError] = useState('')

  const save = useRepoMutation(() => saveRepo(id, fromForm(form!)), {
    done: t('已保存'),
    onSuccess: data => { const f = toForm(data as RepoView); setBase(f); setForm(f); setSaveError('') }
  })
  const onSave = () => {
    const first = Object.values(errors)[0]
    if (first) {
      setSaveError(first)
      if (errors.env && tab !== 'env') void navigate({ to: '.', search: { tab: 'env' }, replace: true })
      else if (!errors.env && tab !== 'config') void navigate({ to: '.', search: { tab: 'config' }, replace: true })
      return
    }
    setSaveError('')
    save.mutate(undefined)
  }

  // 测试环境用的是已保存的配置
  const saveFirst = async (): Promise<boolean> => {
    if (!dirty) return true
    if (Object.keys(errors).length) { onSave(); return false }
    return save.mutateAsync(undefined).then(() => true, () => false)
  }

  const toggle = useRepoMutation((on: boolean) => saveRepo(id, { enabled: on ? 1 : 0 }), { done: on => on ? t('已启用') : t('已停用：新报错只记录，不修复') })
  const cooldown = useRepoMutation(() => post(`/api/repos/${id}/cooldown/reset`), { done: t('已结束冷却，新报错会照常修复') })
  const remove = useRepoMutation(() => del(`/api/repos/${id}`), {
    done: t('仓库已删除'), removed: id,
    onSuccess: () => { void navigate({ to: '/repos' }) }
  })
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (q.isError) {
    const missing = /not found|404/i.test(errorText(q.error))
    return (
      <Card className="mx-auto mt-8 flex max-w-md flex-col items-center gap-3 px-6 py-12 text-center">
        <div className="text-[15px] font-medium">{missing ? t('找不到这个仓库') : t('仓库加载失败')}</div>
        <p className="m-0 text-[13px] text-fg-2">{missing ? t('它可能已经被删除了。') : errorText(q.error)}</p>
        <div className="flex gap-2">
          {!missing && <Button size="sm" onClick={() => q.refetch()}><RotateCw />{t('重试')}</Button>}
          <Button size="sm" variant="primary" asChild><Link to="/repos">{t('回到仓库列表')}</Link></Button>
        </div>
      </Card>
    )
  }
  if (!repo || !form) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex gap-3"><Skeleton className="size-10" /><div className="flex-1"><Skeleton className="h-6 w-64" /><Skeleton className="mt-2 h-4 w-96 max-w-full" /></div></div>
        <Skeleton className="h-20 rounded-xl" /><Skeleton className="h-64 rounded-xl" />
      </div>
    )
  }

  const forge = forgeOf(repo)
  const pending = repo.rules.filter(r => r.status === 'pending').length
  const active = repo.rules.filter(r => r.status === 'active').length
  const setTab = (next: string) => navigate({ to: '.', search: { tab: next as RepoTab }, replace: true })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-4 max-md:gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-fg-2"><FolderGit2 className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 min-w-0 truncate text-2xl font-semibold tracking-tight max-md:text-xl">{repo.name}</h1>
            <RepoStatus repo={repo} />
          </div>
          {/* 手机上只留地址和分支，不折行；平台在下面的配置里有 */}
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 text-[13px] text-fg-3 max-md:flex-nowrap">
            {forge && <span className="max-md:hidden">{FORGE_LABEL[forge]}</span>}
            {forge && <span aria-hidden className="max-md:hidden">·</span>}
            <span className="min-w-0 truncate font-mono text-xs">{displayUrl(repo.url)}</span>
            <span aria-hidden>·</span>
            <span className="font-mono text-xs">{repo.default_branch}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild><Link to="/incidents" search={{ repo: repo.id, tab: 'all' }} aria-label={t('查看事件')}><Inbox /><span className="max-sm:hidden">{t('查看事件')}</span></Link></Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon" aria-label={t('更多操作')}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/^https?:\/\//.test(repo.url) && (
                <DropdownMenuItem asChild><a href={repo.url.replace(/\.git$/, '').replace(/\/\/[^@/]+@/, '//')} target="_blank" rel="noreferrer"><ExternalLink />{t('打开仓库主页')}</a></DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => toggle.mutate(!repo.enabled)} disabled={dirty}>
                {repo.enabled ? <><Ban />{t('停用仓库')}</> : <><Power />{t('启用仓库')}</>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={() => setConfirmDelete(true)}><Trash2 />{t('删除仓库')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Card className="grid grid-cols-2 gap-4 px-5 py-4 sm:grid-cols-4">
        <Stat label={t('近 30 天事件')} value={repo.stats.incidents_30d} />
        <Stat label={t('开出修复')} value={repo.stats.fixed_30d}
          extra={repo.stats.incidents_30d ? `${Math.round(repo.stats.fixed_30d / repo.stats.incidents_30d * 100)}%` : undefined} />
        <Stat label={t('要你处理')} value={repo.stats.attention > 0
          ? <Link to="/incidents" search={{ repo: repo.id, tab: 'attention' }} className="text-warn no-underline hover:underline max-md:-mx-3 max-md:-my-2 max-md:px-3 max-md:py-2">{repo.stats.attention}</Link>
          : 0} />
        <Stat label={t('最近一次报错')} value={<span className="text-[15px]">{repo.stats.last_incident_at ? relativeTime(repo.stats.last_incident_at) : '—'}</span>} />
      </Card>

      {repo.cooling_until && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] px-4 py-3">
          <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0 flex-1 text-[13px]">
            <span className="font-medium text-warn">{t('冷却中，{time} 结束。', { time: clock(repo.cooling_until).slice(0, 5) })}</span>
            <span className="text-fg-2">{' ' + t('连续 {n} 次修复失败，期间这个仓库的新报错直接转人工，避免反复白花钱。', { n: repo.consecutive_fails })}</span>
          </div>
          <Button size="sm" onClick={() => cooldown.mutate(undefined)} disabled={cooldown.isPending}>{t('提前结束冷却')}</Button>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label={t('仓库设置')}>
          <TabsTrigger value="config">{t('配置')}</TabsTrigger>
          <TabsTrigger value="skills">{t('技能')}{repo.skills.length > 0 && <TabCount>{repo.skills.length}</TabCount>}</TabsTrigger>
          <TabsTrigger value="rules">
            {t('修复规范')}
            {pending > 0 ? <TabCount tone="warn">{pending}</TabCount> : active > 0 && <TabCount>{active}</TabCount>}
          </TabsTrigger>
          <TabsTrigger value="env">{t('环境变量@@tab')}{form.env.length > 0 && <TabCount>{form.env.length}</TabCount>}</TabsTrigger>
        </TabsList>
        <TabsContent value="config" className="mt-5">
          <ConfigTab repo={repo} form={form} set={set} errors={errors} dirty={dirty} saveFirst={saveFirst} onDelete={() => setConfirmDelete(true)} />
        </TabsContent>
        <TabsContent value="skills" className="mt-5"><SkillsTab repo={repo} /></TabsContent>
        <TabsContent value="rules" className="mt-5"><RulesTab repo={repo} /></TabsContent>
        <TabsContent value="env" className="mt-5"><EnvTab form={form} set={set} error={errors.env} /></TabsContent>
      </Tabs>

      {/* 删除时不再拦着离开 */}
      <SaveBar dirty={dirty && remove.isIdle} saving={save.isPending} error={saveError} onSave={onSave}
        onReset={() => { setForm(base); setSaveError('') }} />

      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} danger
        title={t('删除仓库 {name}？', { name: repo.name })} description={t('删除后不会再修复它的报错，技能、规范和环境变量一起删除。历史事件会保留。')}
        confirmText={t('删除')} onConfirm={() => remove.mutate(undefined)} />
    </div>
  )
}
