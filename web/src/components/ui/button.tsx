import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Slot } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'border-fg bg-fg text-bg hover:bg-fg/85',
        secondary: 'border-line-strong bg-surface-2 text-fg hover:border-line-hover hover:bg-surface-3',
        ghost: 'border-transparent bg-transparent text-fg-2 hover:bg-surface-2 hover:text-fg',
        danger: 'border-line-strong bg-surface-2 text-bad hover:border-bad/40 hover:bg-bad/10'
      },
      size: {
        // 手机上都高一档，好点
        sm: 'h-8 px-2.5 max-md:h-9',
        md: 'h-9 px-3.5 max-md:h-10',
        icon: 'size-9 max-md:size-10',
        'icon-sm': 'size-8 max-md:size-9'
      }
    },
    defaultVariants: { variant: 'secondary', size: 'md' }
  }
)

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, type, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : 'button'
    return <Comp ref={ref} type={asChild ? undefined : (type ?? 'button')} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  }
)
Button.displayName = 'Button'
