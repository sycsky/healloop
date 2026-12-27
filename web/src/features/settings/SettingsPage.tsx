import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { Link, useNavigate, useSearch, type SearchSchemaInput } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Bell, ChevronRight, Container, Cpu, Gauge, GitBranch, Info, Languages, RotateCw, Scale, ShieldCheck, Sparkles, Workflow } from 'lucide-react'
import { put } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, Skeleton } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { SaveBar } from '@/components/ui/form'
import { t, tr } from '@/i18n'
import { useHealth, useSettings, useUpgrade } from '@/lib/queries'
import { centerInRow, cn, errorText } from '@/lib/utils'
import { AccessSection } from './AccessSection'
import { ENGINE_LABEL, engineProblem } from './EngineInstall'
import { SettingsCtx, validate, type SettingsForm } from './fields'
import { SandboxSection } from './SandboxSection'
import { AboutSection, AssistantSection, DecisionSection, EngineSection, GitSection, LanguageSection, LimitsSection, NotifySection, PipelineSection } from './sections'

interface SectionMeta {
  key: string
  label: string
  title: string
  description: ReactNode
  icon: ReactNode
  // 这一节管哪些设置键：左侧导航按它标出没保存的修改
  keys: string[]
  component: ComponentType
}

export const SECTIONS: SectionMeta[] = [
  {
    key: 'engine', label: t('编码引擎'), title: t('编码引擎'), icon: <Cpu />, component: EngineSection,
    description: t('AI 用什么工具、什么模型改代码。'),
    keys: ['engine', 'cc_mode', 'cc_api_key', 'cc_base_url', 'cc_model', 'oc_mode', 'opencode_model', 'oc_provider', 'oc_model', 'oc_base_url', 'oc_api_key', 'oc_npm']
  },
  {
    key: 'decision', label: t('决策模型'), title: t('决策模型'), icon: <Scale />, component: DecisionSection,
    description: t('新报错进来后，由它判断要不要自动修。'),
    keys: ['decision_provider', 'triage_model', 'triage_effort', 'triage_timeout_sec', 'llm_base_url', 'llm_model', 'llm_api_key', 'jev_endpoint', 'jev_model', 'jev_api_key']
  },
  {
    key: 'pipeline', label: t('修复流程'), title: t('修复流程'), icon: <Workflow />, component: PipelineSection,
    description: t('修复前后做哪些检查，什么时候停下来问你。'),
    keys: ['repro_enabled', 'attack_enabled', 'review_enabled', 'review_model', 'review_effort', 'allow_questions', 'learn_enabled', 'fix_effort']
  },
  {
    key: 'sandbox', label: t('沙箱'), title: t('沙箱'), icon: <Container />, component: SandboxSection,
    description: t('把 AI 和它跑的代码关进一次性的 Docker 容器。'),
    keys: ['sandbox', 'cc_oauth_token']
  },
  {
    key: 'limits', label: t('限额与超时'), title: t('限额与超时'), icon: <Gauge />, component: LimitsSection,
    description: t('花多少钱、同时修几个、每一步最多等多久。'),
    keys: ['daily_cost_budget', 'max_concurrent', 'max_diff_lines', 'dedup_window_sec', 'fix_timeout_sec', 'verify_timeout_sec']
  },
  {
    key: 'assistant', label: t('AI 助手'), title: t('AI 助手'), icon: <Sparkles />, component: AssistantSection,
    description: t('AI 助手在服务器上能做什么，风险由你决定。'),
    keys: ['assistant_confirm', 'assistant_shell']
  },
  {
    key: 'git', label: t('代码平台'), title: t('代码平台'), icon: <GitBranch />, component: GitSection,
    description: t('全局的 GitHub 令牌，以及 PR 合并后通知 healloop 的 Webhook。'),
    keys: ['github_token', 'github_webhook_secret']
  },
  {
    key: 'notify', label: t('通知'), title: t('通知'), icon: <Bell />, component: NotifySection,
    description: t('需要你处理的事件发到哪里。'),
    keys: ['feishu_webhook', 'feishu_secret', 'dingtalk_webhook', 'dingtalk_secret', 'wecom_webhook', 'slack_webhook', 'discord_webhook']
  },
  {
    key: 'access', label: t('访问与安全'), title: t('访问与安全'), icon: <ShieldCheck />, component: AccessSection,
    description: t('管理密码，以及怎么从别的地方打开 healloop、接收外部服务的报错。'),
    keys: ['public_url']
  },
  {
    key: 'language', label: t('语言'), title: t('语言'), icon: <Languages />, component: LanguageSection,
    description: t('AI 和通知写给你看的内容用什么语言，以及界面语言。'),
    keys: ['language']
  },
  { key: 'about', label: t('版本'), title: t('版本与升级'), icon: <Info />, component: AboutSection, description: t('当前版本、在线升级和匿名统计。'), keys: [] }
]

export type SettingsSection = 'engine' | 'decision' | 'pipeline' | 'sandbox' | 'limits' | 'assistant' | 'git' | 'notify' | 'access' | 'language' | 'about'
const KEYS = SECTIONS.map(s => s.key) as SettingsSection[]
// 没写分节：电脑上显示第一节，手机上显示分节列表
export const validateSettingsSearch = (s: { section?: SettingsSection } & SearchSchemaInput): { section?: SettingsSection } =>
  KEYS.includes(s.section as SettingsSection) ? { section: s.section } : {}

const sectionOf = (k: string) => SECTIONS.find(s => s.keys.includes(k))?.key as SettingsSection | undefined

const LIST: SettingsSection[][] = [['engine', 'decision', 'pipeline', 'sandbox', 'limits', 'assistant'], ['git', 'notify'], ['access', 'language', 'about']]

// 手机上的分节列表：先看全有什么，点进去再改。现在用的是什么、哪里没配好，在右边直接标出来
function SectionList({ dirtyKeys }: { dirtyKeys: string[] }) {
  const health = useHealth().data
  const upgrade = useUpgrade().data
  const problem = health && engineProblem(health)
  const value: Partial<Record<SettingsSection, ReactNode>> = {
    engine: health && (problem === 'missing' ? <Chip tone="bad">{t('没安装')}</Chip>
      : problem === 'installing' ? <Chip tone="muted">{t('正在安装…')}</Chip>
      : problem === 'broken' ? <Chip tone="bad">{t('启动不了')}</Chip>
      : problem === 'login' ? <Chip tone="warn">{t('需要登录')}</Chip>
      : ENGINE_LABEL[health.engine.name]),
    decision: health && (health.llmConfigured ? { engine: t('编码引擎'), llm: 'LLM', jev: 'Jev' }[health.decisionProvider] : <Chip tone="warn">{t('未配置')}</Chip>),
    about: upgrade?.available ? <Chip tone="accent">{t('可升级 v{v}', { v: upgrade.latest })}</Chip> : health && `v${health.version}`
  }
  return (
    <nav aria-label={t('设置分节')} className="flex flex-col gap-4 md:hidden">
      {LIST.map(keys => (
        <Card key={keys[0]} className="overflow-hidden">
          <ul className="m-0 list-none divide-y divide-surface-3 p-0">
            {keys.map(k => SECTIONS.find(s => s.key === k)!).map(s => (
              <li key={s.key}>
                <Link to="." search={{ section: s.key as SettingsSection }} className="flex items-center gap-3 py-3 pr-3 pl-4 text-fg no-underline active:bg-surface-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-fg-2 [&_svg]:size-[18px]">{s.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      {s.label}{s.keys.some(k => dirtyKeys.includes(k)) && <span className="size-1.5 rounded-full bg-accent" aria-label={t('有未保存的修改')} />}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-fg-3">{s.description}</span>
                  </span>
                  <span className="shrink-0 text-xs text-fg-3">{value[s.key as SettingsSection]}</span>
                  <ChevronRight className="size-4 shrink-0 text-fg-3" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </nav>
  )
}

export function SettingsPage() {
  const { section: picked } = useSearch({ from: '/settings' })
  const section = picked ?? 'engine'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const q = useSettings()

  // 表单从服务端数据初始化；没改动时跟着服务端走，改了之后不被刷新冲掉。切分节只改查询参数，组件不重建，修改不丢
  const [base, setBase] = useState<Record<string, string> | null>(null)
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const dirtyKeys = useMemo(() => !form || !base ? [] : Object.keys(form).filter(k => (form[k] ?? '') !== (base[k] ?? '')), [form, base])
  const dirty = dirtyKeys.length > 0
  useEffect(() => {
    if (!q.data || dirty) return
    setBase(q.data)
    setForm(q.data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data])
  const errors = useMemo(() => form ? validate(form) : {}, [form])
  const [saveError, setSaveError] = useState('')

  // 内容区窄（平板、窄窗口）时分节导航横向滚动，把当前分节滚到中间
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => centerInRow(navRef.current, '[data-current]'), [section])

  const go = (s: SettingsSection) => navigate({ to: '.', search: { section: s }, replace: true })

  const save = useMutation({
    mutationFn: (patch: Record<string, string>) => put<Record<string, string>>('/api/settings', patch),
    onSuccess: res => {
      setBase(res); setForm(res); setSaveError('')
      qc.setQueryData(['settings'], res)
      for (const key of ['health', 'overview', 'claude-auth', 'sandbox']) void qc.invalidateQueries({ queryKey: [key] })
    }
  })

  // 不合法就跳到出错的那一节，返回 false
  const check = (): boolean => {
    const bad = Object.keys(errors).find(k => dirtyKeys.includes(k)) ?? Object.keys(errors)[0]
    if (!bad) return true
    setSaveError(errors[bad])
    const s = sectionOf(bad)
    if (s && s !== section) void go(s)
    return false
  }
  const saveDirty = async (): Promise<boolean> => {
    if (!form || !dirty) return true
    if (!check()) return false
    try {
      await save.mutateAsync(Object.fromEntries(dirtyKeys.map(k => [k, form[k] ?? ''])))
      return true
    } catch (e) {
      setSaveError(errorText(e, t('保存失败')))
      return false
    }
  }
  const onSave = async () => { if (await saveDirty()) toast.success(t('已保存')) }

  if (q.isError && !form) {
    return (
      <Card className="mx-auto mt-8 flex max-w-md flex-col items-center gap-3 px-6 py-12 text-center">
        <div className="text-[15px] font-medium">{t('设置加载失败')}</div>
        <p className="m-0 text-[13px] text-fg-2">{errorText(q.error)}</p>
        <Button size="sm" onClick={() => q.refetch()}><RotateCw />{t('重试')}</Button>
      </Card>
    )
  }

  const meta = SECTIONS.find(s => s.key === section)!
  const Section = meta.component
  const ctx: SettingsForm | null = form && base && {
    form, base, errors, dirtyKeys, saving: save.isPending,
    set: (k, v) => { setForm(f => f && { ...f, [k]: v }); setSaveError('') },
    saveFirst: async then => {
      if (dirty && !(await saveDirty())) return
      await then()
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {!picked && <SectionList dirtyKeys={dirtyKeys} />}
      <div className="max-md:hidden">
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{t('设置')}</h1>
        <p className="mt-1 mb-0 text-[13px] text-fg-3">{tr('全局设置，对所有仓库生效。仓库自己的配置在「{link}」里。', { link: <Link to="/repos" className="text-accent-fg">{t('仓库')}</Link> })}</p>
      </div>
      <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-[200px_minmax(0,1fr)] @3xl:gap-10">
        <nav ref={navRef} aria-label={t('设置分节')} className="-mx-4 overflow-x-auto px-4 max-md:hidden @3xl:mx-0 @3xl:overflow-visible @3xl:px-0">
          <ul className="m-0 flex list-none gap-1 p-0 @3xl:sticky @3xl:top-20 @3xl:flex-col">
            {SECTIONS.map(s => {
              const changed = s.keys.some(k => dirtyKeys.includes(k))
              const active = s.key === section
              return (
                <li key={s.key}>
                  <Link to="." search={{ section: s.key as SettingsSection }} replace
                    // 按查询参数严格比对，否则每一节都会被当成在当前页；地址里没写分节时由 aria-current 标出第一节
                    activeOptions={{ exact: true }} aria-current={active ? 'page' : undefined} data-current={active || undefined}
                    className={cn('flex h-9 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-[13px] no-underline transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
                      active ? 'bg-surface-2 font-medium text-fg' : 'text-fg-2 hover:bg-surface hover:text-fg')}>
                    <span className={active ? 'text-fg' : 'text-fg-3'}>{s.icon}</span>
                    <span className="flex-1">{s.label}</span>
                    {changed && <span className="size-1.5 rounded-full bg-accent" aria-label={t('有未保存的修改')} />}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="flex min-w-0 max-w-3xl flex-col gap-4">
          <div className={cn('flex flex-col gap-4', !picked && 'max-md:hidden')}>
            <div>
              <h2 className="m-0 text-lg font-semibold">{meta.title}</h2>
              <p className="mt-1 mb-0 text-[13px] text-fg-3">{meta.description}</p>
            </div>
            {ctx ? (
              <SettingsCtx.Provider value={ctx}><Section /></SettingsCtx.Provider>
            ) : (
              <><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></>
            )}
          </div>
          <SaveBar dirty={dirty} saving={save.isPending} error={saveError} onSave={() => void onSave()}
            onReset={() => { setForm(base); setSaveError('') }} />
        </div>
      </div>
    </div>
  )
}
