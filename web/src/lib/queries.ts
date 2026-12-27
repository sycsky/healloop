import { keepPreviousData, QueryClient, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  del, get, post, put,
  type Health, type IncidentDetail, type IncidentGroup, type IncidentPage, type Overview, type Repo, type RepoView, type Selftest,
  type ChatSession, type ChatSessionMeta, type ClaudeAuthInfo, type EnvTest, type SandboxStatus, type SourceDetail, type SourceView, type Stats, type TelemetryInfo, type UpgradeInfo
} from '../api.js'
import { t } from '@/i18n'
import { errorText } from './utils.js'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5_000, retry: 1, refetchOnWindowFocus: true }
  }
})

export const useHealth = () => useQuery({
  queryKey: ['health'],
  queryFn: () => get<Health>('/api/health'),
  staleTime: 30_000,
  // 装引擎时盯着进度，装完就停
  refetchInterval: q => Object.values(q.state.data?.engines ?? {}).some(e => e.installing) ? 3000 : false
})

export const useStats = () => useQuery({ queryKey: ['stats'], queryFn: () => get<Stats>('/api/stats') })

export const useUpgrade = () => useQuery({ queryKey: ['upgrade'], queryFn: () => get<UpgradeInfo>('/api/upgrade'), staleTime: 10 * 60_000 })

export const useTelemetry = () => useQuery({ queryKey: ['telemetry'], queryFn: () => get<TelemetryInfo>('/api/telemetry'), staleTime: 60_000 })

// 设置：密钥字段返回 ***；保存只提交改过的键
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => get<Record<string, string>>('/api/settings'), staleTime: 60_000 })

// 外部服务访问 healloop 用的地址：设置里填了对外地址就用它，否则用打开这个页面的地址
export function publicBase(settings: Record<string, string> | undefined): string {
  const url = (settings?.public_url ?? '').trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(url) ? url : location.origin
}

export const useClaudeAuth = (enabled = true) =>
  useQuery({ queryKey: ['claude-auth'], queryFn: () => get<ClaudeAuthInfo>('/api/claude/auth'), enabled, staleTime: 30_000 })

export const useSandbox = () => useQuery({ queryKey: ['sandbox'], queryFn: () => get<SandboxStatus>('/api/sandbox'), staleTime: 10_000 })

export const useEnvTest = (repoId: string) => useQuery({
  queryKey: ['envtest', repoId],
  queryFn: () => get<EnvTest | null>(`/api/repos/${repoId}/envtest`),
  refetchInterval: q => q.state.data?.running ? 1000 : false
})

export function useStartEnvTest(repoId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => post<EnvTest>(`/api/repos/${repoId}/envtest`),
    onSuccess: data => { qc.setQueryData(['envtest', repoId], data) },
    onError: e => { toast.error(errorText(e)) }
  })
}

export const useRepos = () => useQuery({ queryKey: ['repos'], queryFn: () => get<RepoView[]>('/api/repos'), staleTime: 60_000 })

export const repoQuery = (id: string) => queryOptions({ queryKey: ['repos', id], queryFn: () => get<RepoView>(`/api/repos/${id}`) })
export const useRepo = (id: string) => useQuery(repoQuery(id))

interface MutationOpts<V> {
  done?: string | ((v: V) => string)
  onSuccess?: (data: unknown, v: V) => void
  // 删除：立刻从列表缓存里去掉，丢掉详情的缓存，只重拉列表（重拉详情会 404）
  removed?: string
}

// 仓库、日志源的增删改：成功后重拉列表和详情（键都以 repos / sources 开头）
function useListMutation<V>(key: 'repos' | 'sources', fn: (v: V) => Promise<unknown>, opts: MutationOpts<V>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (data, v) => {
      const msg = typeof opts.done === 'function' ? opts.done(v) : opts.done
      if (msg) toast.success(msg)
      if (opts.removed) {
        qc.removeQueries({ queryKey: [key, opts.removed], exact: true })
        qc.setQueryData<{ id: string }[]>([key], list => list?.filter(x => x.id !== opts.removed))
        void qc.invalidateQueries({ queryKey: [key], exact: true })
      } else {
        void qc.invalidateQueries({ queryKey: [key] })
      }
      opts.onSuccess?.(data, v)
    },
    onError: e => { toast.error(errorText(e)) }
  })
}

export const useRepoMutation = <V>(fn: (v: V) => Promise<unknown>, opts: MutationOpts<V> = {}) => useListMutation('repos', fn, opts)

export const saveRepo = (id: string, patch: Partial<Repo>) => put<Repo>(`/api/repos/${id}`, patch)

export const useSources = () => useQuery({ queryKey: ['sources'], queryFn: () => get<SourceView[]>('/api/sources'), staleTime: 60_000 })

// 等第一条报错时每 2 秒拉一次：最近一次请求只在内存里，没有推送
export const useSource = (id: string, poll = false) => useQuery({
  queryKey: ['sources', id],
  queryFn: () => get<SourceDetail>(`/api/sources/${id}`),
  refetchInterval: poll ? 2000 : false
})

export const useSourceMutation = <V>(fn: (v: V) => Promise<unknown>, opts: MutationOpts<V> = {}) => useListMutation('sources', fn, opts)

// 概览按浏览器所在时区切分「天」
export const useOverview = (days: number) => useQuery({
  queryKey: ['overview', days],
  queryFn: () => get<Overview>(`/api/overview?days=${days}&tz=${-new Date().getTimezoneOffset()}`),
  placeholderData: keepPreviousData
})

// 自检进行中每秒刷新一次步骤
export const useSelftest = () => useQuery({
  queryKey: ['selftest'],
  queryFn: () => get<Selftest | null>('/api/selftest'),
  refetchInterval: q => q.state.data?.running ? 1000 : false
})

export function useStartSelftest() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => post<Selftest>('/api/selftest'),
    onSuccess: data => { qc.setQueryData(['selftest'], data) },
    onError: e => { toast.error(errorText(e, t('启动自检失败'))) }
  })
}

export interface InboxParams { group: IncidentGroup; q: string; service: string; repo: string; page: number }

export const PAGE_SIZE = 50

export function useIncidentPage(p: InboxParams) {
  return useQuery({
    queryKey: ['incidents', p],
    queryFn: () => {
      const qs = new URLSearchParams({ paged: '1', group: p.group, limit: String(PAGE_SIZE), offset: String((p.page - 1) * PAGE_SIZE) })
      if (p.q) qs.set('q', p.q)
      if (p.service) qs.set('service', p.service)
      if (p.repo) qs.set('repo', p.repo)
      return get<IncidentPage>(`/api/incidents?${qs}`)
    },
    placeholderData: keepPreviousData
  })
}

export const incidentQuery = (id: string) => queryOptions({ queryKey: ['incident', id], queryFn: () => get<IncidentDetail>(`/api/incidents/${id}`) })
export const useIncident = (id: string) => useQuery(incidentQuery(id))

// 事件详情页上的操作：成功后重拉这个事件和列表
export function useIncidentAction(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ action, body }: { action: 'fix' | 'approve' | 'repush' | 'skip' | 'resolve' | 'answer' | 'button' | 'resend' | 'delete'; body?: unknown; done?: string }) =>
      action === 'delete' ? del(`/api/incidents/${id}`) : post(`/api/incidents/${id}/${action}`, body),
    onSuccess: (_d, v) => {
      if (v.done) toast.success(v.done)
      // 删掉的事件不再重拉详情，页面随后会跳走
      if (v.action !== 'delete') void qc.invalidateQueries({ queryKey: ['incident', id] })
      void qc.invalidateQueries({ queryKey: ['incidents'] })
      void qc.invalidateQueries({ queryKey: ['stats'] })
    },
    onError: e => { toast.error(errorText(e)) }
  })
}

export function useKillSwitch() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['kill-switch'],
    mutationFn: (on: boolean) => put('/api/settings', { kill_switch: on ? '1' : '0' }),
    onSuccess: (_d, on) => {
      toast.success(on ? t('已停机：不再自动分诊和修复新的报错') : t('流水线已恢复运行'))
      void qc.invalidateQueries({ queryKey: ['health'] })
    },
    onError: e => { toast.error(errorText(e)) }
  })
}

// AI 助手：会话列表只在面板打开时拉；当前会话收起时也拉，底部的「问 AI」要显示回复好了没有。回复生成中每秒重拉
export const useChatSessions = (enabled: boolean) =>
  useQuery({ queryKey: ['chat'], queryFn: () => get<ChatSessionMeta[]>('/api/chat/sessions'), enabled })

export const useChatSession = (id: string | null) => useQuery({
  queryKey: ['chat', id],
  queryFn: () => get<ChatSession>(`/api/chat/sessions/${id}`),
  enabled: !!id,
  retry: false,
  refetchInterval: q => q.state.data?.messages.at(-1)?.status === 'running' ? 1000 : false
})
