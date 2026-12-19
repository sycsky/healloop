import { keepPreviousData, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  del, get, post, put,
  type Health, type IncidentDetail, type IncidentGroup, type IncidentPage, type Overview, type Repo, type Selftest, type Source,
  type Stats, type UpgradeInfo
} from '../api.js'
import { errorText } from './utils.js'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5_000, retry: 1, refetchOnWindowFocus: true }
  }
})

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: () => get<Health>('/api/health'), staleTime: 30_000 })

export const useStats = () => useQuery({ queryKey: ['stats'], queryFn: () => get<Stats>('/api/stats') })

export const useUpgrade = () => useQuery({ queryKey: ['upgrade'], queryFn: () => get<UpgradeInfo>('/api/upgrade'), staleTime: 10 * 60_000 })

export const useRepos = () => useQuery({ queryKey: ['repos'], queryFn: () => get<Repo[]>('/api/repos'), staleTime: 60_000 })

export const useSources = () => useQuery({ queryKey: ['sources'], queryFn: () => get<Source[]>('/api/sources'), staleTime: 60_000 })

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
    onError: e => { toast.error(errorText(e, '启动自检失败')) }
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

export const useIncident = (id: string) =>
  useQuery({ queryKey: ['incident', id], queryFn: () => get<IncidentDetail>(`/api/incidents/${id}`) })

// 事件详情页上的操作：成功后重拉这个事件和列表
export function useIncidentAction(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ action, body }: { action: 'fix' | 'skip' | 'resolve' | 'answer' | 'delete'; body?: unknown; done?: string }) =>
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
    mutationFn: (on: boolean) => put('/api/settings', { kill_switch: on ? '1' : '0' }),
    onSuccess: (_d, on) => {
      toast.success(on ? '已停机：不再自动分诊和修复新的报错' : '流水线已恢复运行')
      void qc.invalidateQueries({ queryKey: ['health'] })
    },
    onError: e => { toast.error(errorText(e)) }
  })
}
