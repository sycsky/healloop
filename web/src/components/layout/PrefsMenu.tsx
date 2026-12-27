import { Check, CircleUserRound, Languages, LogOut, Monitor, Moon, Sun } from 'lucide-react'
import { post } from '@/api'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { htmlLang, langPref, LANGS, setLang, t } from '@/i18n'
import { setThemePref, useTheme, type ThemePref } from '@/lib/theme'
import { cn } from '@/lib/utils'

export const logout = async () => {
  await post('/api/logout').catch(() => {})
  window.dispatchEvent(new Event('ad-unauthorized'))
}

// account：手机顶栏上的个人菜单，多一项退出登录
export function PrefsMenu({ className, side = 'top', account }: { className?: string; side?: 'top' | 'bottom'; account?: boolean }) {
  const { pref, theme } = useTheme()
  const themes: [ThemePref, string, typeof Sun][] = [
    ['system', t('跟随系统'), Monitor],
    ['light', t('浅色'), Sun],
    ['dark', t('深色'), Moon],
  ]
  const Icon = theme === 'light' ? Sun : Moon
  const label = 'text-[11px] px-2.5 pt-1.5 pb-1 text-fg-3'
  const name = account ? t('外观、语言和退出登录') : t('外观与语言')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={name} title={name}
        className={cn('flex items-center gap-1 rounded text-fg-2 outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-fg', className)}>
        {account ? <CircleUserRound /> : <><Icon className="size-3.5" /><Languages className="size-3.5" /></>}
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
        <DropdownMenuItem onSelect={() => setLang('auto')}>
          <Monitor />{t('跟随浏览器')}{langPref === 'auto' && <Check className="ml-auto !text-accent-fg" />}
        </DropdownMenuItem>
        {LANGS.map(({ id, name }) => (
          <DropdownMenuItem key={id} onSelect={() => setLang(id)} lang={htmlLang(id)}>
            <Languages />{name}{langPref === id && <Check className="ml-auto !text-accent-fg" />}
          </DropdownMenuItem>
        ))}
        {account && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => void logout()}><LogOut />{t('退出登录')}</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
