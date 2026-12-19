import { Check, Clock, Hand, LoaderCircle, Minus, Pause, X } from 'lucide-react'
import type { Stage, StageState } from '@/lib/pipeline'
import { stageElapsed } from '@/lib/pipeline'
import { duration } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useNow } from '@/lib/hooks'
import { Card, CardHeader } from '@/components/ui/card'
import { t } from '@/i18n'

const ICON: Record<StageState, { cls: string; icon: React.ReactNode; label: string }> = {
  done: { cls: 'bg-accent text-bg', icon: <Check strokeWidth={3.5} />, label: t('已完成') },
  active: { cls: 'border-2 border-accent text-accent-fg', icon: <LoaderCircle className="motion-safe:animate-spin" strokeWidth={3} />, label: t('进行中') },
  queued: { cls: 'border-2 border-dashed border-accent/60 text-accent-fg', icon: <Clock strokeWidth={2.5} />, label: t('排队中') },
  paused: { cls: 'border-2 border-warn bg-warn/15 text-warn', icon: <Pause fill="currentColor" strokeWidth={0} />, label: t('已暂停') },
  stopped: { cls: 'border-2 border-warn bg-warn/15 text-warn', icon: <Hand strokeWidth={2.5} />, label: t('已停下') },
  failed: { cls: 'bg-bad text-bg', icon: <X strokeWidth={3.5} />, label: t('失败') },
  pending: { cls: 'border-2 border-line-strong', icon: null, label: t('未开始') },
  skipped: { cls: 'border-2 border-dashed border-line-strong text-fg-3', icon: <Minus strokeWidth={3} />, label: t('跳过@@stage') }
}

const LABEL_CLS: Partial<Record<StageState, string>> = {
  pending: 'text-fg-3', skipped: 'text-fg-3', paused: 'text-warn', stopped: 'text-warn', failed: 'text-bad'
}

export function PipelineCard({ stages, running, summary }: { stages: Stage[]; running: boolean; summary: (now: number) => string }) {
  const now = useNow(running ? 1000 : null)
  return (
    <Card className="p-5">
      <CardHeader title={t('修复流水线')} extra={<span className="font-mono text-xs text-fg-2 max-sm:basis-full">{summary(now)}</span>} />
      <div className="mt-4">
        {/* 窄屏排成两行，每行三步 */}
        <ol className="m-0 grid list-none grid-cols-3 gap-y-4 p-0 sm:grid-cols-6 sm:gap-y-0">
          {stages.map((s, i) => {
            const icon = ICON[s.state]
            const elapsed = stageElapsed(s, now)
            const sub = [s.key !== 'receive' && (elapsed > 0 || s.state === 'active') ? duration(elapsed) : '', s.note].filter(Boolean).join(' · ')
            return (
              <li key={s.key} className="flex min-w-0 flex-col gap-2" aria-label={sub ? t('{stage}：{state}，{detail}', { stage: s.label, state: icon.label, detail: sub }) : t('{stage}：{state}', { stage: s.label, state: icon.label })}>
                <div className="flex items-center">
                  <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full [&_svg]:size-3', icon.cls)}>{icon.icon}</span>
                  {i < stages.length - 1 && <span className={cn('mx-1.5 h-0.5 flex-1 rounded-full', s.state === 'done' ? 'bg-accent' : 'bg-surface-3', i === 2 && 'max-sm:hidden')} />}
                </div>
                <div className="min-w-0 pr-2">
                  <div className={cn('text-[13px] font-medium', LABEL_CLS[s.state])}>{s.label}</div>
                  <div className="truncate font-mono text-xs text-fg-3" title={sub}>{sub || '—'}</div>
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </Card>
  )
}
