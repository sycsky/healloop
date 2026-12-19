import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, ArrowUpCircle, Check, Loader2, Plug, RefreshCw, RotateCw, Send, X } from 'lucide-react'
import { get, post, type Health, type UpgradeInfo } from '@/api'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { CopyField, Field, RadioCards } from '@/components/ui/form'
import { ConfirmDialog } from '@/components/ui/menu'
import { useHealth, useStats, useUpgrade } from '@/lib/queries'
import { BUSY } from '@/lib/status'
import { cn, errorText } from '@/lib/utils'
import { randomHex } from '@/features/sources/kinds'
import { ClaudeAccountStatus } from './ClaudeLogin'
import { Block, EFFORT_OPTIONS, NumberField, SecretField, SelectField, SwitchRow, TextField, useSettingsForm } from './fields'

// 测试结果：成功绿、失败红
function Result({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div role="status" className={cn('flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] leading-relaxed',
      ok ? 'border-ok/30 bg-ok/[0.06]' : 'border-bad/30 bg-bad/[0.06]')}>
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-ok" /> : <X className="mt-0.5 size-4 shrink-0 text-bad" />}
      <div className="min-w-0 [overflow-wrap:anywhere]">{children}</div>
    </div>
  )
}

function Note({ children, tone }: { children: ReactNode; tone?: 'warn' }) {
  return (
    <div className={cn('flex gap-2.5 rounded-lg border px-3 py-2.5 text-xs leading-relaxed',
      tone === 'warn' ? 'border-warn/30 bg-warn/[0.06] text-[#fcd34d]' : 'border-line bg-bg/50 text-fg-2')}>
      {tone === 'warn' && <AlertTriangle className="mt-px size-3.5 shrink-0" />}
      <div>{children}</div>
    </div>
  )
}

// ---- 编码引擎

function engineState(h: Health | undefined): { text: string; tone: 'ok' | 'warn' | 'bad' | 'muted' } {
  if (!h) return { text: '检测中', tone: 'muted' }
  const e = h.engine
  if (e.name === 'claude') {
    if (!e.running) return { text: '没找到 claude 命令', tone: 'bad' }
    return e.needsLogin ? { text: '要重新登录', tone: 'bad' } : { text: `可用${e.version ? ` · ${e.version}` : ''}`, tone: 'ok' }
  }
  return e.running ? { text: `运行中${e.version ? ` · ${e.version}` : ''}`, tone: 'ok' } : { text: '首次修复时自动启动', tone: 'muted' }
}

export function EngineSection() {
  const s = useSettingsForm()
  const qc = useQueryClient()
  const health = useHealth().data
  const stats = useStats().data
  const engine = s.form.engine === 'claude' ? 'claude' : 'opencode'
  const savedEngine = health?.engine.name
  const mode = engine === 'claude' ? (s.form.cc_mode || 'global') : (s.form.oc_mode || 'global')
  const state = engineState(health)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [restarting, setRestarting] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const busy = stats ? BUSY.reduce((n, st) => n + (stats.statusCounts[st] ?? 0), 0) : 0

  const test = () => s.saveFirst(async () => {
    setTesting(true); setResult(null)
    try {
      const r = await post<{ ok: boolean; provider?: string; model?: string; reply?: string; error?: string }>('/api/engine/test')
      setResult(r.ok ? { ok: true, text: `连上了：${r.provider}/${r.model} 回复「${r.reply || '（空）'}」` } : { ok: false, text: `连接失败：${r.error}` })
    } catch (e) {
      setResult({ ok: false, text: errorText(e, '测试失败') })
    } finally {
      setTesting(false)
    }
  })
  const restart = () => s.saveFirst(async () => {
    setRestarting(true)
    try {
      const r = await post<{ ok: boolean; running: boolean }>('/api/engine/restart')
      if (r.running) toast.success('引擎已重启')
      else toast.warning('引擎重启了，但没有在运行，请检查配置')
      void qc.invalidateQueries({ queryKey: ['health'] })
    } catch (e) {
      toast.error(errorText(e, '重启失败'))
    } finally {
      setRestarting(false)
    }
  })

  return (
    <>
      <Block title="用哪个编码引擎" description="AI 修复代码用的工具。修复、审查、对抗测试和「编码引擎读代码」的分诊都走它。"
        extra={<Chip tone={state.tone} dot>{savedEngine && savedEngine !== engine && '当前在用 '}{savedEngine === 'claude' ? 'Claude Code' : 'OpenCode'} · {state.text}</Chip>}>
        <RadioCards label="编码引擎" value={engine} onChange={v => s.set('engine', v)} className="sm:grid-cols-2" options={[
          { value: 'opencode', title: 'OpenCode', description: '开源，能接各家模型：OpenRouter、DeepSeek、Kimi 或任何 OpenAI 兼容接口。' },
          { value: 'claude', title: 'Claude Code', description: 'Anthropic 官方，用 Claude 订阅账号或 API Key。' }
        ]} />
      </Block>

      {engine === 'claude' ? (
        <Block title="Claude Code">
          <SelectField k="cc_mode" label="配置方式" fallback="global" options={[
            { value: 'global', label: '用本机的 Claude Code', hint: '读这台服务器上 Claude Code 的全局配置和已登录账号' },
            { value: 'isolated', label: '单独给 healloop 配一份', hint: '独立的 API Key 和数据，不影响本机的 Claude Code' }
          ]} />
          {mode === 'global' ? (
            <Field label="账号">{() => <ClaudeAccountStatus />}</Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <SecretField k="cc_api_key" label="API Key" placeholder="sk-ant-…" />
              <TextField k="cc_base_url" label="Base URL" mono placeholder="官方 API 留空" />
            </div>
          )}
          <TextField k="cc_model" label="模型" mono placeholder="sonnet" hint="别名或完整的模型 ID，留空用默认模型。" />
        </Block>
      ) : (
        <Block title="OpenCode">
          <SelectField k="oc_mode" label="配置方式" fallback="global" options={[
            { value: 'global', label: '用本机的 opencode', hint: '读这台服务器上 opencode 的全局配置和已登录凭据' },
            { value: 'isolated', label: '单独给 healloop 配一份', hint: '独立的 provider、Key 和数据，不影响全局配置' }
          ]} />
          {mode === 'global' ? (
            <TextField k="opencode_model" label="模型" mono placeholder="anthropic/claude-sonnet-4-5" hint="provider/model，留空用全局默认模型。" />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField k="oc_provider" label="Provider ID" mono placeholder="openrouter" />
                <TextField k="oc_model" label="模型 ID" mono placeholder="anthropic/claude-sonnet-4.5" />
              </div>
              <TextField k="oc_base_url" label="Base URL" mono placeholder="https://openrouter.ai/api/v1" />
              <SecretField k="oc_api_key" label="API Key" />
              <TextField k="oc_npm" label="npm 适配器" mono placeholder="@ai-sdk/openai-compatible" hint="OpenAI 兼容接口用默认值就行。" />
              <Note>单独配置写在 healloop 的数据目录里，opencode 不读你的全局配置，凭据也分开存。改完要重启引擎才生效。</Note>
            </>
          )}
        </Block>
      )}

      <Block title="检查连接" description="按保存后的设置发一条消息给模型，看能不能用。有没保存的修改会先保存。">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void test()} disabled={testing || s.saving}>{testing ? <Loader2 className="animate-spin" /> : <Plug />}{s.dirtyKeys.length ? '保存并测试连接' : '测试连接'}</Button>
          <Button variant="ghost" onClick={() => busy ? setConfirm(true) : void restart()} disabled={restarting || s.saving}>
            {restarting ? <Loader2 className="animate-spin" /> : <RotateCw />}重启引擎
          </Button>
        </div>
        {result && <Result ok={result.ok}>{result.text}</Result>}
      </Block>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} danger title="现在重启引擎？"
        description={`有 ${busy} 个事件正在修复，重启会打断它们，需要之后重新修复。`} confirmText="重启" onConfirm={() => void restart()} />
    </>
  )
}

// ---- 决策模型

export function DecisionSection() {
  const s = useSettingsForm()
  const health = useHealth().data
  const provider = s.form.decision_provider || 'engine'
  return (
    <>
      <Block title="谁来判断要不要修" description="每个新报错先分诊：是代码缺陷就自动修，不是就跳过，拿不准就转给你。没配好时事件都会转人工，可以在事件页手动触发修复。"
        extra={health && <Chip tone={health.llmConfigured ? 'ok' : 'warn'} dot>{health.llmConfigured ? '已配置' : '没配置'}</Chip>}>
        <RadioCards label="决策方式" value={provider} onChange={v => s.set('decision_provider', v)} options={[
          { value: 'engine', title: '编码引擎读代码判断', description: '拉仓库最新代码，由编码引擎只读地看相关代码再判断。最准，花费计入每日预算。' },
          { value: 'llm', title: 'LLM 对话', description: 'OpenAI 兼容接口，只看报错和日志，不看代码。快、便宜。' },
          { value: 'jev', title: 'Jev 决策模型', description: 'TypeSafe System One 的专用决策端点，只看日志，返回结构化决策。' }
        ]} />
      </Block>
      {provider === 'engine' && (
        <Block title="编码引擎分诊">
          <TextField k="triage_model" label="分诊用的模型" mono placeholder="留空和修复用同一个" hint="OpenCode 填 provider/model。分诊只读代码，可以用便宜一点的模型。" />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField k="triage_effort" label="思考强度" options={EFFORT_OPTIONS('默认（用模型自带设置）')} />
            <NumberField k="triage_timeout_sec" label="超时" unit="秒" />
          </div>
        </Block>
      )}
      {provider === 'llm' && (
        <Block title="LLM 接口">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField k="llm_base_url" label="Base URL" mono placeholder="https://api.openai.com/v1" />
            <TextField k="llm_model" label="模型" mono placeholder="gpt-4o-mini、deepseek-chat…" />
          </div>
          <SecretField k="llm_api_key" label="API Key" />
        </Block>
      )}
      {provider === 'jev' && (
        <Block title="Jev 端点">
          <TextField k="jev_endpoint" label="决策端点" mono placeholder="https://openrouter.ai/api/alpha/decisions" />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField k="jev_model" label="模型 ID" mono placeholder="typesafe/jev-1.14" />
            <SecretField k="jev_api_key" label="API Key" />
          </div>
          <Note>
            OpenRouter：端点 <Code>/api/alpha/decisions</Code> + OpenRouter 的 Key + 模型 <Code>typesafe/jev-1.14</Code>。
            TypeSafe 原生：端点 <Code>https://api.typesafe.ai/v1/systemone</Code> + TypeSafe 的 Key + 模型 <Code>jev-1.14.0</Code>。
          </Note>
        </Block>
      )}
    </>
  )
}

// ---- 修复流程

export function PipelineSection() {
  const s = useSettingsForm()
  const webhook = s.base.github_webhook_secret === '***' || !!s.form.github_webhook_secret
  return (
    <>
      <Block title="修复前后的检查" description="仓库配了测试命令时，这些检查才会跑。每项都会多花一些时间和费用，但能挡住不少错误的修复。">
        <div className="flex flex-col divide-y divide-line">
          <SwitchRow k="repro_enabled" title="先复现再修复"
            description="AI 先写一个能复现报错的测试，healloop 在修复前后各跑一次核实。复现不了不会挡住修复，只在 PR 和通知里标「未复现」，也不会直推主分支。" />
          <SwitchRow k="attack_enabled" title="对抗测试"
            description="修复通过验证后，另派一个 AI 专门写测试找漏洞，只能新建测试文件。测试通过就随修复一起提交；失败就交回去补修；补不好就不提交这些测试，在 PR 里标「有争议」。" />
          <SwitchRow k="review_enabled" title="推送前 AI 审查" description="没通过审查的修复不会直推主分支，并通知你。">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField k="review_model" label="审查用的模型" mono placeholder="留空和修复用同一个" />
              <SelectField k="review_effort" label="审查思考强度" options={EFFORT_OPTIONS('和修复一样')} />
            </div>
          </SwitchRow>
        </div>
      </Block>
      <Block title="和你配合">
        <div className="flex flex-col divide-y divide-line">
          <SwitchRow k="allow_questions" title="拿不准时问你" description="AI 遇到有几种修法、需要你拍板的情况，会暂停修复，在通知和事件页里给出选项，等你选了再继续。关掉就由 AI 自己判断。" />
          <SwitchRow k="learn_enabled" title="从你的修改里学习"
            description={<>AI 的 PR 被你改过再合并时，总结出这个仓库的写法习惯，等你确认后用于以后的修复。原样合并的不花钱。{!webhook && <span className="text-warn"> 需要先在「<Link to="/settings" search={{ section: 'git' }} className="text-warn underline">代码平台</Link>」配好合并 Webhook。</span>}</>} />
        </div>
      </Block>
      <Block title="思考强度" description="越高越慢、越贵。OpenCode 下各模型支持的档位不同，模型不支持的档位不一定生效。">
        <SelectField k="fix_effort" label="修复" options={EFFORT_OPTIONS('默认（用模型自带设置）')} className="sm:max-w-xs" />
      </Block>
    </>
  )
}

// ---- 限额与超时

export function LimitsSection() {
  return (
    <>
      <Block title="花费和并发">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField k="daily_cost_budget" label="每日预算" unit="美元" hint="0 表示不限。超过后当天新的报错转人工。按 UTC 零点（北京时间早上 8 点）重新计算。" />
          <NumberField k="max_concurrent" label="同时修复几个" hint="其余的排队。" />
          <NumberField k="max_diff_lines" label="单次改动上限" unit="行" hint="改动超过这么多行就不提交，转人工。" />
          <NumberField k="dedup_window_sec" label="复发判断窗口" unit="秒" hint="已经了结的事件，在这段时间内再报同样的错，算同一个事件。" />
        </div>
      </Block>
      <Block title="超时">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField k="fix_timeout_sec" label="修复" unit="秒" />
          <NumberField k="verify_timeout_sec" label="跑验证命令" unit="秒" />
        </div>
      </Block>
      <Note>全局停机开关在页面顶栏，随时可以开关。</Note>
    </>
  )
}

// ---- 代码平台

export function GitSection() {
  const s = useSettingsForm()
  const url = `${location.origin}/api/git/webhook`
  return (
    <>
      <Block title="GitHub Token" description="github.com 的仓库没单独填令牌时用这个。GitLab、Gitea 和 GitHub Enterprise 的令牌在「仓库」里按仓库填。">
        <SecretField k="github_token" label="Token" placeholder="ghp_…" hint="需要 Contents 和 Pull requests 的读写权限。" />
      </Block>
      <Block title="合并 Webhook" description="PR / 合并请求合并后自动关闭事件，也用来从你的修改里学习。GitHub、GitLab、Gitea 共用一个地址。">
        <Field label="Webhook 地址">{id => <CopyField id={id} value={url} label="Webhook 地址" />}</Field>
        <SecretField k="github_webhook_secret" label="密钥" placeholder="留空则不校验"
          extra={<Button onClick={() => s.set('github_webhook_secret', randomHex())}>随机生成</Button>} />
        <div className="grid gap-3 text-xs leading-relaxed text-fg-2 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-bg/50 p-3"><b className="text-fg">GitHub / Gitea / Forgejo</b><br />仓库 Settings → Webhooks，Content type 选 application/json，Secret 填上面的密钥，事件选 Pull requests。</div>
          <div className="rounded-lg border border-line bg-bg/50 p-3"><b className="text-fg">GitLab</b><br />仓库 Settings → Webhooks，Secret token 填上面的密钥，触发器勾选 Merge request events。</div>
        </div>
      </Block>
    </>
  )
}

// ---- 通知

const CHANNELS: { key: string; name: string; where: string; fields: { k: string; label: string; placeholder?: string }[]; hint: string }[] = [
  {
    key: 'feishu', name: '飞书', where: '飞书群',
    fields: [{ k: 'feishu_webhook', label: '群机器人 Webhook 地址', placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/…' }, { k: 'feishu_secret', label: '签名密钥', placeholder: '开启了「签名校验」时填' }],
    hint: '群设置 → 群机器人 → 添加「自定义机器人」。安全设置选「签名校验」，或把自定义关键词设为 healloop。'
  },
  {
    key: 'dingtalk', name: '钉钉', where: '钉钉群',
    fields: [{ k: 'dingtalk_webhook', label: '群机器人 Webhook 地址', placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=…' }, { k: 'dingtalk_secret', label: '加签密钥', placeholder: 'SEC 开头，安全设置选「加签」时填' }],
    hint: '群设置 → 机器人 → 添加机器人 → 自定义。安全设置选「加签」，或把自定义关键词设为 healloop。'
  },
  {
    key: 'wecom', name: '企业微信', where: '企业微信群',
    fields: [{ k: 'wecom_webhook', label: '群机器人 Webhook 地址', placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…' }],
    hint: '群聊 → 右上角 → 消息推送 / 群机器人 → 添加。消息用 Markdown 发，操作用文字链接代替按钮。'
  },
  { key: 'slack', name: 'Slack', where: 'Slack 频道', fields: [{ k: 'slack_webhook', label: 'Incoming Webhook 地址', placeholder: 'https://hooks.slack.com/services/…' }], hint: '' },
  { key: 'discord', name: 'Discord', where: 'Discord 频道', fields: [{ k: 'discord_webhook', label: '频道 Webhook 地址', placeholder: '频道设置 → 整合 → Webhook' }], hint: '' }
]

function Channel({ c }: { c: (typeof CHANNELS)[number] }) {
  const s = useSettingsForm()
  const [state, setState] = useState<{ ok: boolean; text: string } | 'sending' | null>(null)
  const configured = !!s.base[c.fields[0].k]
  const filled = !!s.form[c.fields[0].k]
  const dirty = c.fields.some(f => s.dirtyKeys.includes(f.k))
  const test = () => s.saveFirst(async () => {
    setState('sending')
    try {
      const r = await post<{ ok: boolean; error?: string }>('/api/notify/test', { channel: c.key })
      setState({ ok: r.ok, text: r.ok ? `已发送，到${c.where}里看看` : `发送失败：${r.error}` })
    } catch (e) {
      setState({ ok: false, text: errorText(e, '发送失败') })
    }
  })
  return (
    <Block title={<span className="flex items-center gap-2">{c.name}{configured && <Chip tone="ok" className="h-5">已配置</Chip>}</span>}
      description={c.hint || undefined}
      extra={<Button size="sm" onClick={() => void test()} disabled={!filled || state === 'sending' || s.saving}>
        {state === 'sending' ? <Loader2 className="animate-spin" /> : <Send />}{dirty ? '保存并测试' : '发测试消息'}
      </Button>}>
      <div className={cn('grid gap-4', c.fields.length > 1 && 'sm:grid-cols-2')}>
        {c.fields.map(f => <SecretField key={f.k} k={f.k} label={f.label} placeholder={f.placeholder} />)}
      </div>
      {state && state !== 'sending' && <Result ok={state.ok}>{state.text}</Result>}
    </Block>
  )
}

export function NotifySection() {
  const s = useSettingsForm()
  return (
    <>
      <Note tone="warn">
        填了地址的渠道都会收到通知：待人工、修复失败、PR 待审查、修复已推送和仅通知的事件，以及 Claude Code 登录失效。
        消息里的「确认修复」和选项按钮不用登录就能点，请只把机器人放在可信的群里。
      </Note>
      {CHANNELS.map(c => <Channel key={c.key} c={c} />)}
      <Block title="消息里的链接">
        <TextField k="public_url" label="healloop 的访问地址" mono placeholder={s.form.seen_url || location.origin}
          hint="消息里「查看详情」的链接用这个地址。一般留空，自动用你打开这个页面的地址。" />
      </Block>
    </>
  )
}

// ---- 版本与升级

export function AboutSection() {
  const qc = useQueryClient()
  const health = useHealth().data
  const upgrade = useUpgrade()
  const info = upgrade.data
  const [checking, setChecking] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')

  // 安装和重启期间轮询：版本号变了就刷新页面
  useEffect(() => {
    if (!waiting || !info) return
    const started = Date.now()
    const timer = setInterval(async () => {
      try {
        const h = await get<Health>('/api/health')
        if (h.version !== info.current) return location.reload()
        const now = await get<UpgradeInfo>('/api/upgrade')
        if (now.error) { qc.setQueryData(['upgrade'], now); setWaiting(false) }
      } catch { /* 重启中 */ }
      if (Date.now() - started > 12 * 60_000) {
        setWaiting(false)
        setError('等待超时，请到服务器上看看 healloop 是不是在运行')
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [waiting, info, qc])

  const check = async () => {
    setChecking(true)
    try { qc.setQueryData(['upgrade'], await get<UpgradeInfo>('/api/upgrade?force=1')) }
    catch (e) { toast.error(errorText(e, '检查失败')) }
    finally { setChecking(false) }
  }
  const start = async () => {
    setError('')
    try { await post('/api/upgrade'); setWaiting(true) }
    catch (e) { setError(errorText(e, '升级失败')) }
  }

  return (
    <Block title="版本" extra={<Button size="sm" onClick={() => void check()} disabled={checking || waiting}>{checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}检查更新</Button>}>
      {!info ? <div className="text-[13px] text-fg-3">{upgrade.isError ? `读取失败：${errorText(upgrade.error)}` : '读取中…'}</div> : (
        <>
          <dl className="m-0 grid grid-cols-[96px_1fr] gap-x-4 gap-y-2.5 text-[13px]">
            <dt className="text-fg-3">当前版本</dt><dd className="m-0 font-mono">v{info.current}</dd>
            <dt className="text-fg-3">最新版本</dt>
            <dd className="m-0 flex items-center gap-2 font-mono">{info.latest ? `v${info.latest}` : '查询失败'}{info.available && <Chip tone="accent" className="h-5 font-sans">可升级</Chip>}{info.latest && !info.available && <span className="font-sans text-xs text-fg-3">已是最新</span>}</dd>
            <dt className="text-fg-3">运行方式</dt><dd className="m-0">{info.mode}</dd>
            {health && <><dt className="text-fg-3">Git</dt><dd className="m-0 font-mono">{health.git.replace(/^git version\s*/, '') || '没找到'}</dd></>}
          </dl>
          {info.restart && info.available && (
            <div className="flex flex-col gap-2">
              <Button variant="primary" className="self-start" onClick={() => void start()} disabled={waiting}>
                {waiting ? <><Loader2 className="animate-spin" />升级中，别关这个页面…</> : <><ArrowUpCircle />升级到 v{info.latest}</>}
              </Button>
              {info.restart === 'respawn' && <p className="m-0 text-xs text-fg-3">升级后 healloop 在后台运行，日志写到数据目录的 healloop.log，原来的终端按 Ctrl+C 停不掉它。</p>}
            </div>
          )}
          {!info.restart && info.available && <Note>{info.reason}。手动升级：<Code>{info.command}</Code></Note>}
          {(error || info.error) && <Result ok={false}>{error || info.error}</Result>}
        </>
      )}
    </Block>
  )
}
