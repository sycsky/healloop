import { Field, Input, Switch } from '@/components/ui/form'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

// GitHub Issues 日志源的选项，存在日志源的 mapping 里（和后端 sources.ts 的 issueOptions 一致）

export type IssueType = 'bug' | 'feature' | 'other'
export interface IssueOptions { label: string; approval: boolean; types: IssueType[] }

export const ISSUE_TYPES: { value: IssueType; label: string; hint: string }[] = [
  { value: 'bug', label: t('缺陷'), hint: t('现有功能出错，按报错修复') },
  { value: 'feature', label: t('功能需求'), hint: t('新功能或改进，按需求实现，总是开 PR') },
  { value: 'other', label: t('其他'), hint: t('文档、重构等，按需求实现，总是开 PR') }
]

export const ISSUE_DEFAULTS: IssueOptions = { label: '', approval: true, types: ['bug'] }

export function issueOptions(mapping: Record<string, string> | undefined): IssueOptions {
  const m = mapping ?? {}
  const types = (m.types ?? ISSUE_DEFAULTS.types.join(',')).split(',').map(s => s.trim())
    .filter((s): s is IssueType => ISSUE_TYPES.some(x => x.value === s))
  return { label: (m.label ?? '').trim(), approval: m.approval !== '0', types }
}

export const issueMapping = (o: IssueOptions): Record<string, string> =>
  ({ label: o.label.trim(), approval: o.approval ? '1' : '0', types: o.types.join(',') })

export function IssueOptionsFields({ value, onChange }: { value: IssueOptions; onChange: (v: IssueOptions) => void }) {
  const set = (p: Partial<IssueOptions>) => onChange({ ...value, ...p })
  const toggle = (type: IssueType) => set({
    types: value.types.includes(type) ? value.types.filter(x => x !== type) : ISSUE_TYPES.map(x => x.value).filter(x => x === type || value.types.includes(x))
  })
  const open = !value.label.trim() && !value.approval
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('触发标签')} hint={value.label.trim()
        ? t('只处理打了这个标签的 Issue。打标签要有仓库的 triage 权限，相当于维护者先点了头。别在 Issue 模板里自动加这个标签，否则谁都能触发。')
        : t('留空：所有新建的 Issue 都会进来。')}>
        {id => <Input id={id} mono value={value.label} onChange={e => set({ label: e.target.value })} placeholder={t('留空则处理所有新 Issue')} />}
      </Field>
      <div className="flex flex-col gap-1.5">
        <label className="flex items-center gap-3 text-[13px]">
          <Switch checked={value.approval} onCheckedChange={approval => set({ approval })} label={t('先经人工审批')} />
          <span className="font-medium text-fg">{t('先经人工审批')}</span>
        </label>
        <p className="m-0 text-xs leading-relaxed text-fg-3">
          {value.approval
            ? t('Issue 进来后先停在「待审批」，你在 healloop 或群消息里批准后才分诊和修复；不批准就跳过。')
            : t('Issue 进来就直接分诊和修复。')}
        </p>
        {open && <p className="m-0 text-xs leading-relaxed text-warn" role="alert">{t('没有触发标签、也不审批时，任何人提的 Issue 都会直接交给 AI 改代码。公开仓库不建议这样设置。')}</p>}
      </div>
      <div className="flex flex-col gap-1.5" role="group" aria-labelledby="issue-types-label">
        <span id="issue-types-label" className="text-[13px] font-medium text-fg">{t('哪些类型进入修复流程')}</span>
        <div className="flex flex-wrap gap-2">
          {ISSUE_TYPES.map(x => {
            const on = value.types.includes(x.value)
            return (
              <button key={x.value} type="button" aria-pressed={on} onClick={() => toggle(x.value)}
                className={cn('flex min-w-40 flex-1 flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors',
                  on ? 'border-accent bg-accent/[0.08]' : 'border-line hover:border-line-strong')}>
                <span className={cn('text-[13px] font-medium', on ? 'text-accent-fg' : 'text-fg')}>{x.label}</span>
                <span className="text-xs text-fg-3">{x.hint}</span>
              </button>
            )
          })}
        </div>
        <p className="m-0 text-xs leading-relaxed text-fg-3">
          {value.types.length
            ? t('类型先看 Issue 类型和标签（bug、enhancement、documentation 等），看不出来时由分诊的 AI 判断。其他类型的 Issue 不建事件，或在分诊时跳过并留言说明。')
            : t('一个都没选时，所有 Issue 都会被跳过。')}
        </p>
      </div>
    </div>
  )
}
