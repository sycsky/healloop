import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Cloud, Globe, LogOut, Terminal } from 'lucide-react'
import { get, post, type AccessInfo } from '@/api'
import { MIN_PASSWORD } from '@/components/layout/Login'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { CodeBlock, Field, PasswordInput, RadioCards, Switch } from '@/components/ui/form'
import { ConfirmDialog } from '@/components/ui/menu'
import { t, tr } from '@/i18n'
import { errorText, isLoopback } from '@/lib/utils'
import { Block, TextField, useSettingsForm } from './fields'
import { Note } from './sections'

function PasswordBlock() {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await post('/api/password', { current, password })
      setCurrent('')
      setPassword('')
      toast.success(t('密码已修改，其他设备已退出登录'))
    } catch (e) {
      setErr(errorText(e, t('修改失败')))
    } finally {
      setBusy(false)
    }
  }
  const signOutOthers = async () => {
    try {
      await post('/api/logout-others')
      toast.success(t('其他设备已退出登录'))
    } catch (e) {
      toast.error(errorText(e, t('操作失败')))
    }
  }

  return (
    <Block title={t('管理密码')} description={t('改完后，其他设备上的登录会失效。')}
      extra={<Button size="sm" onClick={() => setConfirm(true)}><LogOut />{t('退出其他设备')}</Button>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('当前密码')}>{id => <PasswordInput id={id} value={current} onChange={setCurrent} autoComplete="current-password" />}</Field>
          <Field label={t('新密码')} hint={t('至少 {n} 位。', { n: MIN_PASSWORD })}>{id => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="new-password" />}</Field>
        </div>
        {err && <div className="text-xs text-bad" role="alert">{err}</div>}
        <Button type="submit" className="self-start" disabled={busy || !current || password.length < MIN_PASSWORD}>{busy ? t('保存中…') : t('修改密码')}</Button>
      </form>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={t('让其他设备退出登录？')}
        description={t('除了这个浏览器，其他地方都要重新输入密码。')} confirmText={t('退出其他设备')} onConfirm={() => void signOutOthers()} />
    </Block>
  )
}

type Way = 'ssh' | 'caddy' | 'tunnel'

// 只放行外部服务要用的地址：接收报错和工单、PR 合并通知、消息里的按钮
const caddyfile = (domain: string, upstream: string, console: boolean) => console ? `${domain} {
	reverse_proxy ${upstream}
}` : `${domain} {
	@public path /api/webhook/* /api/git/webhook /api/github/webhook /api/act/*
	handle @public {
		reverse_proxy ${upstream}
	}
	handle {
		respond 404
	}
}`

const tunnelConfig = (domain: string, upstream: string, console: boolean, id: string) => `tunnel: ${id}
credentials-file: /home/you/.cloudflared/${id}.json

ingress:
  - hostname: ${domain}
${console ? '' : '    path: ^/api/(webhook/|git/webhook$|github/webhook$|act/)\n'}    service: http://${upstream}
  - service: http_status:404`

function Step({ n, title, children }: { n: number; title: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-medium tabular-nums text-fg-2">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-[13px] leading-5 text-fg-2">
        <div>{title}</div>
        {children}
      </div>
    </li>
  )
}

const A = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="text-accent-fg">{children}</a>

function RemoteBlock({ access, domain }: { access: AccessInfo; domain: string }) {
  const [way, setWay] = useState<Way>('ssh')
  const [open, setOpen] = useState(false)
  // 容器里看到的是容器内的端口，映射到外面是多少只能从当前地址猜
  const port = access.container && isLoopback(location.hostname) && location.port ? location.port : String(access.port)
  const upstream = `${/^(0\.0\.0\.0|::|localhost|::1|127\..*)?$/.test(access.host) || access.container ? '127.0.0.1' : access.host}:${port}`
  const id = t('<隧道 ID>')
  const last = <Step n={4} title={t('在上面填好对外地址并保存，再到日志源页面复制新的接入地址，发一条测试报错。')} />

  return (
    <Block title={t('从外网访问')} description={t('healloop 能在服务器上执行命令，不要把端口直接开放到外网。按你的情况选一种：')}>
      <RadioCards label={t('从外网访问')} value={way} onChange={setWay} className="@2xl:grid-cols-3"
        options={[
          { value: 'ssh', icon: <Terminal />, title: t('只有自己用'), description: t('走 SSH 隧道，不开放任何端口。外部服务的报错发不进来。') },
          { value: 'caddy', icon: <Globe />, title: t('有域名和公网 IP'), description: t('用 Caddy 转发，自动申请 HTTPS 证书。') },
          { value: 'tunnel', icon: <Cloud />, title: t('没有公网 IP'), description: t('用 Cloudflare Tunnel，域名要托管在 Cloudflare。') }
        ]} />
      {way !== 'ssh' && (
        <div className="flex items-start gap-4 rounded-lg border border-line bg-bg/50 px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">{t('控制台也对外开放')}</div>
            <p className="mt-0.5 mb-0 text-xs leading-relaxed text-fg-3">
              {open ? t('任何人都能打开登录页，请用强密码。') : t('现在只放行接收报错、PR 合并通知和消息里的按钮，最安全。控制台用 SSH 隧道打开，消息里的「打开事件」链接会打不开。')}
            </p>
          </div>
          <Switch checked={open} onCheckedChange={setOpen} label={t('控制台也对外开放')} />
        </div>
      )}
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {way === 'ssh' && <>
          <Step n={1} title={t('在自己的电脑上运行，保持它开着：')}><CodeBlock code={`ssh -L ${port}:${upstream} ${t('用户名@服务器地址')}`} label={t('命令')} /></Step>
          <Step n={2} title={t('在自己的电脑上打开：')}><CodeBlock code={`http://127.0.0.1:${port}`} label={t('地址')} /></Step>
        </>}
        {way === 'caddy' && <>
          <Step n={1} title={t('把 {domain} 解析到这台服务器，放行 80 和 443 端口。', { domain })} />
          <Step n={2} title={tr('{install}，把下面的内容写进 {file}：', { install: <A href="https://caddyserver.com/docs/install">{t('安装 Caddy')}</A>, file: <code className="font-mono text-xs">/etc/caddy/Caddyfile</code> })}>
            <CodeBlock code={caddyfile(domain, upstream, open)} label="Caddyfile" />
          </Step>
          <Step n={3} title={t('让配置生效：')}><CodeBlock code="sudo systemctl reload caddy" label={t('命令')} /></Step>
          {last}
        </>}
        {way === 'tunnel' && <>
          <Step n={1} title={tr('{install}，登录并创建隧道：', { install: <A href="https://developers.cloudflare.com/tunnel/advanced/local-management/create-local-tunnel/">{t('安装 cloudflared')}</A> })}>
            <CodeBlock code={`cloudflared tunnel login\ncloudflared tunnel create healloop\ncloudflared tunnel route dns healloop ${domain}`} label={t('命令')} />
          </Step>
          <Step n={2} title={tr('把下面的内容写进 {file}，隧道 ID 和凭据文件的路径换成上一步打印的：', { file: <code className="font-mono text-xs">~/.cloudflared/config.yml</code> })}>
            <CodeBlock code={tunnelConfig(domain, upstream, open, id)} label="config.yml" />
          </Step>
          <Step n={3} title={tr('检查配置并启动。要开机自动运行，{link}。', { link: <A href="https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/as-a-service/">{t('把它装成系统服务')}</A> })}>
            <CodeBlock code={'cloudflared tunnel ingress validate\ncloudflared tunnel run healloop'} label={t('命令')} />
          </Step>
          {last}
        </>}
      </ol>
    </Block>
  )
}

export function AccessSection() {
  const s = useSettingsForm()
  const access = useQuery({ queryKey: ['access'], queryFn: () => get<AccessInfo>('/api/access'), staleTime: 60_000 }).data
  const filled = (s.form.public_url ?? '').trim()
  const domain = URL.canParse(filled) ? new URL(filled).host : 'healloop.example.com'
  const local = access && isLoopback(access.host)
  const plain = location.protocol === 'http:' && !isLoopback(location.hostname)

  return (
    <>
      <PasswordBlock />
      <Block title={t('访问地址')}>
        <dl className="m-0 grid grid-cols-[96px_1fr] gap-x-4 gap-y-2.5 text-[13px]">
          <dt className="text-fg-3">{t('监听')}</dt>
          <dd className="m-0 flex flex-wrap items-center gap-2 font-mono">
            {access ? `${access.host}:${access.port}` : '…'}
            {access && !access.container && <Chip tone={local ? 'ok' : 'warn'} className="h-5 font-sans">{local ? t('只有本机能访问') : t('其他机器也能访问')}</Chip>}
          </dd>
          <dt className="text-fg-3">{t('你现在用的')}</dt><dd className="m-0 font-mono [overflow-wrap:anywhere]">{location.origin}</dd>
        </dl>
        {plain && <Note tone="warn">{t('现在用的是没有加密的 HTTP，密码和登录状态可能被网络上的其他人看到。请按下面的方法换成 HTTPS 或 SSH 隧道。')}</Note>}
        <div onBlur={() => {
          // 只写了域名时补上 https://
          const v = (s.form.public_url ?? '').trim()
          if (v && !/^https?:\/\//i.test(v)) s.set('public_url', `https://${v}`)
        }}>
          <TextField k="public_url" label={t('对外地址')} mono placeholder="https://healloop.example.com"
            hint={t('日志源的接入地址、合并 Webhook 和消息里的链接都用它。留空时，用你打开这个页面的地址。')} />
        </div>
      </Block>
      {access && <RemoteBlock access={access} domain={domain} />}
    </>
  )
}
