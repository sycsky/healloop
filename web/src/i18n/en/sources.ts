import type { Entry } from './index'
import { plural } from './plural'

// 日志源：列表、接入向导、各平台接入说明、详情页
export default {
  // 连接状态
  '还没收到': 'Waiting',
  '请求被拒绝': 'Rejected',
  '请求没建事件': 'No incident created',
  '正常': 'Connected',
  '日志源已停用': 'Log source disabled',
  '打到接入地址的请求都会被拒绝。在「设置」里重新启用。': 'Requests to the ingest URL are rejected. Turn it back on under Settings.',
  '收到了请求，但被拒绝了 {status}': 'A request came in but was rejected {status}',
  '改好后再发一次，这里会自动更新': 'Fix it and send again; this updates on its own',
  '收到了请求，但里面没有要处理的报错': 'A request came in, but it had no errors to handle',
  '没有解析出报错': 'No errors found in the request',
  '连通没问题，等真正的报错来就行': 'The connection works. Now wait for a real error',
  '连通了，24 小时内收到 {n} 条报错': (v) => plural(v.n, 'Connected. 1 error in the last 24 hours', 'Connected. {n} errors in the last 24 hours'),
  '连通了，收到报错': 'Connected. Errors are coming in',
  '正在等第一条报错…': 'Waiting for the first error…',
  '按左边的步骤配置好之后，报错一进来这里就会显示，不用刷新。': 'Follow the setup steps. As soon as an error arrives it shows up here, no refresh needed.',
  '选平台': 'Platform',
  '填信息': 'Details',
  '接入并验证': 'Connect & verify',
  '接入步骤': 'Setup steps',
  '已完成@@step': 'Done',

  // 列表与向导第 1、2 步
  '最近 {time}': 'last event {time}',
  '{n} 条 / 24 小时': (v) => plural(v.count ?? v.n, '{n} error / 24 h', '{n} errors / 24 h'),
  '已删除的仓库': 'Deleted repository',
  '按服务名匹配仓库': 'Match by service name',
  '报错从这里进来。每个日志源有一个专属接入地址，填到 Sentry、告警系统或你的服务里。':
    'Errors come in here. Each log source has its own ingest URL to put into Sentry, your alerting system or your services.',
  '日志源加载失败：{error}': 'Couldn’t load log sources: {error}',
  '还没有日志源。选一个报错从哪来：': 'No log sources yet. Pick where your errors come from:',
  '请填写名称': 'Enter a name',
  '字段映射不是合法的 JSON': 'The field mapping isn’t valid JSON',
  '自己认得出就行，比如「生产 Sentry」。': 'Anything you’ll recognize, like “Production Sentry”.',
  '报错交给哪个仓库': 'Send errors to',
  '这个日志源的报错都进这个仓库，不看服务名。': 'Every error from this log source goes to this repository, whatever the service name.',
  '按日志里的服务名去匹配仓库绑定的服务。多个项目共用一个日志源时选这个。':
    'Match the service name in each log against the services bound to your repositories. Choose this when several projects share one log source.',
  '可以下一步再填': 'You can add it in the next step',
  '留空则不校验': 'Leave empty to skip verification',
  '随机生成': 'Generate',
  '字段映射（可选）': 'Field mapping (optional)',
  '字段映射': 'Field mapping',
  '字段名和默认的 service / message / level / stack 不一样时填。值支持 a.b 点路径，例如 {"message": "msg", "service": "app.name"}。':
    'Fill this in when your field names differ from the default service / message / level / stack. Values can be a.b dot paths, e.g. {"message": "msg", "service": "app.name"}.',
  '路径相对单条告警，例如 {"service": "labels.app"}。': 'Paths are relative to a single alert, e.g. {"service": "labels.app"}.',
  '换个平台': 'Change platform',
  '创建中…': 'Creating…',
  '创建，获取接入地址': 'Create and get ingest URL',
  '三步：选报错从哪来、填几项信息、把接入地址配到那边，然后在这里等第一条报错进来。':
    'Three steps: choose where errors come from, fill in a few details, and set the ingest URL on that side. Then wait here for the first error.',

  // 各平台
  '新问题首次出现或复发时推过来，带完整堆栈。SaaS 和自建都行。': 'Sends new and regressed issues with full stack traces. SaaS or self-hosted.',
  '在 Sentry 建好集成后才拿得到，下一步再填也行。用旧版 WebHooks 插件时留空。':
    'You get it once the integration exists in Sentry, so you can add it in the next step. Leave empty for the legacy WebHooks plugin.',
  '在 Sentry 建好集成后才拿得到，用旧版 WebHooks 插件时留空。 改了之后，发送方也要一起改。':
    'Shown on the integration page in Sentry. Leave empty for the legacy WebHooks plugin. If you change it, update the sender too.',
  '告警': 'Alerts',
  'Prometheus Alertmanager 或 Grafana 告警的 Webhook，每条触发中的告警算一条报错。':
    'Webhook for Prometheus Alertmanager or Grafana alerting. Each firing alert counts as one error.',
  '访问令牌': 'Access token',
  '请求头要带 Authorization: Bearer <令牌>。下一步的配置里已经帮你填好。':
    'Requests must send Authorization: Bearer <token>. The config in the next step already includes it.',
  '请求头要带 Authorization: Bearer <令牌>。「接入说明」里的配置会跟着变。 改了之后，发送方也要一起改。':
    'Requests must send Authorization: Bearer <token>. The config on the Setup tab updates to match. If you change it, update the sender too.',
  'OTel Collector 的 otlphttp 导出器。ERROR 及以上、或带异常信息的日志会建事件。':
    'The OTel Collector otlphttp exporter. Logs at ERROR or above, or with exception details, create incidents.',
  '自定义 JSON': 'Custom JSON',
  '自定义': 'Custom',
  '你的服务或日志管道直接 POST JSON。字段名不一样时可以映射。': 'Your services or log pipeline POST JSON directly. Field names can be mapped.',
  'HMAC 签名密钥': 'HMAC signing secret',
  '可选。设置后请求头要带 X-Signature: sha256=HMAC-SHA256(密钥, 请求体)。':
    'Optional. When set, requests must send X-Signature: sha256=HMAC-SHA256(secret, body).',
  '可选。设置后请求头要带 X-Signature: sha256=HMAC-SHA256(密钥, 请求体)。 改了之后，发送方也要一起改。':
    'Optional. When set, requests must send X-Signature: sha256=HMAC-SHA256(secret, body). If you change it, update the sender too.',

  // 接入说明
  'healloop 接入测试：这是一条测试报错': 'healloop connection test: this is a test error',
  '<令牌>': '<token>',
  '在 Sentry 打开 {path}，新建一个 {type}。': 'In Sentry, open {path} and create an {type}.',
  'Webhook URL 填接入地址，打开 {action}，权限里 Issue & Event 选 {read}，保存。':
    'Set the Webhook URL to the ingest URL, turn on {action}, set the Issue & Event permission to {read}, and save.',
  '接入地址': 'Ingest URL',
  '把集成页面上的 {secret} 填到这里，用来确认请求确实来自 Sentry。': 'Paste the {secret} from the integration page here. It proves requests really come from Sentry.',
  '在 {path} 里建一条告警规则，动作选「Send a notification via 你的集成名」。':
    'Under {path}, create an alert rule with the action “Send a notification via <your integration>”.',
  '新问题首次出现或复发时就会推过来。服务名取 Sentry 项目的 slug，异常、堆栈（只保留业务代码帧）、环境和版本号会一起带上。':
    'New and regressed issues are sent over. The service name is the Sentry project slug; the exception, stack trace (application frames only), environment and release come along.',
  '用的是旧版自建 Sentry（WebHooks 插件）？': 'On an older self-hosted Sentry (WebHooks plugin)?',
  '项目 {path}，启用后在 Callback URLs 填接入地址。': 'In the project, open {path}, enable it, and put the ingest URL in Callback URLs.',
  '告警规则的动作选「Send a notification via WebHooks」。这种方式不带签名，Client Secret 请留空。':
    'Set the alert rule action to “Send a notification via WebHooks”. This method is unsigned, so leave the Client Secret empty.',
  '{name}：在 alertmanager.yml 里加一个接收器，并在路由里把要修复的告警指向它。':
    '{name}: add a receiver to alertmanager.yml and route the alerts you want fixed to it.',
  'Alertmanager 配置': 'Alertmanager config',
  '或者用 {grafana}：Alerting → Contact points → 新建，Integration 选 Webhook，URL 填接入地址。':
    'Or use {grafana}: Alerting → Contact points → New, choose the Webhook integration, and set the URL to the ingest URL.',
  'Grafana 告警': 'Grafana alerting',
  '在 Optional settings 里把 Authorization Header 的 Scheme 设为 Bearer，Credentials 填 {token}。':
    'Under Optional settings, set the Authorization Header scheme to Bearer and the credentials to {token}.',
  '每条触发中的告警算一条报错，已恢复的忽略。服务名依次取标签 service、service_name、app、job、container、namespace； 错误信息取注解 summary，其次 description。日志告警（比如 Loki 规则）请把报错内容和堆栈写进 description 注解，AI 才有线索。':
    'Each firing alert counts as one error; resolved alerts are ignored. The service name comes from the first of the labels service, service_name, app, job, container, namespace; the error message from the summary annotation, then description. For log alerts (such as Loki rules), put the error text and stack trace in the description annotation so the AI has something to go on.',
  '在 OpenTelemetry Collector 里加一个 {exporter} 导出器，把日志管道接过去。只收 JSON 编码。':
    'Add an {exporter} exporter to your OpenTelemetry Collector and point your logs pipeline at it. Only JSON encoding is accepted.',
  'Collector 配置': 'Collector config',
  '可选（contrib 版）：只把 ERROR 及以上发过来，省流量': 'Optional (contrib build): only send ERROR and above to save traffic',
  '重启 Collector。': 'Restart the Collector.',
  '服务名取资源属性 service.name；错误信息取 exception.type 和 exception.message，没有时用日志正文；堆栈取 exception.stacktrace。支持 gzip。':
    'The service name comes from the service.name resource attribute; the error message from exception.type and exception.message, falling back to the log body; the stack trace from exception.stacktrace. Gzip is supported.',
  '让你的服务或日志管道把报错 POST 到接入地址。可以先用这条命令试一下（warning 级别，不会触发修复）：':
    'Have your services or log pipeline POST errors to the ingest URL. Try it first with this command (warning level, so it won’t trigger a fix):',
  '测试命令@@request': 'Test request',
  '字段：service 服务名、message 错误信息、level 级别、stack 堆栈，其余字段原样保存给 AI 参考。可以一次 POST 一个数组（最多 100 条）。 字段名不一样时在「设置」里配字段映射，值支持 a.b 点路径，例如 {example}。':
    'Fields: service (service name), message (error message), level, stack (stack trace). Other fields are kept as-is for the AI to read. You can POST an array of up to 100 at once. If your field names differ, set up a field mapping under Settings; values can be a.b dot paths, e.g. {example}.',
  '在 Sentry 的告警规则页面点「Send Test Notification」，或者让项目抛一个新异常。':
    'On the Sentry alert rule page, click “Send Test Notification”, or have the project throw a new exception.',
  'Grafana：在 Contact point 页面点「Test」。Alertmanager：用 amtool 发一条测试告警：':
    'Grafana: click “Test” on the contact point page. Alertmanager: send a test alert with amtool:',
  'healloop 接入测试': 'healloop connection test',
  '让接了 Collector 的服务打一条 ERROR 级别的日志。Collector 会攒一批再发，通常要等几秒。':
    'Have a service behind the Collector log something at ERROR level. The Collector sends in batches, so it usually takes a few seconds.',
  '在终端里运行这条命令。它是 warning 级别，会建一个事件但不会触发修复，看完可以删掉。':
    'Run this command in a terminal. It’s warning level: it creates an incident but won’t trigger a fix. You can delete the incident afterwards.',

  // 详情页
  '不校验': 'No verification',
  '校验 Bearer 令牌': 'Checks Bearer token',
  '校验 Sentry 签名': 'Checks Sentry signature',
  '校验 HMAC 签名': 'Checks HMAC signature',
  '已保存 Client Secret': 'Client Secret saved',
  '已清除': 'Cleared',
  '已填写': 'Saved',
  '修改': 'Change',
  '粘贴 Client Secret': 'Paste the Client Secret',
  '还没收到报错。接入说明在「接入说明」里。': 'No errors received yet. See the Setup tab to connect.',
  '只列最近 20 条。完整记录在每个事件的「报错」里。': 'Only the latest 20 are listed. Each incident keeps its full error record.',
  '名称不能为空': 'Name is required',
  '字段映射要是一个对象，例如 {"service": "app"}': 'The field mapping must be an object, e.g. {"service": "app"}',
  '按日志里的服务名匹配仓库绑定的服务。': 'Match the service name in each log against the services bound to your repositories.',
  '值支持 a.b 点路径，例如 {"message": "msg", "service": "app.name"}。留空用默认字段。':
    'Values can be a.b dot paths, e.g. {"message": "msg", "service": "app.name"}. Leave empty to use the default fields.',
  '启用这个日志源': 'Enable this log source',
  '启用：接收报错': 'Enabled: accepting errors',
  '已停用：打到接入地址的请求都会被拒绝': 'Disabled: requests to the ingest URL are rejected',
  '更换接入地址': 'Rotate ingest URL',
  '地址泄露时用。旧地址立刻失效，要到发送方改成新地址。': 'Use this if the URL leaks. The old URL stops working immediately, so update the sender.',
  '更换地址': 'Rotate URL',
  '删除日志源': 'Delete log source',
  '之后打到这个地址的请求都会被拒绝。已经收到的报错和事件会保留。': 'Requests to this URL will be rejected from then on. Errors and incidents already received are kept.',
  '已更换接入地址。记得到发送方改成新地址': 'Ingest URL rotated. Remember to update the sender',
  '日志源已删除': 'Log source deleted',
  '找不到这个日志源': 'Log source not found',
  '日志源加载失败': 'Couldn’t load the log source',
  '它可能已经被删除了。': 'It may have been deleted.',
  '回到日志源列表': 'Back to log sources',
  '停用': 'Disable',
  '启用@@action': 'Enable',
  '地址里带着这个日志源专属的密钥，别贴到公开的地方。泄露了可以在「设置」里更换。':
    'The URL contains this log source’s secret key, so don’t post it anywhere public. If it leaks, rotate it under Settings.',
  '把报错发过来': 'Send errors here',
  '在 {name} 那边配置': 'Set up {name}',
  '发送方': 'the sender',
  '最近收到@@tab': 'Recent',
  '接入说明': 'Setup',
  '想马上验证？': 'Want to check now?',
  '完成接入': 'Finish setup',
  '24 小时': '24 hours',
  '条': (v) => plural(v.count, 'error', 'errors'),
  '最近收到': 'Last received',
  '创建于 {time}': 'Created {time}',
  '先跳过，稍后再验证': 'Skip for now, verify later',
  '更换接入地址？': 'Rotate the ingest URL?',
  '旧地址会立刻失效，发送方要改成新地址才能继续推送报错。': 'The old URL stops working right away. Senders must switch to the new URL to keep sending errors.',
  '更换': 'Rotate',
  '删除日志源 {name}？': 'Delete log source {name}?',

  // GitHub Issues
  '用户提的 Issue 进来修复。可以只认打了标签的、先经人工审批，处理结果会写回 Issue。':
    'Issues people file come in to be fixed. You can accept only labeled issues and require approval first; progress is written back to the issue.',
  'GitHub 那边的 Secret 填同一个值，用来确认请求来自 GitHub。下一步的说明里会再给出。':
    'Enter the same value as the Secret on GitHub, so healloop can tell requests really come from GitHub. The next step shows it again.',
  'GitHub Webhook 页面的 Secret 要和这里一致。 改了之后，发送方也要一起改。':
    'The Secret on the GitHub webhook page must match this. If you change it, change it on GitHub too.',
  '在 GitHub 仓库打开 {path}。要接多个仓库时，可以在组织的 Settings 里加一个组织级 Webhook。':
    'In the GitHub repository, open {path}. To connect several repositories, add one organization webhook under the organization’s Settings instead.',
  'Payload URL 填接入地址，Content type 选 {json}（form 也能收）。': 'Set Payload URL to the ingest URL and Content type to {json} (form works too).',
  'Secret 填这个值：': 'Set Secret to this value:',
  'Secret 留空（这里没设，GitHub 那边也要留空）。': 'Leave Secret empty (it isn’t set here, so leave it empty on GitHub too).',
  '事件选 {choice}，只勾 {issues}，保存。': 'Under events, choose {choice}, tick only {issues}, and save.',
  '确认 healloop 能用 GitHub 令牌评论和关闭 Issue。': 'Make sure healloop’s GitHub token can comment on and close issues.',
  '令牌取仓库里填的访问令牌，没填就用设置页的全局 GitHub Token。Fine-grained 令牌要额外勾上 {perm}；classic 令牌有 repo 权限就行。':
    'healloop uses the access token on the repository, or the global GitHub token in Settings if there isn’t one. A fine-grained token also needs {perm}; a classic token just needs the repo scope.',
  '一个 Issue 对应一个事件。healloop 只在 Issue 下留一条状态评论，有进展时原地更新：开了 PR 会附上链接（PR 里写了 Closes，合并后 GitHub 自动关闭 Issue），直接推到主分支时直接关闭；跳过或转人工只评论说明原因，不关 Issue。还在待审批时 Issue 被关掉，事件会自动跳过。':
    'Each issue becomes one incident. healloop leaves a single status comment on the issue and edits it as things progress: it links the PR when one opens (the PR says Closes, so GitHub closes the issue on merge), and closes the issue itself after a direct push to the default branch. Skips and escalations only explain why in the comment and leave the issue open. If the issue is closed while still awaiting approval, the incident is skipped.',
  '保存 Webhook 后 GitHub 会先发一个 ping，这里会显示「连通正常」。再新建一个 Issue（设了触发标签就打上它）试试；也可以在 Webhook 页面的 Recent Deliveries 里点 Redeliver 重发。':
    'When you save the webhook, GitHub sends a ping and this panel shows the connection works. Then open a test issue (with the trigger label, if you set one), or use Redeliver under Recent Deliveries on the webhook page.',
  '校验 GitHub 签名': 'Verifies GitHub signature',
  'Issue 交给哪个仓库': 'Send issues to',
  '按 Issue 所在仓库匹配': 'Match by issue repository',
  '这个日志源的 Issue 都进这个仓库。': 'Every issue from this log source goes to this repository.',
  '按 Issue 所在仓库的地址，去对 healloop 里地址相同的仓库。': 'Match each issue’s repository against healloop repositories with the same URL.',
  '哪些 Issue 交给 AI': 'Which issues go to the AI',
  '触发标签': 'Trigger label',
  '只处理打了这个标签的 Issue。打标签要有仓库的 triage 权限，相当于维护者先点了头。别在 Issue 模板里自动加这个标签，否则谁都能触发。':
    'Only issues with this label are handled. Adding a label takes triage access to the repository, so it works as a maintainer’s go-ahead. Don’t add this label automatically in an issue template, or anyone can trigger it.',
  '留空：所有新建的 Issue 都会进来。': 'Empty: every new issue comes in.',
  '留空则处理所有新 Issue': 'Leave empty to take every new issue',
  '先经人工审批': 'Require approval',
  'Issue 进来后先停在「待审批」，你在 healloop 或群消息里批准后才分诊和修复；不批准就跳过。':
    'New issues wait in “Awaiting approval” until you approve them in healloop or from a chat notification; only then are they triaged and fixed. Skip the ones you don’t want.',
  'Issue 进来就直接分诊和修复。': 'New issues go straight to triage and fixing.',
  '没有触发标签、也不审批时，任何人提的 Issue 都会直接交给 AI 改代码。公开仓库不建议这样设置。':
    'With no trigger label and no approval, any issue anyone files goes straight to the AI to change code. Not recommended for public repositories.',
  '哪些类型进入修复流程': 'Issue types to handle',
  '缺陷': 'Bug',
  '现有功能出错，按报错修复': 'Something broken; fixed like an error',
  '功能需求': 'Feature request',
  '新功能或改进，按需求实现，总是开 PR': 'New feature or improvement; built like a requirement, always as a PR',
  '其他': 'Other',
  '文档、重构等，按需求实现，总是开 PR': 'Docs, refactoring and so on; built like a requirement, always as a PR',
  '类型先看 Issue 类型和标签（bug、enhancement、documentation 等），看不出来时由分诊的 AI 判断。其他类型的 Issue 不建事件，或在分诊时跳过并留言说明。':
    'The type comes from the issue type and labels (bug, enhancement, documentation and so on); when those don’t say, the triage AI decides. Issues of other types don’t create incidents, or are skipped at triage with a comment explaining why.',
  '一个都没选时，所有 Issue 都会被跳过。': 'With none selected, every issue is skipped.',
  '正在等 GitHub 发来请求…': 'Waiting for a request from GitHub…',
  '按左边的步骤配置好之后，GitHub 发来的请求会显示在这里，不用刷新。': 'Follow the setup steps. Requests from GitHub show up here as soon as they arrive, no refresh needed.',
  '收到了 GitHub 的请求，没有建事件': 'A request came in from GitHub, but no incident was created',
  '连通没问题，等符合条件的 Issue 来就行': 'The connection works. Now wait for a matching issue',
  '连通了，24 小时内收到 {n} 个 Issue': (v) => plural(v.n, 'Connected. 1 issue in the last 24 hours', 'Connected. {n} issues in the last 24 hours'),
  '连通了，收到 Issue': 'Connected. Issues are coming in',
} satisfies Record<string, Entry>
