import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ExternalLink } from 'lucide-react'
import { post, type ClaudeAuth, type ClaudeAuthInfo } from '@/api'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { CopyField, Field, Input, RadioCards } from '@/components/ui/form'
import { t, tr } from '@/i18n'
import { useClaudeAuth } from '@/lib/queries'
import { cn, errorText } from '@/lib/utils'

function describe(a: ClaudeAuth): string {
  const who = a.email || (a.method === 'claude.ai' ? t('Claude 账号') : a.method)
  const plan = a.plan ? t('（{plan}）', { plan: a.plan }) : ''
  const until = a.expiresAt ? t(' · 有效期至 {date}', { date: a.expiresAt.slice(0, 10) }) : ''
  return t('已登录 {who}', { who }) + plan + until
}

// 账号状态：一句话 + 要不要登录
export function claudeAccountState(info: ClaudeAuthInfo | undefined, failed: boolean): { text: string; tone: 'ok' | 'bad' | 'muted'; action: string } {
  if (!info) return { text: failed ? t('读取失败') : t('检测中…'), tone: 'muted', action: '' }
  if (!info.auth) return { text: t('读不到登录状态（claude 没装，或版本太旧不支持网页登录）'), tone: 'muted', action: '' }
  if (info.auth.envCredential) {
    return info.authError
      ? { text: t('用的是环境变量 {env} 里的凭据，调用失败：{error}', { env: info.auth.envCredential, error: info.authError }), tone: 'bad', action: '' }
      : { text: t('用的是环境变量 {env} 里的凭据', { env: info.auth.envCredential }), tone: 'ok', action: '' }
  }
  if (info.authError) return { text: t('登录已失效：{error}', { error: info.authError }), tone: 'bad', action: t('重新登录') }
  if (!info.auth.loggedIn) return { text: t('没有登录，修复会失败'), tone: 'bad', action: t('登录') }
  return { text: describe(info.auth), tone: 'ok', action: t('重新登录') }
}

// 一行账号状态 + 登录按钮：设置页和概览的系统卡片共用
export function ClaudeAccountStatus() {
  const q = useClaudeAuth()
  const [open, setOpen] = useState(false)
  const s = claudeAccountState(q.data, q.isError)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
      <span className={cn('min-w-0', s.tone === 'bad' ? 'text-bad' : s.tone === 'ok' ? 'text-fg' : 'text-fg-3')}>{s.text}</span>
      {s.action && <Button size="sm" variant={s.tone === 'bad' ? 'primary' : 'secondary'} className="h-7 max-md:h-8" onClick={() => setOpen(true)}>{s.action}</Button>}
      {open && q.data?.auth && <LoginDialog configDir={q.data.auth.configDir} onClose={() => setOpen(false)} />}
    </div>
  )
}

function LoginDialog({ configDir, onClose }: { configDir: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [method, setMethod] = useState<'claudeai' | 'console'>('claudeai')
  const [url, setUrl] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<ClaudeAuth | null>(null)

  const getLink = async () => {
    setBusy(true); setError(''); setCode('')
    try { setUrl((await post<{ url: string }>('/api/claude/login', { method })).url) }
    catch (e) { setError(errorText(e, t('获取登录链接失败'))) }
    finally { setBusy(false) }
  }
  const submit = async () => {
    setBusy(true); setError('')
    try {
      const r = await post<{ auth: ClaudeAuth | null }>('/api/claude/login/code', { code: code.trim() })
      setDone(r.auth ?? { loggedIn: true, method: '', email: '', plan: '', expiresAt: null, envCredential: '', configDir })
      void qc.invalidateQueries({ queryKey: ['claude-auth'] })
      void qc.invalidateQueries({ queryKey: ['health'] })
    } catch (e) {
      // 授权码提交一次后链接就作废了，失败时回到第一步
      setError(errorText(e, t('登录失败')))
      setUrl('')
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    if (url && !done) void post('/api/claude/login/cancel').catch(() => {})
    void qc.invalidateQueries({ queryKey: ['claude-auth'] })
    onClose()
  }

  const footer = done
    ? <Button variant="primary" onClick={close}>{t('完成')}</Button>
    : !url
      ? <><Button variant="ghost" onClick={close}>{t('取消')}</Button><Button variant="primary" onClick={getLink} disabled={busy}>{busy ? t('正在获取…') : t('获取登录链接')}</Button></>
      : <><Button variant="ghost" onClick={getLink} disabled={busy}>{t('重新获取链接')}</Button><Button variant="primary" onClick={submit} disabled={busy || !code.trim()}>{busy ? t('正在验证…') : t('完成登录')}</Button></>

  return (
    <Dialog open onOpenChange={o => !o && close()} title={t('登录 Claude Code')} footer={<>{error && <span className="mr-auto text-[13px] text-bad" role="alert">{error}</span>}{footer}</>}
      description={tr('登录的是运行 healloop 的服务器上的 Claude Code{dir}。不用登录服务器，授权在你自己的浏览器里完成。', {
        dir: configDir ? tr('（配置目录 {path}）', { path: <Code>{configDir}</Code> }) : ''
      })}>
      {done ? (
        <div className="flex items-start gap-3 rounded-xl border border-ok/30 bg-ok/[0.06] p-4 text-[13px]">
          <Check className="mt-0.5 size-4 shrink-0 text-ok" />
          <div>{done.email
            ? t('登录成功：{email}{plan}。之后的修复和 AI 助手都用这个账号。', { email: done.email, plan: done.plan ? t('（{plan}）', { plan: done.plan }) : '' })
            : t('登录成功{plan}。之后的修复和 AI 助手都用这个账号。', { plan: done.plan ? t('（{plan}）', { plan: done.plan }) : '' })}</div>
        </div>
      ) : !url ? (
        <RadioCards label={t('账号类型')} value={method} onChange={setMethod} options={[
          { value: 'claudeai', title: t('Claude 订阅账号'), description: t('Pro / Max / Team / Enterprise，用订阅额度。') },
          { value: 'console', title: 'Anthropic Console', description: t('按 API 用量计费。') }
        ]} />
      ) : (
        <div className="flex flex-col gap-4">
          <ol className="m-0 flex flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-fg-2">
            <li>{t('打开授权页，用要给 healloop 用的账号登录并授权。')}</li>
            <li>{t('授权后页面上会显示一段授权码，复制它。')}</li>
            <li>{t('粘贴到下面，点「完成登录」。链接 10 分钟内有效。')}</li>
          </ol>
          <div className="flex flex-col gap-2">
            <CopyField value={url} label={t('登录链接')} />
            <Button asChild className="self-start"><a href={url} target="_blank" rel="noreferrer noopener"><ExternalLink />{t('打开授权页')}</a></Button>
          </div>
          <Field label={t('授权码')}>
            {id => <Input id={id} mono autoFocus value={code} placeholder={t('粘贴授权页上显示的授权码')} onChange={e => setCode(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && code.trim() && !busy) void submit() }} />}
          </Field>
        </div>
      )}
    </Dialog>
  )
}
