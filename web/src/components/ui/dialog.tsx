import type { ReactNode } from 'react'
import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

// 通用对话框：标题 + 可滚动的内容 + 固定在底部的按钮
export function Dialog({ open, onOpenChange, title, description, footer, size = 'md', children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg'
  children: ReactNode
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-scrim backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content
          className={cn('fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line-strong bg-surface shadow-2xl shadow-shade outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            size === 'lg' ? 'max-w-3xl' : 'max-w-lg')}>
          <div className="flex items-start gap-3 border-b border-line px-6 pt-5 pb-4 max-md:px-5 max-md:pt-4">
            <div className="min-w-0 flex-1">
              <D.Title className="m-0 text-base font-semibold">{title}</D.Title>
              {description
                ? <D.Description className="mt-1 mb-0 text-[13px] leading-relaxed text-fg-2">{description}</D.Description>
                : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <D.Close className="-mt-1 -mr-2 grid size-8 place-items-center rounded-lg text-fg-3 hover:bg-surface-2 hover:text-fg max-md:size-10" aria-label={t('关闭')}><X className="size-4" /></D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 max-md:px-5 max-md:py-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4 max-md:px-5 max-md:py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
