import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ExternalLink } from 'lucide-react'
import { post, type ClaudeAuth, type ClaudeAuthInfo } from '@/api'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { CopyField, Field, Input, RadioCards } from '@/components/ui/form'
import { useClaudeAuth } from '@/lib/queries'
import { cn, errorText } from '@/lib/utils'

function describe(a: ClaudeAuth): string {
  const who = a.email || (a.method === 'claude.ai' ? 'Claude 账号' : a.method)
  const plan = a.plan ? `（${a.plan}）` : ''
  const until = a.expiresAt ? ` · 有效期至 ${a.expiresAt.slice(0, 10)}` : ''
  return `已登录 ${who}${plan}${until}`
}

// 账号状态：一句话 + 要不要登录
export function claudeAccountState(info: ClaudeAuthInfo | undefined, failed: boolean): { text: string; tone: 'ok' | 'bad' | 'muted'; action: string } {
  if (!info) return { text: failed ? '读取失败' : '检测中…', tone: 'muted', action: '' }
  if (!info.auth) return { text: '读不到登录状态（claude 没装，或版本太旧不支持网页登录）', tone: 'muted', action: '' }
  if (info.auth.envCredential) {
    return info.authError
      ? { text: `用的是环境变量 ${info.auth.envCredential} 里的凭据，调用失败：${info.authError}`, tone: 'bad', action: '' }
      : { text: `用的是环境变量 ${info.auth.envCredential} 里的凭据`, tone: 'ok', action: '' }
  }
  if (info.authError) return { text: `登录已失效：${info.authError}`, tone: 'bad', action: '重新登录' }
  if (!info.auth.loggedIn) return { text: '没有登录，修复会失败', tone: 'bad', action: '登录' }
  return { text: describe(info.auth), tone: 'ok', action: '重新登录' }
}

// 一行账号状态 + 登录按钮：设置页和概览的系统卡片共用
export function ClaudeAccountStatus() {
  const q = useClaudeAuth()
  const [open, setOpen] = useState(false)
  const s = claudeAccountState(q.data, q.isError)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
      <span className={cn('min-w-0', s.tone === 'bad' ? 'text-bad' : s.tone === 'ok' ? 'text-fg' : 'text-fg-3')}>{s.text}</span>
      {s.action && <Button size="sm" variant={s.tone === 'bad' ? 'primary' : 'secondary'} className="h-7" onClick={() => setOpen(true)}>{s.action}</Button>}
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
    catch (e) { setError(errorText(e, '获取登录链接失败')) }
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
      setError(errorText(e, '登录失败'))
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
    ? <Button variant="primary" onClick={close}>完成</Button>
    : !url
      ? <><Button variant="ghost" onClick={close}>取消</Button><Button variant="primary" onClick={getLink} disabled={busy}>{busy ? '正在获取…' : '获取登录链接'}</Button></>
      : <><Button variant="ghost" onClick={getLink} disabled={busy}>重新获取链接</Button><Button variant="primary" onClick={submit} disabled={busy || !code.trim()}>{busy ? '正在验证…' : '完成登录'}</Button></>

  return (
    <Dialog open onOpenChange={o => !o && close()} title="登录 Claude Code" footer={<>{error && <span className="mr-auto text-[13px] text-bad" role="alert">{error}</span>}{footer}</>}
      description={<>登录的是运行 healloop 的服务器上的 Claude Code{configDir && <>（配置目录 <Code>{configDir}</Code>）</>}。不用登录服务器，授权在你自己的浏览器里完成。</>}>
      {done ? (
        <div className="flex items-start gap-3 rounded-xl border border-ok/30 bg-ok/[0.06] p-4 text-[13px]">
          <Check className="mt-0.5 size-4 shrink-0 text-ok" />
          <div>登录成功{done.email && `：${done.email}`}{done.plan && `（${done.plan}）`}。之后的修复和 AI 助手都用这个账号。</div>
        </div>
      ) : !url ? (
        <RadioCards label="账号类型" value={method} onChange={setMethod} options={[
          { value: 'claudeai', title: 'Claude 订阅账号', description: 'Pro / Max / Team / Enterprise，用订阅额度。' },
          { value: 'console', title: 'Anthropic Console', description: '按 API 用量计费。' }
        ]} />
      ) : (
        <div className="flex flex-col gap-4">
          <ol className="m-0 flex flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-fg-2">
            <li>打开授权页，用要给 healloop 用的账号登录并授权。</li>
            <li>授权后页面上会显示一段授权码，复制它。</li>
            <li>粘贴到下面，点「完成登录」。链接 10 分钟内有效。</li>
          </ol>
          <div className="flex flex-col gap-2">
            <CopyField value={url} label="登录链接" />
            <Button asChild className="self-start"><a href={url} target="_blank" rel="noreferrer noopener"><ExternalLink />打开授权页</a></Button>
          </div>
          <Field label="授权码">
            {id => <Input id={id} mono autoFocus value={code} placeholder="粘贴授权页上显示的授权码" onChange={e => setCode(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && code.trim() && !busy) void submit() }} />}
          </Field>
        </div>
      )}
    </Dialog>
  )
}
