import { Link } from '@tanstack/react-router'
import { Check, CircleAlert, LoaderCircle, Play, X } from 'lucide-react'
import { SELFTEST_REPO_ID, type Health, type Selftest } from '@/api'
import { useHealth, useRepos, useSelftest, useSources, useStartSelftest } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { t, tServer } from '@/i18n'
import { Button } from '@/components/ui/button'
import { ENGINE_LABEL, engineProblem, InstallButton } from '@/features/settings/EngineInstall'
import type { SettingsSection } from '@/features/settings/SettingsPage'

type StepKey = 'engine' | 'decision' | 'repo' | 'source' | 'selftest'
interface Step { key: StepKey; label: string; done: boolean; hint: string; to?: '/settings' | '/repos' | '/sources/new'; section?: SettingsSection; action: string }

function engineHint(h: Health): string {
  const name = ENGINE_LABEL[h.engine.name]
  switch (engineProblem(h)) {
    case '': return ''
    case 'login': return t('Claude Code 还没登录：在下面「系统」里点登录。')
    case 'broken': return t('{name} 启动不了，在设置里点「测试连接」看原因。', { name })
    case 'installing': return t('正在安装 {name}，装好后会自动显示下一步。', { name })
  }
  const { error } = h.engines[h.engine.name]
  if (error) return t('安装失败：{error}', { error })
  const other = h.engine.name === 'claude' ? 'opencode' : 'claude'
  return h.engines[other].installed
    ? t('服务器上没有 {name}，点一下就能装好。已经有 {other} 了，也可以在设置里改用它。', { name, other: ENGINE_LABEL[other] })
    : t('服务器上没有 {name}，点一下就能装好。想用 {other}，先在设置里改。', { name, other: ENGINE_LABEL[other] })
}

export function useSetupSteps(): { steps: Step[]; loading: boolean; selftest: Selftest | null | undefined } {
  const health = useHealth().data
  const repos = useRepos().data
  const sources = useSources().data
  const selftest = useSelftest().data
  if (!health || !repos || !sources) return { steps: [], loading: true, selftest }
  return {
    loading: false,
    selftest,
    steps: [
      { key: 'engine', label: t('编码引擎'), done: !engineProblem(health), hint: engineHint(health), to: '/settings', section: 'engine', action: t('去设置') },
      { key: 'decision', label: t('决策模型'), done: health.llmConfigured, hint: t('配置决策模型，AI 才能自己判断要不要修；没配置时事件都会转人工。'), to: '/settings', section: 'decision', action: t('去设置') },
      { key: 'repo', label: t('仓库@@one'), done: repos.some(r => r.id !== SELFTEST_REPO_ID), hint: t('添加要自动修复的仓库，填好验证命令。'), to: '/repos', action: t('添加仓库') },
      { key: 'source', label: t('日志源@@one'), done: sources.length > 0, hint: t('创建日志源，把接入地址填到 Sentry、Alertmanager 或你的服务里。'), to: '/sources/new', action: t('接入日志源') },
      { key: 'selftest', label: t('链路自检'), done: selftest?.ok === true, hint: t('跑一次链路自检，确认从报错到 PR 整条链路可用。会真实调用模型，产生少量费用。'), action: t('开始自检') }
    ]
  }
}

const STEP_ICON = {
  pending: <span className="size-1.5 rounded-full bg-fg-3" />,
  running: <LoaderCircle className="text-accent-fg motion-safe:animate-spin" />,
  ok: <Check className="text-ok" strokeWidth={3} />,
  warn: <CircleAlert className="text-warn" />,
  fail: <X className="text-bad" strokeWidth={3} />
}

// 自检的每一步：进行中实时刷新，失败时标红的那步就是要排查的
export function SelftestSteps({ test }: { test: Selftest }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
      {test.steps.map(s => (
        <li key={s.key} className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5">{STEP_ICON[s.state]}</span>
          <span className={cn('shrink-0', s.state === 'pending' && 'text-fg-3', s.state === 'fail' && 'text-bad')}>{tServer(s.label)}</span>
          <span className="min-w-0 flex-1 text-fg-2 [overflow-wrap:anywhere]">{tServer(s.detail)}</span>
          {s.ms > 0 && <span className="shrink-0 font-mono text-xs text-fg-3">{(s.ms / 1000).toFixed(1)}s</span>}
        </li>
      ))}
    </ol>
  )
}

export function Onboarding() {
  const { steps, loading, selftest } = useSetupSteps()
  const health = useHealth().data
  const start = useStartSelftest()
  if (loading) return null
  const done = steps.filter(s => s.done).length
  const running = !!selftest?.running
  // 全部就绪就收起；自检进行中也要显示进度
  if (done === steps.length && !running) return null
  const next = steps.find(s => !s.done)
  const install = next?.key === 'engine' && health && ['missing', 'installing'].includes(engineProblem(health)) ? health.engine.name : null
  const showSteps = !!selftest && (running || selftest.ok === false)

  return (
    <section aria-labelledby="setup-title" className="flex flex-col gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-56 flex-1">
          <h2 id="setup-title" className="m-0 text-[15px] font-semibold">{t('接入进度 {done} / {total}', { done, total: steps.length })}</h2>
          <p className="mt-0.5 mb-0 text-[13px] text-fg-2">
            {running ? t('链路自检进行中，下面是每一步的结果。') : selftest?.ok === false && next?.key === 'selftest' ? t('上次自检没通过，按标红的步骤排查后再跑一次。') : next?.hint}
          </p>
        </div>
        <ol className="m-0 flex list-none flex-wrap gap-2 p-0 text-xs">
          {steps.map(s => {
            const chip = cn('flex h-7 items-center gap-1.5 rounded-full px-2.5',
              s.done ? 'bg-ok/10 text-ok' : 'border border-dashed border-line-hover text-fg-2 hover:border-fg-3 hover:text-fg')
            const body = <>{s.done && <Check className="size-3" strokeWidth={3} aria-hidden />}{s.label}<span className="sr-only">{s.done ? t('（已完成）') : t('（未完成）')}</span></>
            return <li key={s.key}>{!s.done && s.to ? <Link to={s.to} search={s.to === '/settings' ? { section: s.section } : undefined} className={chip}>{body}</Link> : <span className={chip}>{body}</span>}</li>
          })}
        </ol>
        {next && (next.key === 'selftest'
          ? <Button variant="primary" disabled={running || start.isPending} onClick={() => start.mutate()}>
              {running ? <LoaderCircle className="motion-safe:animate-spin" /> : <Play />}{running ? t('自检中…') : selftest ? t('重新自检') : next.action}
            </Button>
          : install ? <InstallButton engine={install} />
          : next.to && <Button asChild variant="primary"><Link to={next.to} search={next.to === '/settings' ? { section: next.section } : undefined}>{next.action}</Link></Button>)}
      </div>
      {showSteps && (
        <div className="flex flex-col gap-3 border-t border-surface-3 pt-4">
          <SelftestSteps test={selftest} />
          {selftest.incidentId && (
            <Link to="/incidents/$id" params={{ id: selftest.incidentId }} className="self-start text-[13px] text-accent-fg">{t('查看自检事件的日志和改动 →')}</Link>
          )}
        </div>
      )}
    </section>
  )
}
