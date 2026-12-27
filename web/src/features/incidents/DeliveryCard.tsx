import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, CircleDashed, ClipboardCheck, TriangleAlert } from 'lucide-react'
import type { Delivery } from './delivery'
import { Command, LabelRow, ResultCard } from './Results'
import { t } from '@/i18n'

// 一条一行，图标说明它是哪一类
const Lines = ({ icon, children }: { icon: ReactNode; children: ReactNode[] }) => (
  <ul className="m-0 flex list-none flex-col gap-1 p-0">
    {children.map((c, i) => (
      <li key={i} className="flex gap-2 [&>svg]:mt-[4px] [&>svg]:size-3.5 [&>svg]:shrink-0">{icon}<span className="min-w-0">{c}</span></li>
    ))}
  </ul>
)

export function DeliveryCard({ delivery: d }: { delivery: Delivery }) {
  return (
    <ResultCard icon={<ClipboardCheck />} title={t('交付结论')} verdict={d.verdict.label} tone={d.verdict.tone} note={d.state}>
      <dl className="m-0 flex flex-col gap-2.5">
        {d.look.length > 0 && (
          <LabelRow label={t('需要你看')}>
            <Lines icon={<TriangleAlert className="text-warn" aria-hidden />}>
              {d.look.map(l => (
                <span key={l.text} className="text-fg">
                  {l.text}{' '}
                  {l.link && (
                    <Link to="/incidents/$id" params={{ id: l.link.id }} className="inline-flex items-center gap-1 text-accent-fg">{l.link.label}<ArrowRight className="size-3.5" aria-hidden /></Link>
                  )}
                </span>
              ))}
            </Lines>
          </LabelRow>
        )}
        {d.quiet && <LabelRow label={d.quiet.label}>{d.quiet.text}</LabelRow>}
        <LabelRow label={t('系统实测')}><Lines icon={<Check className="text-ok" aria-hidden />}>{d.measured}</Lines></LabelRow>
        {d.judged.length > 0 && <LabelRow label={t('AI 判断')}>{d.judged.join(' · ')}</LabelRow>}
        <LabelRow label={t('没有验证')}><Lines icon={<CircleDashed className="text-fg-3" aria-hidden />}>{d.unverified}</Lines></LabelRow>
        {d.scope && (
          <LabelRow label={t('改动范围')}>
            {d.scope.text}
            <span className="ml-2 font-mono text-xs"><span className="text-ok">+{d.scope.added}</span> <span className="text-bad">−{d.scope.removed}</span></span>
          </LabelRow>
        )}
        {d.undo.cmd ? <Command label={t('改错了怎么办')} cmd={d.undo.cmd} hint={d.undo.text} /> : <LabelRow label={t('改错了怎么办')}>{d.undo.text}</LabelRow>}
      </dl>
    </ResultCard>
  )
}
