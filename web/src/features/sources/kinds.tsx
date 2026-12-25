import type { ReactNode } from 'react'
import { BellRing, Braces, Bug, CircleDot, Ticket, Waypoints, type LucideIcon } from 'lucide-react'
import type { SourceKind } from '@/api'
import { CodeBlock } from '@/components/ui/form'
import { Code } from '@/components/ui/card'
import { t, tr } from '@/i18n'

export const KIND_ORDER: SourceKind[] = ['sentry', 'alertmanager', 'otlp', 'github', 'ticket', 'generic']

export const KINDS: Record<SourceKind, {
  label: string; description: string; icon: LucideIcon; defaultName: string
  // settingsHint：日志源「设置」里同一个字段的说明（已经建好了，不再提下一步）
  secret: { label: string; hint: string; settingsHint: string; random: boolean; preset: boolean }
}> = {
  sentry: {
    label: 'Sentry', icon: Bug, defaultName: 'Sentry',
    description: t('新问题首次出现或复发时推过来，带完整堆栈。SaaS 和自建都行。'),
    secret: {
      label: 'Client Secret', hint: t('在 Sentry 建好集成后才拿得到，下一步再填也行。用旧版 WebHooks 插件时留空。'),
      settingsHint: t('在 Sentry 建好集成后才拿得到，用旧版 WebHooks 插件时留空。 改了之后，发送方也要一起改。'), random: false, preset: false
    }
  },
  alertmanager: {
    label: 'Alertmanager / Grafana', icon: BellRing, defaultName: t('告警'),
    description: t('Prometheus Alertmanager 或 Grafana 告警的 Webhook，每条触发中的告警算一条报错。'),
    secret: {
      label: t('访问令牌'), hint: t('请求头要带 Authorization: Bearer <令牌>。下一步的配置里已经帮你填好。'),
      settingsHint: t('请求头要带 Authorization: Bearer <令牌>。「接入说明」里的配置会跟着变。 改了之后，发送方也要一起改。'), random: true, preset: true
    }
  },
  otlp: {
    label: 'OpenTelemetry', icon: Waypoints, defaultName: 'OpenTelemetry',
    description: t('OTel Collector 的 otlphttp 导出器。ERROR 及以上、或带异常信息的日志会建事件。'),
    secret: {
      label: t('访问令牌'), hint: t('请求头要带 Authorization: Bearer <令牌>。下一步的配置里已经帮你填好。'),
      settingsHint: t('请求头要带 Authorization: Bearer <令牌>。「接入说明」里的配置会跟着变。 改了之后，发送方也要一起改。'), random: true, preset: true
    }
  },
  github: {
    label: 'GitHub Issues', icon: CircleDot, defaultName: 'GitHub Issues',
    description: t('用户提的 Issue 进来修复。可以只认打了标签的、先经人工审批，处理结果会写回 Issue。'),
    secret: {
      label: 'Webhook Secret', hint: t('GitHub 那边的 Secret 填同一个值，用来确认请求来自 GitHub。下一步的说明里会再给出。'),
      settingsHint: t('GitHub Webhook 页面的 Secret 要和这里一致。 改了之后，发送方也要一起改。'), random: true, preset: true
    }
  },
  ticket: {
    label: t('工单 / 自定义事件'), icon: Ticket, defaultName: t('工单@@source'),
    description: t('业务系统把工单这类要处理的事项发过来，AI 处理完从你配的按钮里点一个，带上说明回调通知对方。'),
    secret: {
      label: t('签名密钥'), hint: t('两边用同一个：发工单的请求要带 X-Signature 签名，healloop 回调时也用它签名。下一步的说明里会再给出。'),
      settingsHint: t('两边用同一个：发工单的请求要带 X-Signature 签名，healloop 回调时也用它签名。改了之后，对方也要一起改。'), random: true, preset: true
    }
  },
  generic: {
    label: t('自定义 JSON'), icon: Braces, defaultName: t('自定义'),
    description: t('你的服务或日志管道直接 POST JSON。字段名不一样时可以映射。'),
    secret: {
      label: t('HMAC 签名密钥'), hint: t('可选。设置后请求头要带 X-Signature: sha256=HMAC-SHA256(密钥, 请求体)。'),
      settingsHint: t('可选。设置后请求头要带 X-Signature: sha256=HMAC-SHA256(密钥, 请求体)。 改了之后，发送方也要一起改。'), random: true, preset: false
    }
  }
}

export const repoLabel = (kind: SourceKind) => kind === 'github' ? t('Issue 交给哪个仓库') : kind === 'ticket' ? t('工单交给哪个仓库') : t('报错交给哪个仓库')

// GitHub Issues 不看服务名，按 Issue 所在仓库的地址去对仓库
export const repoChoice = (kind: SourceKind, bound: boolean) => kind === 'github'
  ? { auto: t('按 Issue 所在仓库匹配'), hint: bound ? t('这个日志源的 Issue 都进这个仓库。') : t('按 Issue 所在仓库的地址，去对 healloop 里地址相同的仓库。') }
  : kind === 'ticket' ? { auto: t('按服务名匹配仓库'), hint: bound ? t('这个日志源的工单都进这个仓库，不看服务名。') : t('按工单里的 service 匹配仓库绑定的服务；没带或对不上的转给你处理。') }
  : { auto: t('按服务名匹配仓库'), hint: bound ? t('这个日志源的报错都进这个仓库，不看服务名。') : t('按日志里的服务名匹配仓库绑定的服务。') }

export const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')

export function KindIcon({ kind, size = 'md' }: { kind: SourceKind; size?: 'md' | 'lg' }) {
  const Icon = KINDS[kind]?.icon ?? Braces
  return (
    <span className={size === 'lg'
      ? 'grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-fg-2 [&_svg]:size-5'
      : 'grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-fg-2 [&_svg]:size-4'}>
      <Icon aria-hidden />
    </span>
  )
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="m-0 flex list-none flex-col gap-4 p-0 [counter-reset:step]">{children}</ol>
}

function Step({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <li className="relative pl-9 [counter-increment:step] before:absolute before:top-0 before:left-0 before:grid before:size-6 before:place-items-center before:rounded-full before:border before:border-line-strong before:bg-surface-2 before:text-xs before:font-medium before:text-fg-2 before:content-[counter(step)]">
      <div className="pt-0.5 text-[13px] leading-relaxed text-fg">{title}</div>
      {children && <div className="mt-2.5 flex flex-col gap-2.5 text-[13px] leading-relaxed text-fg-2">{children}</div>}
    </li>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 text-xs leading-relaxed text-fg-3">{children}</p>
}

// warning 级别：分诊直接跳过，不调模型、不会去修代码
const genericBody = JSON.stringify({ service: 'healloop-test', level: 'warning', message: t('healloop 接入测试：这是一条测试报错') })

// 没有仓库绑定 healloop-test 这个服务时，测试工单会停在「待人工」，不调模型
const ticketBody = JSON.stringify({
  id: 'healloop-test-1', title: t('healloop 接入测试'), content: t('这是一张测试工单，不用处理'), service: 'healloop-test'
})

export function curlExample(url: string, secret: string, body = genericBody) {
  return `BODY='${body}'

curl -X POST ${url} \\
  -H 'content-type: application/json' \\${secret ? `
  -H "X-Signature: sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac '${secret}' | sed 's/^.* //')" \\` : ''}
  -d "$BODY"`
}

// 各平台的接入步骤，地址和令牌都已经填好。secretSlot：Sentry 那一步里直接填 Client Secret 的输入框
export function Guide({ kind, url, secret, secretSlot }: { kind: SourceKind; url: string; secret: string; secretSlot?: ReactNode }) {
  const token = secret || t('<令牌>')
  if (kind === 'sentry') {
    return (
      <div className="flex flex-col gap-5">
        <Steps>
          <Step title={tr('在 Sentry 打开 {path}，新建一个 {type}。', { path: <b>Settings → Developer Settings → Custom Integrations</b>, type: <b>Internal Integration</b> })} />
          <Step title={tr('Webhook URL 填接入地址，打开 {action}，权限里 Issue & Event 选 {read}，保存。', { action: <b>Alert Rule Action</b>, read: <b>Read</b> })}>
            <CodeBlock code={url} label={t('接入地址')} />
          </Step>
          <Step title={tr('把集成页面上的 {secret} 填到这里，用来确认请求确实来自 Sentry。', { secret: <b>Client Secret</b> })}>{secretSlot}</Step>
          <Step title={tr('在 {path} 里建一条告警规则，动作选「Send a notification via 你的集成名」。', { path: <b>Alerts → Create Alert → Issues</b> })}>
            <Note>{t('新问题首次出现或复发时就会推过来。服务名取 Sentry 项目的 slug，异常、堆栈（只保留业务代码帧）、环境和版本号会一起带上。')}</Note>
          </Step>
        </Steps>
        <details className="rounded-lg border border-line px-4 py-3 text-[13px] text-fg-2 [&[open]>summary]:mb-3">
          <summary className="cursor-pointer text-fg">{t('用的是旧版自建 Sentry（WebHooks 插件）？')}</summary>
          <Steps>
            <Step title={tr('项目 {path}，启用后在 Callback URLs 填接入地址。', { path: <b>Settings → Legacy Integrations → WebHooks</b> })} />
            <Step title={t('告警规则的动作选「Send a notification via WebHooks」。这种方式不带签名，Client Secret 请留空。')} />
          </Steps>
        </details>
      </div>
    )
  }
  if (kind === 'alertmanager') {
    return (
      <div className="flex flex-col gap-5">
        <Steps>
          <Step title={tr('{name}：在 alertmanager.yml 里加一个接收器，并在路由里把要修复的告警指向它。', { name: <b>Prometheus Alertmanager</b> })}>
            <CodeBlock label={t('Alertmanager 配置')} code={`receivers:
  - name: healloop
    webhook_configs:
      - url: ${url}
        send_resolved: false${secret ? `
        http_config:
          authorization:
            credentials: ${token}` : ''}`} />
          </Step>
          <Step title={<>{tr('或者用 {grafana}：Alerting → Contact points → 新建，Integration 选 Webhook，URL 填接入地址。', { grafana: <b>{t('Grafana 告警')}</b> })}
            {secret && <>{' '}{tr('在 Optional settings 里把 Authorization Header 的 Scheme 设为 Bearer，Credentials 填 {token}。', { token: <Code>{token}</Code> })}</>}</>}>
            <CodeBlock code={url} label={t('接入地址')} />
          </Step>
        </Steps>
        <Note>
          {t('每条触发中的告警算一条报错，已恢复的忽略。服务名依次取标签 service、service_name、app、job、container、namespace； 错误信息取注解 summary，其次 description。日志告警（比如 Loki 规则）请把报错内容和堆栈写进 description 注解，AI 才有线索。')}
        </Note>
      </div>
    )
  }
  if (kind === 'github') return <GithubGuide url={url} secret={secret} />
  if (kind === 'ticket') return <TicketGuide url={url} secret={secret} />
  if (kind === 'otlp') {
    return (
      <div className="flex flex-col gap-5">
        <Steps>
          <Step title={tr('在 OpenTelemetry Collector 里加一个 {exporter} 导出器，把日志管道接过去。只收 JSON 编码。', { exporter: <b>otlphttp</b> })}>
            <CodeBlock label={t('Collector 配置')} code={`exporters:
  otlphttp/healloop:
    logs_endpoint: ${url}
    encoding: json${secret ? `
    headers:
      Authorization: Bearer ${token}` : ''}

processors:
  # ${t('可选（contrib 版）：只把 ERROR 及以上发过来，省流量')}
  filter/errors:
    error_mode: ignore
    logs:
      log_record:
        - severity_number < SEVERITY_NUMBER_ERROR

service:
  pipelines:
    logs/healloop:
      receivers: [otlp]
      processors: [filter/errors]
      exporters: [otlphttp/healloop]`} />
          </Step>
          <Step title={t('重启 Collector。')} />
        </Steps>
        <Note>{t('服务名取资源属性 service.name；错误信息取 exception.type 和 exception.message，没有时用日志正文；堆栈取 exception.stacktrace。支持 gzip。')}</Note>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      <Steps>
        <Step title={t('让你的服务或日志管道把报错 POST 到接入地址。可以先用这条命令试一下（warning 级别，不会触发修复）：')}>
          <CodeBlock label={t('测试命令@@request')} code={curlExample(url, secret)} />
        </Step>
      </Steps>
      <Note>
        {tr('字段：service 服务名、message 错误信息、level 级别、stack 堆栈，其余字段原样保存给 AI 参考。可以一次 POST 一个数组（最多 100 条）。 字段名不一样时在「设置」里配字段映射，值支持 a.b 点路径，例如 {example}。', { example: <Code>{'{"message": "msg", "service": "app.name"}'}</Code> })}
      </Note>
    </div>
  )
}

function GithubGuide({ url, secret }: { url: string; secret: string }) {
  return (
    <div className="flex flex-col gap-5">
      <Steps>
        <Step title={tr('在 GitHub 仓库打开 {path}。要接多个仓库时，可以在组织的 Settings 里加一个组织级 Webhook。', { path: <b>Settings → Webhooks → Add webhook</b> })} />
        <Step title={tr('Payload URL 填接入地址，Content type 选 {json}（form 也能收）。', { json: <b>application/json</b> })}>
          <CodeBlock code={url} label={t('接入地址')} />
        </Step>
        <Step title={secret ? t('Secret 填这个值：') : t('Secret 留空（这里没设，GitHub 那边也要留空）。')}>
          {secret && <CodeBlock code={secret} label="Secret" />}
        </Step>
        <Step title={tr('事件选 {choice}，只勾 {issues}，保存。', { choice: <b>Let me select individual events</b>, issues: <b>Issues</b> })} />
        <Step title={t('确认 healloop 能用 GitHub 令牌评论和关闭 Issue。')}>
          <Note>{tr('令牌取仓库里填的访问令牌，没填就用设置页的全局 GitHub Token。Fine-grained 令牌要额外勾上 {perm}；classic 令牌有 repo 权限就行。', { perm: <b>Issues: Read and write</b> })}</Note>
        </Step>
      </Steps>
      <Note>
        {t('一个 Issue 对应一个事件。healloop 只在 Issue 下留一条状态评论，有进展时原地更新：开了 PR 会附上链接（PR 里写了 Closes，合并后 GitHub 自动关闭 Issue），直接推到主分支时直接关闭；跳过或转人工只评论说明原因，不关 Issue。还在待审批时 Issue 被关掉，事件会自动跳过。')}
      </Note>
    </div>
  )
}

const ticketExample = () => JSON.stringify({
  id: 'T-1024', title: t('结算页报错'), content: t('用户的原话，写得越具体越好'), service: 'order-service',
  url: 'https://crm.example.com/tickets/T-1024'
}, null, 2)

const callbackExample = () => JSON.stringify({
  delivery_id: 'cb_8f2c…', event_id: 'T-1024', action: 'fixed', by: 'ai',
  text: t('没用优惠券的订单结算时会报错，已经修好，发布后生效。'),
  incident_id: 'inc_…', at: '2026-01-02T03:04:05.000Z',
  evidence: { merged: true, pr_url: 'https://github.com/acme/shop/pull/87', commit: '3f2a…' }
}, null, 2)

function TicketGuide({ url, secret }: { url: string; secret: string }) {
  return (
    <div className="flex flex-col gap-5">
      <Steps>
        <Step title={t('有新工单、或者用户补充了内容时，业务系统把它 POST 到接入地址。')}>
          <CodeBlock code={url} label={t('接入地址')} />
          <CodeBlock code={ticketExample()} label={t('工单示例')} />
          <Note>{tr('{id} 必填，title 和 content 至少有一个。同一个 id 再发来、内容变了，就重新处理。{actions} 可选，填按钮标识的数组，限定这张工单能点哪些。其他字段原样给 AI 参考。可以一次 POST 一个数组（最多 100 张）。', { id: <Code>id</Code>, actions: <Code>actions</Code> })}</Note>
          {secret && <Note>{tr('请求头要带 {header}，密钥是：', { header: <Code>X-Signature: sha256=HMAC-SHA256({t('密钥')}, {t('请求体')})</Code> })}</Note>}
          {secret && <CodeBlock code={secret} label={t('签名密钥')} />}
        </Step>
        <Step title={t('准备一个接口接收回调，把它的地址填到「设置」的回调地址。点了按钮后会收到：')}>
          <CodeBlock code={callbackExample()} label={t('回调示例')} />
          {secret && <Note>{t('回调带同样算法的 X-Signature，先验签再处理。')}</Note>}
          <Note>
            {tr('10 秒内返回 2xx 就算收到。连不上、超时或返回 5xx 会自动重试，前后约两小时；其他 4xx 不重试，直接通知你。同一次回调可能收到不止一次，用 {id} 去重。', { id: <Code>delivery_id</Code> })}
          </Note>
        </Step>
        <Step title={tr('按 {action} 改工单状态，{text} 是写给提单人的说明。', { action: <Code>action</Code>, text: <Code>text</Code> })}>
          <Note>{t('改动合并不等于已经上线。「已修复」建议先对应到「已修复，待发布」这样的状态。')}</Note>
        </Step>
      </Steps>
    </div>
  )
}

// 等第一条报错时：怎么自己触发一条测试报错。bound：日志源绑定了仓库
export function TestHint({ kind, url, secret, bound }: { kind: SourceKind; url: string; secret: string; bound?: boolean }) {
  if (kind === 'sentry') return <Note>{t('在 Sentry 的告警规则页面点「Send Test Notification」，或者让项目抛一个新异常。')}</Note>
  if (kind === 'alertmanager') {
    return (
      <div className="flex flex-col gap-2">
        <Note>{t('Grafana：在 Contact point 页面点「Test」。Alertmanager：用 amtool 发一条测试告警：')}</Note>
        <CodeBlock label={t('测试命令@@request')} code={`amtool alert add healloop_test service=healloop-test severity=critical \\
  --annotation=summary="${t('healloop 接入测试')}" \\
  --alertmanager.url=http://localhost:9093`} />
      </div>
    )
  }
  if (kind === 'otlp') return <Note>{t('让接了 Collector 的服务打一条 ERROR 级别的日志。Collector 会攒一批再发，通常要等几秒。')}</Note>
  if (kind === 'github') return <Note>{t('保存 Webhook 后 GitHub 会先发一个 ping，这里会显示「连通正常」。再新建一个 Issue（设了触发标签就打上它）试试；也可以在 Webhook 页面的 Recent Deliveries 里点 Redeliver 重发。')}</Note>
  if (kind === 'ticket') {
    return (
      <div className="flex flex-col gap-2">
        <Note>{bound
          ? t('在终端里运行这条命令发一张测试工单。这个日志源绑定了仓库，AI 会真的分诊，花一点费用，处理完可能会直接回调。')
          : t('在终端里运行这条命令发一张测试工单。它对不上任何仓库，会停在「待人工」，不花钱；到事件页点一个按钮，就能验证回调。')}</Note>
        <CodeBlock label={t('测试命令@@request')} code={curlExample(url, secret, ticketBody)} />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <Note>{t('在终端里运行这条命令。它是 warning 级别，会建一个事件但不会触发修复，看完可以删掉。')}</Note>
      <CodeBlock label={t('测试命令@@request')} code={curlExample(url, secret)} />
    </div>
  )
}
