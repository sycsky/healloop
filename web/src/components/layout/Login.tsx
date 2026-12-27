import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { get, post, type AuthInfo } from '@/api'
import { errorText } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/card'
import { Field, Input, PasswordInput } from '@/components/ui/form'
import { t, tr } from '@/i18n'
import { Logo } from './Logo'
import { PrefsMenu } from './PrefsMenu'

export const MIN_PASSWORD = 8

function Shell({ title, description, onSubmit, children }: { title: string; description: ReactNode; onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4 max-md:pb-[12dvh]">
      <PrefsMenu side="bottom" className="absolute top-4 right-4 p-1.5 max-md:top-2 max-md:right-2 max-md:gap-2 max-md:p-3 max-md:[&_svg]:size-[18px]" />
      <form onSubmit={onSubmit} className="flex w-full max-w-[360px] flex-col rounded-2xl border border-line bg-surface p-7 max-md:p-6">
        <Logo className="size-9 rounded-xl" />
        <h1 className="mt-5 mb-1 text-xl font-semibold">{title}</h1>
        <p className="m-0 text-[13px] leading-relaxed text-fg-2">{description}</p>
        <div className="mt-6 flex flex-col gap-4">{children}</div>
      </form>
    </div>
  )
}

function SignIn({ command, initialError, onOk }: { command: string; initialError: string; onOk: () => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState(initialError)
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
    <Shell title={t('登录 healloop')} onSubmit={submit}
      description={tr('忘了密码？在运行 healloop 的机器上执行 {command} 重新设置。', { command: <Code>{command}</Code> })}>
      <Field label={t('管理密码')} error={err}>
        {id => <PasswordInput id={id} value={password} onChange={setPassword} autoFocus autoComplete="current-password" />}
      </Field>
      <Button type="submit" variant="primary" className="h-10 w-full" disabled={busy || !password}>
        {busy ? t('登录中…') : t('登录')}
      </Button>
    </Shell>
  )
}

// 粘贴整个链接也行，从里面取出设置码
const tokenIn = (text: string) => text.match(/[?&]token=([\w-]+)/)?.[1] ?? text.trim()

// 第一次使用：凭终端里打印的链接设管理密码
function Setup({ onOk, onTaken }: { onOk: () => void; onTaken: (message: string) => void }) {
  const [fromLink] = useState(() => location.hash.startsWith('#/setup') ? new URLSearchParams(location.hash.split('?')[1]).get('token') ?? '' : '')
  const [code, setCode] = useState('')
  // 链接里的设置码不对时，让人自己粘贴
  const [manual, setManual] = useState(!fromLink)
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const token = manual ? tokenIn(code) : fromLink
  const short = password.length < MIN_PASSWORD

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await post('/api/setup', { token, password })
      onOk()
    } catch (e) {
      const message = errorText(e, t('设置失败'))
      // 可能刚在别处设好了
      const auth = await get<AuthInfo>('/api/auth').catch(() => null)
      if (auth && !auth.setup) return onTaken(message)
      setErr(message)
      setManual(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title={t('设置管理密码')} onSubmit={submit} description={t('第一次使用，先设一个管理密码，以后用它登录。')}>
      {manual && (
        <Field label={t('设置码')} hint={t('启动 healloop 时，终端或日志里会打印一个链接，整个粘贴过来就行。')}>
          {id => <Input id={id} mono value={code} autoFocus={!fromLink} autoComplete="off" spellCheck={false} onChange={e => setCode(e.target.value)} className="h-10" />}
        </Field>
      )}
      <Field label={t('新密码')} hint={t('至少 {n} 位。healloop 能在服务器上执行命令，请用别处没用过的强密码。', { n: MIN_PASSWORD })}>
        {id => <PasswordInput id={id} value={password} onChange={setPassword} autoFocus={!!fromLink} autoComplete="new-password" />}
      </Field>
      {err && <div className="text-xs text-bad" role="alert">{err}</div>}
      <Button type="submit" variant="primary" className="h-10 w-full" disabled={busy || short || !token}>
        {busy ? t('设置中…') : t('设好并进入')}
      </Button>
    </Shell>
  )
}

export function Login({ onOk }: { onOk: () => void }) {
  const [auth, setAuth] = useState<AuthInfo | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    get<AuthInfo>('/api/auth').then(setAuth).catch(() => setAuth({ setup: false, container: false }))
  }, [])

  if (!auth) {
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy>
        <Logo className="size-9 rounded-xl motion-safe:animate-pulse" />
      </div>
    )
  }
  if (auth.setup) return <Setup onOk={onOk} onTaken={m => { setError(m); setAuth({ ...auth, setup: false }) }} />
  return <SignIn command={auth.container ? 'docker exec -it healloop healloop --password' : 'healloop --password'} initialError={error} onOk={onOk} />
}
