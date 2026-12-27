import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Command, defaultFilter } from 'cmdk'
import { ArrowRight, CornerDownLeft, FolderGit2, Inbox, Info, Languages, LayoutDashboard, Loader2, Moon, Plug, Power, Search, Settings2, Sparkles, Sun } from 'lucide-react'
import { get, SELFTEST_REPO_ID, type IncidentGroup, type IncidentPage } from '@/api'
import { StatusChip } from '@/components/ui/chip'
import { useHealth, useRepos, useSources } from '@/lib/queries'
import { GROUPS } from '@/lib/status'
import { shortId } from '@/lib/utils'
import { SECTIONS, type SettingsSection } from '@/features/settings/SettingsPage'
import { htmlLang, lang, LANGS, setLang, t, type Lang } from '@/i18n'
import { setThemePref, useTheme } from '@/lib/theme'
import { useShell } from './shell'
import { KillSwitchConfirm } from './Topbar'

// 服务端搜出来的事件不参与本地模糊匹配，排在明确命中的页面、仓库后面；「问 AI」总在、排最后。
// 其余按名字和关键词匹配（分数 0~1，越高越靠前）
const filter = (value: string, search: string, keywords?: string[]) =>
  value.startsWith('ask:') ? 0.0001 : value.startsWith('inc:') ? 0.5 : defaultFilter(value, search, keywords)

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function Item({ value, keywords, onSelect, icon, children, hint }: {
  value: string; keywords?: string[]; onSelect: () => void; icon: ReactNode; children: ReactNode; hint?: ReactNode
}) {
  return (
    <Command.Item value={value} keywords={keywords} onSelect={onSelect}
      className="flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[13px] text-fg-2 outline-none data-[selected=true]:bg-surface-2 data-[selected=true]:text-fg [&_svg]:size-4 [&_svg]:shrink-0">
      <span className="text-fg-3">{icon}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      {hint && <span className="shrink-0 text-xs text-fg-3">{hint}</span>}
    </Command.Item>
  )
}

const groupClass = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg-3'

const INBOX_KEYWORDS: Record<IncidentGroup, string[]> = {
  attention: ['incidents', 'todo', 'shijian', '待人工', '失败', '提问'],
  active: ['incidents', 'running', 'shijian', '修复中'],
  review: ['incidents', 'pr', 'review', 'shijian', '合并'],
  done: ['incidents', 'done', 'shijian', '已修复', '跳过'],
  all: ['incidents', 'shijian']
}
const LANG_KEYWORDS: Record<Lang, string[]> = {
  zh: ['chinese', 'simplified', '中文', 'zhongwen'],
  'zh-TW': ['chinese', 'traditional', '中文', '繁体', 'zhongwen'],
  en: ['english', '英文', '英语', 'yingwen'],
  ja: ['japanese', '日语', '日文', 'riyu'],
  ko: ['korean', '韩语', '韩文', 'hanyu'],
  es: ['spanish', 'espanol', '西班牙语', 'xibanya']
}
const SECTION_KEYWORDS: Record<string, string[]> = {
  engine: ['settings', 'shezhi', 'engine', 'opencode', 'claude', 'model', '模型'],
  decision: ['settings', 'shezhi', 'triage', 'llm', 'jev', '分诊'],
  pipeline: ['settings', 'shezhi', 'review', 'repro', 'attack', '审查', '复现', '对抗'],
  limits: ['settings', 'shezhi', 'budget', 'timeout', 'concurrency', '预算', '超时', '并发'],
  git: ['settings', 'shezhi', 'github', 'token', 'webhook', '令牌'],
  notify: ['settings', 'shezhi', 'feishu', 'dingtalk', 'wecom', 'slack', 'discord', '飞书', '钉钉', '企业微信'],
  access: ['settings', 'shezhi', 'password', 'mima', 'https', 'domain', 'tunnel', 'caddy', '密码', '外网', '域名'],
  about: ['settings', 'shezhi', 'version', 'upgrade', 'telemetry', 'privacy', '升级', '更新', '统计', '隐私']
}

// 面板内容只在打开时挂载：查询、计时都随之开始和结束
function Body({ close, onKillSwitch }: { close: () => void; onKillSwitch: () => void }) {
  const navigate = useNavigate()
  const shell = useShell()
  const light = useTheme().theme === 'light'
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 200)
  const incidents = useQuery({
    queryKey: ['incidents', 'palette', q],
    queryFn: () => get<IncidentPage>(`/api/incidents?${new URLSearchParams({ paged: '1', group: 'all', limit: '6', q })}`),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData
  })
  const repos = (useRepos().data ?? []).filter(r => r.id !== SELFTEST_REPO_ID)
  const sources = useSources().data ?? []
  const stopped = !!useHealth().data?.killSwitch
  const go = (fn: () => void) => { close(); fn() }
  const typing = search.trim().length > 0
  const found = q.length >= 2 && search.trim().length >= 2 ? incidents.data?.items ?? [] : []

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search className="size-4 shrink-0 text-fg-3" />
        <Command.Input value={search} onValueChange={setSearch} placeholder={t('搜事件、仓库、日志源，或跳到某个页面…')}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3" />
        {incidents.isFetching && <Loader2 className="size-4 shrink-0 animate-spin text-fg-3" aria-label={t('搜索中')} />}
      </div>
      <Command.List className="max-h-[min(60vh,440px)] scroll-py-2 overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-fg-3">{t('没有找到')}</Command.Empty>

        {found.length > 0 && (
          <Command.Group heading={t('事件')} className={groupClass}>
            {found.map(i => (
              <Item key={i.id} value={`inc:${i.id}`} icon={<Inbox />} onSelect={() => go(() => navigate({ to: '/incidents/$id', params: { id: i.id } }))}
                hint={<span className="font-mono">{shortId(i.id)}</span>}>
                <StatusChip status={i.status} direct={i.direct} className="h-5" />
                <span className="truncate font-mono text-xs text-fg">{i.title}</span>
                <span className="hidden shrink-0 text-xs text-fg-3 sm:inline">{i.service}</span>
              </Item>
            ))}
            {incidents.data && incidents.data.total > found.length && (
              <Item value={`inc:more:${q}`} icon={<ArrowRight />} onSelect={() => go(() => navigate({ to: '/incidents', search: { q } }))}>
                {t('在事件里搜「{q}」，共 {n} 个', { q, n: incidents.data.total })}
              </Item>
            )}
          </Command.Group>
        )}

        <Command.Group heading={t('跳转')} className={groupClass}>
          <Item value={t('概览')} keywords={['overview', 'home', 'gailan', '概览']} icon={<LayoutDashboard />} onSelect={() => go(() => navigate({ to: '/' }))}>{t('概览')}</Item>
          {GROUPS.map(g => (
            <Item key={g.key} value={`${t('事件')} · ${g.label}`} keywords={INBOX_KEYWORDS[g.key]} icon={<Inbox />}
              onSelect={() => go(() => navigate({ to: '/incidents', search: { tab: g.key } }))}>
              {t('事件')} <span className="text-fg-3">·</span> {g.label}
            </Item>
          ))}
          <Item value={t('仓库')} keywords={['repos', 'repositories', 'cangku', '仓库']} icon={<FolderGit2 />} onSelect={() => go(() => navigate({ to: '/repos' }))}>{t('仓库')}</Item>
          <Item value={t('日志源')} keywords={['sources', 'logs', 'rizhi', '日志源']} icon={<Plug />} onSelect={() => go(() => navigate({ to: '/sources' }))}>{t('日志源')}</Item>
          <Item value={t('接入日志源')} keywords={['new source', 'connect', 'sentry', 'alertmanager', 'otlp', 'webhook', '接入日志源']} icon={<Plug />}
            onSelect={() => go(() => navigate({ to: '/sources/new' }))}>{t('接入日志源')}</Item>
          {SECTIONS.map(s => (
            <Item key={s.key} value={`${t('设置')} · ${s.label}`} keywords={SECTION_KEYWORDS[s.key]} icon={<Settings2 />}
              onSelect={() => go(() => navigate({ to: '/settings', search: { section: s.key as SettingsSection } }))}>
              {t('设置')} <span className="text-fg-3">·</span> {s.label}
            </Item>
          ))}
          <Item value={t('关于 healloop')} keywords={['about', 'website', 'docs', 'guanyu', '官网', '文档', '关于']} icon={<Info />} onSelect={() => go(() => navigate({ to: '/about' }))}>{t('关于 healloop')}</Item>
        </Command.Group>

        {typing && repos.length > 0 && (
          <Command.Group heading={t('仓库')} className={groupClass}>
            {repos.map(r => (
              <Item key={r.id} value={`${t('仓库')} ${r.name}`} keywords={r.services} icon={<FolderGit2 />}
                onSelect={() => go(() => navigate({ to: '/repos/$id', params: { id: r.id } }))}
                hint={r.services.slice(0, 2).join(t('、'))}>
                <span className="truncate">{r.name}</span>
              </Item>
            ))}
          </Command.Group>
        )}
        {typing && sources.length > 0 && (
          <Command.Group heading={t('日志源')} className={groupClass}>
            {sources.map(s => (
              <Item key={s.id} value={`${t('日志源')} ${s.name}`} keywords={[s.kind]} icon={<Plug />}
                onSelect={() => go(() => navigate({ to: '/sources/$id', params: { id: s.id } }))}>
                <span className="truncate">{s.name}</span>
              </Item>
            ))}
          </Command.Group>
        )}

        <Command.Group heading={t('操作')} className={groupClass}>
          {typing
            ? <Item value={`ask:${search}`} icon={<Sparkles />} onSelect={() => go(() => shell.openAssistant(search.trim()))}>
                <span className="truncate">{t('问 AI：{q}', { q: search.trim() })}</span>
              </Item>
            : <Item value={t('问 AI')} keywords={['ai', 'assistant', 'chat', 'skill', '技能', '助手', '问 AI']} icon={<Sparkles />} onSelect={() => go(() => shell.openAssistant())}>{t('问 AI')}</Item>}
          <Item value={stopped ? t('恢复流水线') : t('停机')} keywords={['kill switch', 'stop', 'pause', 'resume', '停止', '暂停', '恢复', '停机']} icon={<Power />}
            onSelect={() => go(onKillSwitch)}>
            {stopped ? t('恢复流水线') : t('停机：暂停自动修复')}
          </Item>
          <Item value={light ? 'theme-dark' : 'theme-light'} keywords={['theme', 'dark', 'light', 'mode', 'appearance', '主题', '深色', '浅色', 'zhuti']}
            icon={light ? <Moon /> : <Sun />} onSelect={() => go(() => setThemePref(light ? 'dark' : 'light'))}>
            {light ? t('切换到深色主题') : t('切换到浅色主题')}
          </Item>
          {/* 语言多，搜的时候才列；没搜时上面「设置 · 语言」就能进 */}
          {typing && LANGS.filter(l => l.id !== lang).map(l => (
            <Item key={l.id} value={l.switchTo} keywords={['language', '语言', 'yuyan', t('语言'), l.name, ...LANG_KEYWORDS[l.id]]} icon={<Languages />}
              onSelect={() => setLang(l.id)}>
              <span lang={htmlLang(l.id)}>{l.switchTo}</span>
            </Item>
          ))}
        </Command.Group>
      </Command.List>
      <div className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-fg-3 md:flex">
        <span className="flex items-center gap-1"><kbd className="font-sans">↑↓</kbd>{t('选择')}</span>
        <span className="flex items-center gap-1"><CornerDownLeft className="size-3" />{t('打开')}</span>
        <span className="flex items-center gap-1"><kbd className="font-sans">Esc</kbd>{t('关闭')}</span>
      </div>
    </>
  )
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [killConfirm, setKillConfirm] = useState(false)
  return (
    <>
      <Command.Dialog open={open} onOpenChange={onOpenChange} label={t('搜索或跳转')} filter={filter} loop
        overlayClassName="fixed inset-0 z-50 bg-scrim backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0"
        contentClassName="fixed top-[calc(12px+env(safe-area-inset-top))] left-1/2 z-50 flex w-[calc(100vw-32px)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-2xl shadow-shade outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 md:top-[12vh]">
        <Body close={() => onOpenChange(false)} onKillSwitch={() => setKillConfirm(true)} />
      </Command.Dialog>
      <KillSwitchConfirm open={killConfirm} onOpenChange={setKillConfirm} />
    </>
  )
}
