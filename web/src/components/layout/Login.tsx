import { useState, type FormEvent } from 'react'
import { post } from '@/api'
import { errorText } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { Logo } from './Logo'
import { PrefsMenu } from './PrefsMenu'

export function Login({ onOk }: { onOk: () => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await post('/api/login', { password })
      onOk()
    } catch (e) {
      setErr(errorText(e, t('登录失败')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4 max-md:pb-[12dvh]">
      <PrefsMenu side="bottom" className="absolute top-4 right-4 p-1.5 max-md:top-2 max-md:right-2 max-md:gap-2 max-md:p-3 max-md:[&_svg]:size-[18px]" />
      <form onSubmit={submit} className="w-full max-w-[360px] rounded-2xl border border-line bg-surface p-7 max-md:p-6">
        <Logo className="size-9 rounded-xl" />
        <h1 className="mt-5 mb-1 text-xl font-semibold">{t('登录 healloop')}</h1>
        <p className="m-0 text-[13px] text-fg-2">{t('管理密码在数据目录的 config.json 里，首次启动时也会打印在终端。')}</p>
        <label htmlFor="password" className="mt-6 mb-1.5 block text-xs text-fg-2">{t('管理密码')}</label>
        <input
          id="password" type="password" value={password} autoFocus autoComplete="current-password"
          onChange={e => setPassword(e.target.value)}
          className="h-10 w-full rounded-lg border border-line-strong bg-bg px-3 text-sm outline-none focus:border-accent focus:ring-3 focus:ring-accent/25" />
        {err && <div className="mt-2 text-xs text-bad" role="alert">{err}</div>}
        <Button type="submit" variant="primary" className="mt-5 h-10 w-full" disabled={busy || !password}>
          {busy ? t('登录中…') : t('登录')}
        </Button>
      </form>
    </div>
  )
}
