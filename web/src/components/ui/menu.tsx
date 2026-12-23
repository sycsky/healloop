import type { ComponentProps } from 'react'
import { DropdownMenu as Menu, AlertDialog as Alert, Select as SelectPrimitive } from 'radix-ui'
import { Check, ChevronDown } from 'lucide-react'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'
import { Button } from './button'

const popover = 'z-50 min-w-44 overflow-hidden rounded-xl border border-line-strong bg-surface-2 p-1 text-[13px] text-fg shadow-2xl shadow-shade data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0'
const item = 'flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 max-md:py-2.5 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-3 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-2'

// 下拉菜单
export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger

export function DropdownMenuContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof Menu.Content>) {
  return <Menu.Portal><Menu.Content sideOffset={sideOffset} className={cn(popover, className)} {...props} /></Menu.Portal>
}

export function DropdownMenuItem({ className, danger, ...props }: ComponentProps<typeof Menu.Item> & { danger?: boolean }) {
  return <Menu.Item className={cn(item, danger && 'text-bad [&_svg]:text-bad data-[highlighted]:bg-bad/10', className)} {...props} />
}

export function DropdownMenuSeparator() {
  return <Menu.Separator className="-mx-1 my-1 h-px bg-line-strong" />
}

// 确认对话框：删除、停机这类要再确认一次的操作
export function ConfirmDialog({ open, onOpenChange, title, description, confirmText, danger, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmText: string
  danger?: boolean
  onConfirm: () => void
}) {
  return (
    <Alert.Root open={open} onOpenChange={onOpenChange}>
      <Alert.Portal>
        <Alert.Overlay className="fixed inset-0 z-50 bg-scrim backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Alert.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-32px)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line-strong bg-surface p-6 shadow-2xl shadow-shade data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <Alert.Title className="m-0 text-base font-semibold">{title}</Alert.Title>
          <Alert.Description className="mt-2 mb-0 text-[13px] leading-relaxed text-fg-2">{description}</Alert.Description>
          <div className="mt-6 flex justify-end gap-2">
            <Alert.Cancel asChild><Button>{t('取消')}</Button></Alert.Cancel>
            <Alert.Action asChild>
              <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmText}</Button>
            </Alert.Action>
          </div>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  )
}

// 下拉选择。Radix 的选项不能用空串当值，「全部」用 ALL 代替
export const ALL = '__all__'

export function Select({ label, value, onChange, options, className }: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
}) {
  const current = options.find(o => o.value === value)
  return (
    <SelectPrimitive.Root value={value || ALL} onValueChange={v => onChange(v === ALL ? '' : v)}>
      <SelectPrimitive.Trigger
        aria-label={label}
        className={cn('inline-flex h-9 max-md:h-10 max-w-64 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] text-fg-2 outline-none hover:border-line-strong data-[state=open]:border-line-strong', className)}>
        <span>{label}</span>
        <span className="truncate text-fg"><SelectPrimitive.Value>{current?.label ?? t('全部')}</SelectPrimitive.Value></span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={6} className={cn(popover, 'max-h-80')}>
          <SelectPrimitive.Viewport>
            {[{ value: ALL, label: t('全部') }, ...options].map(o => (
              <SelectPrimitive.Item key={o.value} value={o.value} className={cn(item, 'pr-8 relative')}>
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2"><Check /></SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
