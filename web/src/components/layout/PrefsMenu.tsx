import { Check, Languages, Monitor, Moon, Sun } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { lang, setLang, t, type Lang } from '@/i18n'
import { setThemePref, useTheme, type ThemePref } from '@/lib/theme'
import { cn } from '@/lib/utils'

// 语言名用各自的文字写，不翻译：看不懂当前语言的人也认得出自己的
const LANGS: [Lang, string][] = [['zh', '中文'], ['en', 'English']]

export function PrefsMenu({ className, side = 'top' }: { className?: string; side?: 'top' | 'bottom' }) {
  const { pref, theme } = useTheme()
  const themes: [ThemePref, string, typeof Sun][] = [
    ['system', t('跟随系统'), Monitor],
    ['light', t('浅色'), Sun],
    ['dark', t('深色'), Moon],
  ]
  const Icon = theme === 'light' ? Sun : Moon
  const label = 'text-[11px] px-2.5 pt-1.5 pb-1 text-fg-3'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('外观与语言')} title={t('外观与语言')}
        className={cn('flex items-center gap-1 rounded text-fg-2 outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-fg', className)}>
        <Icon className="size-3.5" /><Languages className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={side === 'top' ? 'start' : 'end'} side={side}>
        <div className={label}>{t('主题')}</div>
        {themes.map(([v, name, I]) => (
          <DropdownMenuItem key={v} onSelect={() => setThemePref(v)}>
            <I />{name}{pref === v && <Check className="ml-auto !text-accent-fg" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className={label}>{t('语言')}</div>
        {LANGS.map(([v, name]) => (
          <DropdownMenuItem key={v} onSelect={() => setLang(v)} lang={v === 'zh' ? 'zh-CN' : 'en'}>
            <Languages />{name}{lang === v && <Check className="ml-auto !text-accent-fg" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
