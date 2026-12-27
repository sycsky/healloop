import { forwardRef, useId, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { RadioGroup, Select as SelectPrimitive, Switch as SwitchPrimitive } from 'radix-ui'
import { Check, ChevronDown, Copy, Eye, EyeOff, X } from 'lucide-react'
import { toast } from 'sonner'
import { t } from '@/i18n'
import { cn, copyText } from '@/lib/utils'
import { Button } from './button'
import { ConfirmDialog } from './menu'

export const inputClass = 'w-full rounded-lg border border-line bg-bg px-3 text-[13px] text-fg outline-none transition-colors placeholder:text-fg-3 hover:border-line-strong focus:border-accent focus:ring-3 focus:ring-accent/25 disabled:opacity-60 aria-[invalid=true]:border-bad/60'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { mono?: boolean }>(
  ({ className, mono, ...props }, ref) => <input ref={ref} className={cn(inputClass, 'h-9 max-md:h-10', mono && 'font-mono text-xs', className)} {...props} />
)
Input.displayName = 'Input'

// 手机上字大、行短，写死的行数装不下，按内容撑高
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { mono?: boolean }>(
  ({ className, mono, ...props }, ref) => <textarea ref={ref} className={cn(inputClass, 'min-h-20 py-2 leading-relaxed max-md:field-sizing-content max-md:max-h-[45dvh]', mono && 'font-mono text-xs', className)} {...props} />
)
Textarea.displayName = 'Textarea'

// 登录、设置和修改管理密码用：右边的眼睛切换显示
export function PasswordInput({ id, value, onChange, autoComplete, autoFocus }: {
  id?: string; value: string; onChange: (v: string) => void; autoComplete: 'current-password' | 'new-password'; autoFocus?: boolean
}) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <Input id={id} type={shown ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)}
        autoComplete={autoComplete} autoFocus={autoFocus} spellCheck={false} autoCapitalize="off" className="h-10 pr-10" />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? t('隐藏密码') : t('显示密码')}
        className="absolute inset-y-0 right-0 grid w-10 cursor-pointer place-items-center rounded-r-lg border-0 bg-transparent text-fg-3 outline-none hover:text-fg focus-visible:text-fg focus-visible:ring-3 focus-visible:ring-accent/40 [&_svg]:size-4">
        {shown ? <EyeOff /> : <Eye />}
      </button>
    </div>
  )
}

// 标签 + 控件 + 说明/错误。children 是函数时把生成的 id 交给控件，标签点击能聚焦
export function Field({ label, hint, error, className, children }: {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  className?: string
  children: ReactNode | ((id: string) => ReactNode)
}) {
  const id = useId()
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-fg">{label}</label>
      {typeof children === 'function' ? children(id) : children}
      {error ? <p className="m-0 text-xs text-bad" role="alert">{error}</p> : hint ? <p className="m-0 text-xs leading-relaxed text-fg-3">{hint}</p> : null}
    </div>
  )
}

export function Switch({ checked, onCheckedChange, label, id, disabled }: {
  checked: boolean; onCheckedChange: (v: boolean) => void; label?: string; id?: string; disabled?: boolean
}) {
  return (
    <SwitchPrimitive.Root id={id} checked={checked} onCheckedChange={onCheckedChange} aria-label={label} disabled={disabled}
      // 点按区域向四周多留一圈，手机上好点
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-line-strong bg-surface-3 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-accent/40 disabled:opacity-50 data-[state=checked]:border-accent data-[state=checked]:bg-accent after:absolute after:-inset-2.5">
      <SwitchPrimitive.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-fg-2 shadow transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-white" />
    </SwitchPrimitive.Root>
  )
}

// 表单里的下拉选择（筛选栏用 menu.tsx 的 Select）。Radix 的选项不能用空串，空值用 NONE 代替
const NONE = '__none__'
export function FormSelect({ id, value, onChange, options, placeholder }: {
  id?: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string; hint?: string }[]
  placeholder?: string
}) {
  return (
    <SelectPrimitive.Root value={value || NONE} onValueChange={v => onChange(v === NONE ? '' : v)}>
      <SelectPrimitive.Trigger id={id}
        className={cn(inputClass, 'flex h-9 items-center justify-between gap-2 text-left data-[state=open]:border-accent max-md:h-10')}>
        <span className="truncate"><SelectPrimitive.Value placeholder={placeholder} /></span>
        <ChevronDown className="size-3.5 shrink-0 text-fg-3" aria-hidden />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={6}
          className="z-50 max-h-80 min-w-(--radix-select-trigger-width) overflow-hidden rounded-xl border border-line-strong bg-surface-2 p-1 text-[13px] shadow-2xl shadow-shade">
          <SelectPrimitive.Viewport>
            {options.map(o => (
              <SelectPrimitive.Item key={o.value || NONE} value={o.value || NONE}
                className="relative flex cursor-pointer flex-col rounded-md py-1.5 pr-8 pl-2.5 outline-none select-none data-[highlighted]:bg-surface-3 max-md:py-2.5">
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                {o.hint && <span className="text-xs text-fg-3">{o.hint}</span>}
                <SelectPrimitive.ItemIndicator className="absolute top-2 right-2 max-md:top-3"><Check className="size-4 text-fg-2" /></SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

// 一组大选项卡片，单选。适合每个选项都要一句话解释的场合（提交策略、平台类型）
export function RadioCards<T extends string>({ value, onChange, options, label, className }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; title: ReactNode; description?: ReactNode; icon?: ReactNode; tone?: 'bad' }[]
  label: string
  className?: string
}) {
  return (
    <RadioGroup.Root value={value} onValueChange={v => onChange(v as T)} aria-label={label} className={cn('grid gap-2.5', className)}>
      {options.map(o => (
        <RadioGroup.Item key={o.value} value={o.value}
          className={cn('group flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-bg p-3.5 text-left transition-colors outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-accent/40 data-[state=checked]:border-accent data-[state=checked]:bg-accent/[0.06]',
            o.tone === 'bad' && 'data-[state=checked]:border-bad/70 data-[state=checked]:bg-bad/[0.06]')}>
          {o.icon && <span className="mt-0.5 text-fg-2 group-data-[state=checked]:text-fg [&_svg]:size-[18px]">{o.icon}</span>}
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-fg">{o.title}</span>
            {o.description && <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">{o.description}</span>}
          </span>
          <span className={cn('mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-line-strong group-data-[state=checked]:border-accent',
            o.tone === 'bad' && 'group-data-[state=checked]:border-bad')}>
            <RadioGroup.Indicator className={cn('size-2 rounded-full bg-accent', o.tone === 'bad' && 'bg-bad')} />
          </span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}

// 多个短值（服务名、路径）：回车或逗号加一个，退格删最后一个，粘贴逗号分隔的一串也行
export function TagInput({ id, value, onChange, placeholder, mono }: {
  id?: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string; mono?: boolean
}) {
  const [draft, setDraft] = useState('')
  const add = (text: string) => {
    const parts = text.split(/[,，\n]/).map(s => s.trim()).filter(Boolean).filter(s => !value.includes(s))
    if (parts.length) onChange([...value, ...parts])
    setDraft('')
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) { e.preventDefault(); add(draft) }
    else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
  }
  return (
    <div className={cn(inputClass, 'flex min-h-9 max-md:min-h-10 flex-wrap items-center gap-1.5 px-1.5 py-1.5 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/25')}>
      {value.map(v => (
        <span key={v} className={cn('inline-flex h-6 items-center gap-1 rounded-md bg-surface-3 pr-1 pl-2 text-xs text-fg', mono && 'font-mono')}>
          {v}
          <button type="button" aria-label={t('移除 {v}', { v })} onClick={() => onChange(value.filter(x => x !== v))}
            className="relative grid size-4 place-items-center rounded text-fg-3 after:absolute after:-inset-1.5 hover:bg-surface-2 hover:text-fg"><X className="size-3" /></button>
        </span>
      ))}
      <input id={id} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={onKey} onBlur={() => draft.trim() && add(draft)}
        onPaste={e => { const text = e.clipboardData.getData('text'); if (/[,，\n]/.test(text)) { e.preventDefault(); add(text) } }}
        placeholder={value.length ? '' : placeholder}
        className={cn('h-6 min-w-24 flex-1 bg-transparent px-1.5 text-[13px] outline-none placeholder:text-fg-3', mono && 'font-mono text-xs')} />
    </div>
  )
}

export function useCopy() {
  const [copied, setCopied] = useState('')
  const copy = async (text: string, key = text) => {
    if (await copyText(text)) {
      setCopied(key)
      setTimeout(() => setCopied(c => c === key ? '' : c), 1500)
    } else toast.error(t('复制失败，请手动选中复制'))
  }
  return { copied, copy }
}

// 只读的一行值 + 复制按钮（接入地址、令牌）
export function CopyField({ value, label, id }: { value: string; label: string; id?: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="flex min-w-0 gap-2">
      <input id={id} readOnly value={value} aria-label={label} onFocus={e => e.currentTarget.select()}
        className={cn(inputClass, 'h-9 min-w-0 flex-1 font-mono text-xs text-fg-2 max-md:h-10')} />
      <Button onClick={() => copy(value)} aria-label={t('复制{label}', { label })}>
        {copied === value ? <Check className="text-ok" /> : <Copy />}{copied === value ? t('已复制') : t('复制')}
      </Button>
    </div>
  )
}

// 代码块：右上角复制
export function CodeBlock({ code, label = t('代码') }: { code: string; label?: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="group relative">
      <pre className="m-0 max-h-96 overflow-auto rounded-lg border border-line bg-bg p-3.5 pr-20 font-mono text-xs leading-relaxed text-fg-soft">{code}</pre>
      <Button size="sm" variant="ghost" onClick={() => copy(code)} aria-label={t('复制{label}', { label })}
        className="absolute top-2 right-2 h-7 bg-surface-2/80 px-2 text-xs backdrop-blur max-md:h-8">
        {copied === code ? <Check className="text-ok" /> : <Copy />}{copied === code ? t('已复制') : t('复制')}
      </Button>
    </div>
  )
}

// 有没保存的修改时从底部浮起，停在「问 AI」上面；离开页面前确认，免得改了一半丢掉。
// 只拦换页面：同一页里切标签只改查询参数，表单状态要放在页面这一层，切标签不丢
export function SaveBar({ dirty, saving, onSave, onReset, error }: {
  dirty: boolean; saving?: boolean; onSave: () => void; onReset: () => void; error?: string
}) {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => dirty && current.pathname !== next.pathname,
    enableBeforeUnload: () => dirty,
    withResolver: true
  })
  return (
    <>
      <div aria-hidden={!dirty}
        className={cn('pointer-events-none sticky bottom-[calc(var(--tabbar)+var(--dock)+16px)] z-20 mt-2 flex justify-center transition-all duration-200',
          dirty ? 'translate-y-0 opacity-100' : 'invisible translate-y-3 opacity-0')}>
        <div role="region" aria-label={t('未保存的修改')}
          className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-surface-2/95 py-2.5 pr-2.5 pl-4 shadow-2xl shadow-shade backdrop-blur">
          <span className="min-w-0 flex-1 text-[13px]">
            {error ? <span className="text-bad">{error}</span> : <span className="text-fg-2">{t('有修改还没保存')}</span>}
          </span>
          <Button variant="ghost" size="sm" onClick={onReset} disabled={saving}>{t('撤销@@discard')}</Button>
          <Button variant="primary" size="sm" onClick={onSave} disabled={saving}>{saving ? t('保存中…') : t('保存修改')}</Button>
        </div>
      </div>
      <ConfirmDialog open={blocker.status === 'blocked'} onOpenChange={o => { if (!o) blocker.reset?.() }}
        title={t('有修改还没保存')} description={t('离开后这些修改会丢掉。')} confirmText={t('不保存，离开')} danger
        onConfirm={() => blocker.proceed?.()} />
    </>
  )
}

// 已保存的密钥接口里显示为 ***：输入框留空表示不改，输入新值替换，「清除」改为空
export function SecretInput({ id, value, onChange, saved, placeholder }: {
  id?: string; value: string; onChange: (v: string) => void; saved: boolean; placeholder?: string
}) {
  const cleared = saved && value === ''
  return (
    <div className="flex gap-2">
      <Input id={id} type="password" autoComplete="new-password" className="min-w-0 flex-1"
        value={value === '***' ? '' : value}
        onChange={e => onChange(e.target.value || (saved ? '***' : ''))}
        placeholder={value === '***' ? t('已保存。输入新值可替换') : cleared ? t('保存后会清除') : placeholder} />
      {saved && value === '***' && <Button variant="ghost" onClick={() => onChange('')}>{t('清除')}</Button>}
      {cleared && <Button variant="ghost" onClick={() => onChange('***')}>{t('撤销清除')}</Button>}
    </div>
  )
}
