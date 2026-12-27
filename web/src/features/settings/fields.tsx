import { createContext, useContext, useId, type ReactNode } from 'react'
import { Field, FormSelect, Input, SecretInput, Switch, Textarea } from '@/components/ui/form'
import { t, tr } from '@/i18n'
import { cn } from '@/lib/utils'

// 整页共用一份设置表单：切换分节不丢修改，保存时只提交改过的键
export interface SettingsForm {
  form: Record<string, string>
  base: Record<string, string>
  set: (k: string, v: string) => void
  errors: Record<string, string>
  dirtyKeys: string[]
  // 先保存没保存的修改再执行（测试连接、发测试通知要用已保存的设置）
  saveFirst: (then: () => void | Promise<void>) => Promise<void>
  saving: boolean
}

export const SettingsCtx = createContext<SettingsForm | null>(null)
export const useSettingsForm = () => useContext(SettingsCtx)!

// 数字设置的取值范围；不合法时不让保存
export const NUMBERS: Record<string, { min: number; int: boolean }> = {
  triage_timeout_sec: { min: 30, int: true },
  dedup_window_sec: { min: 0, int: true },
  max_concurrent: { min: 1, int: true },
  fix_timeout_sec: { min: 60, int: true },
  verify_timeout_sec: { min: 30, int: true },
  max_diff_lines: { min: 10, int: true },
  daily_cost_budget: { min: 0, int: false }
}

export function validate(form: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const [k, r] of Object.entries(NUMBERS)) {
    const raw = (form[k] ?? '').trim()
    const n = Number(raw)
    if (raw === '' || !Number.isFinite(n) || n < r.min || (r.int && !Number.isInteger(n))) {
      errors[k] = r.int ? t('请填不小于 {min} 的整数', { min: r.min }) : t('请填不小于 {min} 的数字', { min: r.min })
    }
  }
  return errors
}

const isDirty = (s: SettingsForm, k: string) => s.dirtyKeys.includes(k)

// 600 → 10 分钟，5400 → 1 小时 30 分钟，90 → 1 分 30 秒
export function humanSeconds(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = Math.round(sec % 60)
  if (h) return m ? t('{h} 小时 {m} 分钟', { h, m }) : t('{h} 小时', { h })
  return s ? t('{m} 分 {s} 秒', { m, s }) : t('{m} 分钟', { m })
}

// 改过没保存的字段，标签旁边一个小点
function Label({ k, children }: { k: string; children: ReactNode }) {
  const s = useSettingsForm()
  return <span className="inline-flex items-center gap-1.5">{children}{isDirty(s, k) && <span className="size-1.5 rounded-full bg-accent" aria-label={t('未保存')} />}</span>
}

export function TextField({ k, label, hint, placeholder, mono, className }: {
  k: string; label: string; hint?: ReactNode; placeholder?: string; mono?: boolean; className?: string
}) {
  const s = useSettingsForm()
  return (
    <Field label={<Label k={k}>{label}</Label>} hint={hint} className={className}>
      {id => <Input id={id} mono={mono} value={s.form[k] ?? ''} placeholder={placeholder} onChange={e => s.set(k, e.target.value)} />}
    </Field>
  )
}

export function SecretField({ k, label, hint, placeholder, className, extra }: {
  k: string; label: string; hint?: ReactNode; placeholder?: string; className?: string; extra?: ReactNode
}) {
  const s = useSettingsForm()
  return (
    <Field label={<Label k={k}>{label}</Label>} hint={hint} className={className}>
      {id => (
        <div className="flex gap-2">
          <div className="min-w-0 flex-1"><SecretInput id={id} value={s.form[k] ?? ''} saved={s.base[k] === '***'} placeholder={placeholder} onChange={v => s.set(k, v)} /></div>
          {extra}
        </div>
      )}
    </Field>
  )
}

export function NumberField({ k, label, hint, unit, className }: { k: string; label: string; hint?: ReactNode; unit?: '秒' | '美元' | '行'; className?: string }) {
  const s = useSettingsForm()
  const v = s.form[k] ?? ''
  const err = s.errors[k]
  // 秒数顺带换算成好读的时长
  const human = unit === '秒' && !err && Number(v) >= 60 ? t('即 {d}', { d: humanSeconds(Number(v)) }) : ''
  return (
    <Field label={<Label k={k}>{label}</Label>} error={err} hint={human && hint ? tr('{a}。{b}', { a: human, b: hint }) : human || hint || undefined} className={className}>
      {id => (
        <div className="relative">
          <Input id={id} inputMode="decimal" value={v} aria-invalid={!!err} onChange={e => s.set(k, e.target.value.trim())} className={cn('tabular-nums', unit && 'pr-12')} />
          {unit && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-fg-3">{t(unit)}</span>}
        </div>
      )}
    </Field>
  )
}

export function SelectField({ k, label, hint, options, className, fallback = '' }: {
  k: string; label: string; hint?: ReactNode; options: { value: string; label: string; hint?: string }[]; className?: string; fallback?: string
}) {
  const s = useSettingsForm()
  return (
    <Field label={<Label k={k}>{label}</Label>} hint={hint} className={className}>
      {id => <FormSelect id={id} value={s.form[k] || fallback} onChange={v => s.set(k, v)} options={options} />}
    </Field>
  )
}

export function TextareaField({ k, label, hint }: { k: string; label: string; hint?: ReactNode }) {
  const s = useSettingsForm()
  return <Field label={<Label k={k}>{label}</Label>} hint={hint}>{id => <Textarea id={id} value={s.form[k] ?? ''} onChange={e => s.set(k, e.target.value)} />}</Field>
}

// 开关一行：左边标题和说明，右边开关。值默认是 '1' / '0'
export function SwitchRow({ k, title, description, children, fallback = '1', values = ['1', '0'] }: {
  k: string; title: string; description?: ReactNode; children?: ReactNode; fallback?: string; values?: [on: string, off: string]
}) {
  const s = useSettingsForm()
  const id = useId()
  const on = (s.form[k] || fallback) === values[0]
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="cursor-pointer text-[13px] font-medium text-fg"><Label k={k}>{title}</Label></label>
          {description && <p className="mt-1 mb-0 text-xs leading-relaxed text-fg-3">{description}</p>}
        </div>
        <Switch id={id} checked={on} onCheckedChange={v => s.set(k, values[v ? 0 : 1])} />
      </div>
      {on && children}
    </div>
  )
}

// 设置分节里的一块：标题 + 说明 + 内容
export function Block({ title, description, extra, children, className }: {
  title?: ReactNode; description?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section className={cn('rounded-xl border border-line bg-surface p-5 sm:p-6', className)}>
      {(title || extra) && (
        <div className="mb-4 flex flex-wrap items-start gap-3">
          {/* 文字至少占 240px：窄屏上右边的状态或按钮换到下一行，不把说明挤成一条 */}
          <div className="min-w-0 flex-[1_1_240px]">
            {title && <h3 className="m-0 text-sm font-semibold">{title}</h3>}
            {description && <p className="mt-1 mb-0 text-xs leading-relaxed text-fg-3">{description}</p>}
          </div>
          {extra}
        </div>
      )}
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  )
}

export const EFFORT_OPTIONS = (first: string) => [
  { value: '', label: first },
  ...['low', 'medium', 'high', 'xhigh', 'max'].map(v => ({ value: v, label: v }))
]
