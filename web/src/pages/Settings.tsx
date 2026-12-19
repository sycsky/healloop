import { useEffect, useState } from 'react'
import { get, post, put } from '../api.js'
import { Card, Field } from '../components.js'
import UpgradeCard from './UpgradeCard.js'

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

export default function Settings({ tick }: { tick: number }) {
  const [s, setS] = useState<Record<string, string> | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState('')
  const [testOk, setTestOk] = useState(false)
  const [notice, setNotice] = useState<{ channel: string; ok: boolean; text: string } | null>(null)

  useEffect(() => { get<Record<string, string>>('/api/settings').then(setS).catch(() => {}) }, [tick])
  if (!s) return <div className="empty">加载中…</div>

  const set = (k: string, v: string) => setS({ ...s, [k]: v })
  const save = async () => {
    setErr(''); setMsg('')
    try {
      const next = await put<Record<string, string>>('/api/settings', s)
      setS(next)
      setMsg('已保存')
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存失败')
    }
  }
  const num = (k: string) => (
    <input type="number" value={s[k] ?? ''} onChange={e => set(k, e.target.value)} />
  )
  const restart = async () => {
    setErr(''); setMsg('')
    try {
      const r = await post<{ ok: boolean; running: boolean }>('/api/engine/restart')
      setMsg(r.running ? '引擎已重启，运行中' : '引擎已重启但未运行，请检查配置')
    } catch (e) { setErr(e instanceof Error ? e.message : '重启失败') }
  }
  const test = async () => {
    setTesting(true); setTestMsg('正在发送测试消息…'); setTestOk(false)
    try {
      const r = await post<{ ok: boolean; provider?: string; model?: string; reply?: string; error?: string }>('/api/engine/test')
      if (r.ok) {
        setTestOk(true)
        setTestMsg(`连接成功：${r.provider}/${r.model} 回复「${r.reply || '(空)'}」`)
      } else {
        setTestOk(false)
        setTestMsg(`连接失败：${r.error}`)
      }
    } catch (e) {
      setTestOk(false)
      setTestMsg(e instanceof Error ? e.message : '测试失败')
    } finally {
      setTesting(false)
    }
  }
  const testNotify = async (channel: string, label: string) => {
    setNotice({ channel, ok: true, text: '正在发送…' })
    try {
      const r = await post<{ ok: boolean; error?: string }>('/api/notify/test', { channel })
      setNotice({ channel, ok: r.ok, text: r.ok ? `已发送，请到${label}里查看` : `发送失败：${r.error}` })
    } catch (e) {
      setNotice({ channel, ok: false, text: e instanceof Error ? e.message : '发送失败' })
    }
  }
  const testBtn = (channel: string, label: string) => (
    <button className="btn" onClick={() => testNotify(channel, label)}>测试</button>
  )
  const noticeOf = (channel: string) => notice?.channel === channel
    ? <div className={notice.ok ? 'ok-text' : 'error-text'}>{notice.text}</div> : null
  const text = (k: string, ph = '') => (
    <input value={s[k] ?? ''} placeholder={ph} onChange={e => set(k, e.target.value)} />
  )
  const secret = (k: string) => (
    <input type="password" value={s[k] ?? ''} placeholder="已配置则显示 ***，重新输入可覆盖"
      onChange={e => set(k, e.target.value)} />
  )

  return (
    <div>
      <h1 className="page-title">设置</h1>
      <UpgradeCard />
      <Card title="决策模型">
        <Field label="类型">
          <select value={s.decision_provider ?? 'engine'} onChange={e => set('decision_provider', e.target.value)}>
            <option value="engine">编码引擎（用下方的 Claude Code / OpenCode 拉仓库代码判断）</option>
            <option value="llm">LLM 对话式（OpenAI 兼容接口，只看日志）</option>
            <option value="jev">Jev 专用决策模型（TypeSafe System One，只看日志）</option>
          </select>
        </Field>
        {(s.decision_provider ?? 'engine') === 'engine' ? (
          <>
            <div className="form-grid">
              <Field label="决策模型（留空与修复相同；OpenCode 填 provider/model）">{text('triage_model')}</Field>
              <Field label="思考强度">
                <select value={s.triage_effort ?? ''} onChange={e => set('triage_effort', e.target.value)}>
                  <option value="">默认（用模型自带设置）</option>
                  {EFFORTS.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </Field>
              <Field label="超时（秒）">{num('triage_timeout_sec')}</Field>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              每个事件先拉取仓库默认分支的最新代码，由编码引擎只读阅读相关代码，判断是代码缺陷（自动修复）、
              不是缺陷（跳过）还是需要人工。花费计入每日成本预算。
            </div>
          </>
        ) : s.decision_provider === 'jev' ? (
          <>
            <Field label="决策端点（完整 URL）">{text('jev_endpoint', 'https://openrouter.ai/api/alpha/decisions')}</Field>
            <div className="form-grid">
              <Field label="模型 ID">{text('jev_model', 'typesafe/jev-1.14')}</Field>
              <Field label="API Key">{secret('jev_api_key')}</Field>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              Jev 走专用决策端点（非 chat 补全），返回结构化决策、输出生成 0 token。
              OpenRouter：端点 /api/alpha/decisions + OpenRouter key + 模型 typesafe/jev-1.14；
              TypeSafe 原生：https://api.typesafe.ai/v1/systemone + TypeSafe key + jev-1.14.0。
            </div>
          </>
        ) : (
          <>
            <div className="form-grid">
              <Field label="Base URL">{text('llm_base_url', 'https://api.openai.com/v1')}</Field>
              <Field label="模型">{text('llm_model', 'gpt-4o-mini / deepseek-chat …')}</Field>
            </div>
            <Field label="API Key">{secret('llm_api_key')}</Field>
          </>
        )}
        <div className="muted" style={{ fontSize: 12 }}>未配置时事件转「待人工」，可在事件详情页手动触发修复。</div>
      </Card>
      <Card title="代码平台">
        <Field label="GitHub Token（全局默认，GitHub 仓库没单独填令牌时使用；需 Contents 与 Pull requests 读写）">{secret('github_token')}</Field>
        <Field label="合并 Webhook 密钥（PR / 合并请求合并后自动关闭事件，GitHub、GitLab、Gitea 共用）">{secret('github_webhook_secret')}</Field>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.7 }}>
          Webhook 地址：<span className="mono">{location.origin}/api/git/webhook</span><br />
          GitHub / Gitea / Forgejo：仓库 Settings → Webhooks，Content type 选 application/json，Secret 填上面的密钥，事件选 Pull requests。<br />
          GitLab：仓库 Settings → Webhooks，Secret token 填上面的密钥，触发器勾选 Merge request events。<br />
          GitLab、Gitea 和 GitHub Enterprise 的访问令牌在「仓库」页面按仓库填写。
        </div>
      </Card>
      <Card title="编码引擎" extra={<span className="btn-row"><button className="btn" onClick={test} disabled={testing}>{testing ? '测试中…' : '测试连接'}</button><button className="btn" onClick={restart}>重启引擎</button></span>}>
        <Field label="引擎（测试连接 / 重启按已保存的设置执行）">
          <select value={s.engine ?? 'opencode'} onChange={e => set('engine', e.target.value)}>
            <option value="opencode">OpenCode</option>
            <option value="claude">Claude Code</option>
          </select>
        </Field>
        {s.engine === 'claude' ? (
          <>
            <Field label="配置模式">
              <select value={s.cc_mode ?? 'global'} onChange={e => set('cc_mode', e.target.value)}>
                <option value="global">复用本机 Claude Code（读全局配置与已登录账号）</option>
                <option value="isolated">项目隔离（独立 key/数据，不影响全局）</option>
              </select>
            </Field>
            {s.cc_mode === 'isolated' && (
              <>
                <Field label="API Key">{secret('cc_api_key')}</Field>
                <Field label="Base URL（官方 API 留空）">{text('cc_base_url')}</Field>
              </>
            )}
            <Field label="模型（别名或完整 ID，留空用默认模型）">{text('cc_model', 'sonnet')}</Field>
          </>
        ) : (
          <>
            <Field label="配置模式">
              <select value={s.oc_mode ?? 'global'} onChange={e => set('oc_mode', e.target.value)}>
                <option value="global">复用全局 opencode（读全局配置与已登录凭据）</option>
                <option value="isolated">项目隔离（独立 provider/key/数据，不影响全局）</option>
              </select>
            </Field>
            {(s.oc_mode ?? 'global') === 'isolated' ? (
              <>
                <div className="form-grid">
                  <Field label="Provider ID">{text('oc_provider', 'openrouter')}</Field>
                  <Field label="模型 ID">{text('oc_model', 'anthropic/claude-sonnet-4.5')}</Field>
                </div>
                <Field label="Base URL">{text('oc_base_url', 'https://openrouter.ai/api/v1')}</Field>
                <Field label="API Key">{secret('oc_api_key')}</Field>
                <Field label="npm 适配器（OpenAI 兼容接口用默认值）">{text('oc_npm', '@ai-sdk/openai-compatible')}</Field>
                <div className="muted" style={{ fontSize: 12 }}>
                  隔离模式：配置写入项目数据目录，opencode 不读你的全局配置、auth 数据独立，互不影响。改完点「重启引擎」生效。
                </div>
              </>
            ) : (
              <Field label="模型覆盖（provider/model，留空用全局默认模型）">{text('opencode_model', 'anthropic/claude-sonnet-4-5')}</Field>
            )}
          </>
        )}
        {testMsg && <div className={testOk ? 'ok-text' : 'error-text'} style={{ marginTop: 8 }}>{testMsg}</div>}
      </Card>
      <Card title="通知">
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
          填了地址的渠道都会收到通知。改完先「保存设置」再测试。待人工、修复失败、PR 待审查、修复已推送和仅通知的事件会发消息，
          Claude Code 登录失效时也会提醒。消息里的「确认修复」「选项」按钮免登录即可执行，请只把机器人放在可信的群里。
        </div>
        <div className="channel">
          <div className="channel-title">飞书{testBtn('feishu', '飞书群')}</div>
          <div className="form-grid">
            <Field label="群机器人 Webhook 地址">{secret('feishu_webhook')}</Field>
            <Field label="签名密钥（开启了「签名校验」时填写）">{secret('feishu_secret')}</Field>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>群设置 → 群机器人 → 添加「自定义机器人」。安全设置选「签名校验」，或把自定义关键词设为 healloop。</div>
          {noticeOf('feishu')}
        </div>
        <div className="channel">
          <div className="channel-title">钉钉{testBtn('dingtalk', '钉钉群')}</div>
          <div className="form-grid">
            <Field label="群机器人 Webhook 地址">{secret('dingtalk_webhook')}</Field>
            <Field label="加签密钥（SEC 开头，安全设置选「加签」时填写）">{secret('dingtalk_secret')}</Field>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>群设置 → 机器人 → 添加机器人 → 自定义。安全设置选「加签」，或把自定义关键词设为 healloop。</div>
          {noticeOf('dingtalk')}
        </div>
        <div className="channel">
          <div className="channel-title">企业微信{testBtn('wecom', '企业微信群')}</div>
          <Field label="群机器人 Webhook 地址（https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…）">{secret('wecom_webhook')}</Field>
          <div className="muted" style={{ fontSize: 12 }}>群聊 → 右上角 → 消息推送 / 群机器人 → 添加。消息以 Markdown 发送，操作用文字链接代替按钮。</div>
          {noticeOf('wecom')}
        </div>
        <div className="form-grid">
          <div className="channel">
            <div className="channel-title">Slack{testBtn('slack', 'Slack 频道')}</div>
            <Field label="Incoming Webhook 地址（https://hooks.slack.com/services/…）">{secret('slack_webhook')}</Field>
            {noticeOf('slack')}
          </div>
          <div className="channel">
            <div className="channel-title">Discord{testBtn('discord', 'Discord 频道')}</div>
            <Field label="频道 Webhook 地址（频道设置 → 整合 → Webhook）">{secret('discord_webhook')}</Field>
            {noticeOf('discord')}
          </div>
        </div>
        <Field label="消息链接地址（一般留空，自动使用你访问本页的地址）">{text('public_url', s.seen_url || location.origin)}</Field>
      </Card>
      <Card title="流水线">
        <div className="form-grid">
          <Field label="去重窗口（秒，只影响已了结事件的复发判断）">{num('dedup_window_sec')}</Field>
          <Field label="最大并发修复">{num('max_concurrent')}</Field>
          <Field label="修复超时（秒）">{num('fix_timeout_sec')}</Field>
          <Field label="验证超时（秒）">{num('verify_timeout_sec')}</Field>
          <Field label="单次改动行数上限">{num('max_diff_lines')}</Field>
          <Field label="每日成本预算（美元，0 不限）">{num('daily_cost_budget')}</Field>
        </div>
        <Field label="AI 拿不准时向你提问">
          <select value={s.allow_questions ?? '1'} onChange={e => set('allow_questions', e.target.value)}>
            <option value="1">允许（暂停修复，等你选择后继续）</option>
            <option value="0">不允许（AI 自行判断）</option>
          </select>
        </Field>
        <Field label="先复现再修复（仓库配了测试命令时生效）">
          <select value={s.repro_enabled ?? '1'} onChange={e => set('repro_enabled', e.target.value)}>
            <option value="1">开启（AI 先写复现测试，healloop 在修复前后各跑一次核实）</option>
            <option value="0">关闭</option>
          </select>
        </Field>
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
          复现不了不会阻止修复，只在 PR 和通知里标注「未复现」，并且不会直推主分支。核实不成立时会让 AI 修正一次。
        </div>
        <Field label="对抗测试（仓库配了测试命令时生效）">
          <select value={s.attack_enabled ?? '1'} onChange={e => set('attack_enabled', e.target.value)}>
            <option value="1">开启（修复通过验证后，另派一个 AI 专门写测试找漏洞）</option>
            <option value="0">关闭</option>
          </select>
        </Field>
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
          攻击者只能新建测试文件。测试通过就随修复提交，作为回归测试；失败就交给修复引擎补修；补不好或修复引擎认为测试不对，就不提交这些测试，在 PR 里列为「有争议」，并且不会直推主分支。每次修复会多一轮 AI 调用。
        </div>
        <Field label="从人工修改中学习（需要配置合并 Webhook）">
          <select value={s.learn_enabled ?? '1'} onChange={e => set('learn_enabled', e.target.value)}>
            <option value="1">开启（PR 被修改后合并时，总结出修复规范，等你确认）</option>
            <option value="0">关闭</option>
          </select>
        </Field>
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
          原样合并的不花钱；有修改时多一次只读的 AI 调用。规范在「仓库 → 规范」里确认、编辑，确认后才会用于以后的修复。
        </div>
        <div className="form-grid">
          <Field label="推送前 AI 审查">
            <select value={s.review_enabled ?? '1'} onChange={e => set('review_enabled', e.target.value)}>
              <option value="1">开启（未通过则不直推主分支，并通知你）</option>
              <option value="0">关闭</option>
            </select>
          </Field>
          <Field label="审查模型（留空与修复相同；OpenCode 填 provider/model）">{text('review_model')}</Field>
          <Field label="修复思考强度">
            <select value={s.fix_effort ?? ''} onChange={e => set('fix_effort', e.target.value)}>
              <option value="">默认（用模型自带设置）</option>
              {EFFORTS.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          <Field label="审查思考强度">
            <select value={s.review_effort ?? ''} onChange={e => set('review_effort', e.target.value)}>
              <option value="">与修复相同</option>
              {EFFORTS.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          强度越高越慢、越贵。OpenCode 下各模型支持的档位不同，模型不支持的档位不一定生效。
        </div>
        <Field label="全局停机开关">
          <select value={s.kill_switch ?? '0'} onChange={e => set('kill_switch', e.target.value)}>
            <option value="0">关闭（流水线运行）</option>
            <option value="1">开启（暂停所有自动处理）</option>
          </select>
        </Field>
      </Card>
      {err && <div className="error-text">{err}</div>}
      {msg && <div className="ok-text">{msg}</div>}
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={save}>保存设置</button>
      </div>
    </div>
  )
}