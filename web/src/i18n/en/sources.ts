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
  '按接入步骤配置好之后，报错一进来这里就会显示，不用刷新。': 'Follow the setup steps. As soon as an error arrives it shows up here, no refresh needed.',
  '选平台': 'Platform',
  '填信息': 'Details',
  '接入并验证': 'Connect & verify',
  '接入步骤': 'Setup steps',
  '已完成@@step': 'Done',

  // 列表与向导第 1、2 步
  '共 {n} 个日志源': (v) => plural(v.n, '{n} log source', '{n} log sources'),
  '最近 {time}': 'last event {time}',
  '{n} 条 / 24 小时': (v) => plural(v.count ?? v.n, '{n} error / 24 h', '{n} errors / 24 h'),
  '已删除的仓库': 'Deleted repository',
  '按服务名匹配仓库': 'Match by service name',
  '报错和工单从这里进来。每个日志源有一个专属接入地址，填到 Sentry、告警系统或你的服务里。':
    'Errors and tickets come in here. Each log source has its own ingest URL to put into Sentry, your alerting system or your services.',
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
  '按接入步骤配置好之后，GitHub 发来的请求会显示在这里，不用刷新。': 'Follow the setup steps. Requests from GitHub show up here as soon as they arrive, no refresh needed.',
  '收到了 GitHub 的请求，没有建事件': 'A request came in from GitHub, but no incident was created',
  '连通没问题，等符合条件的 Issue 来就行': 'The connection works. Now wait for a matching issue',
  '连通了，24 小时内收到 {n} 个 Issue': (v) => plural(v.n, 'Connected. 1 issue in the last 24 hours', 'Connected. {n} issues in the last 24 hours'),
  '连通了，收到 Issue': 'Connected. Issues are coming in',

  // 工单 / 自定义事件
  '工单 / 自定义事件': 'Tickets / custom events',
  '工单@@source': 'Tickets',
  '业务系统把工单这类要处理的事项发过来，AI 处理完从你配的按钮里点一个，带上说明回调通知对方。':
    'A business system sends tickets or anything else that needs handling. When the AI is done, it presses one of the buttons you set up and calls back with an explanation.',
  '签名密钥': 'Signing secret',
  '两边用同一个：发工单的请求要带 X-Signature 签名，healloop 回调时也用它签名。下一步的说明里会再给出。':
    'Both sides use the same one: requests that send tickets carry an X-Signature, and healloop signs its callbacks with it too. The next step shows it again.',
  '两边用同一个：发工单的请求要带 X-Signature 签名，healloop 回调时也用它签名。改了之后，对方也要一起改。':
    'Both sides use the same one: requests that send tickets carry an X-Signature, and healloop signs its callbacks with it too. If you change it, change it on the other side as well.',
  '工单交给哪个仓库': 'Send tickets to',
  '这个日志源的工单都进这个仓库，不看服务名。': 'Every ticket from this log source goes to this repository, whatever the service name.',
  '按工单里的 service 匹配仓库绑定的服务；没带或对不上的转给你处理。': 'Match each ticket’s service against the services bound to your repositories. Tickets without a match come to you.',
  '回调地址': 'Callback URL',
  '点了按钮后，healloop 把结果 POST 到这里。只认这里填的，工单里带来的地址不会用。': 'When a button is pressed, healloop POSTs the result here. Only this URL is used, never one sent in a ticket.',
  '点了按钮后，healloop 把结果 POST 到这里。可以先不填，填之前点了也发不出去。': 'When a button is pressed, healloop POSTs the result here. You can add it later, but nothing can be sent until you do.',
  '改代码前先经人工审批': 'Require approval before changing code',
  'AI 判断要改代码时先停下来，你看过它分析的根因、批准后才动手。不用改代码的工单不用审批。':
    'When the AI wants to change code, it stops until you’ve read its root cause and approved. Tickets that need no code change don’t need approval.',
  'AI 判断要改代码就直接开始修。': 'When the AI wants to change code, it starts right away.',
  '工单内容是外部用户写的。不审批时，能提工单的人就能让 AI 改代码。': 'Tickets are written by outside users. Without approval, anyone who can file a ticket can get the AI to change code.',
  '给 AI 的按钮': 'Buttons for the AI',
  '工单处理到头时，AI 从这里选一个，连同一段说明回调给对方；都不合适就转给你选。标识就是回调里的 action，对方按它改工单状态。':
    'When a ticket is done, the AI chooses one of these and calls back with an explanation. If none fits, you choose. The ID is the action in the callback, which the other side uses to update the ticket.',
  '按钮名': 'Name',
  '标识': 'ID',
  '比如：已修复': 'For example: Fixed',
  '删除按钮 {name}': 'Delete button {name}',
  '给 AI 的说明': 'Instructions for the AI',
  '什么情况选它，说明里要写什么': 'When to choose it, and what the explanation should say',
  '改动合并后才能点': 'Only after the change is merged',
  '没合并时 AI 点了也会被拦下。': 'If the AI presses it before then, it’s stopped.',
  '要人确认': 'Needs confirmation',
  'AI 选好、写好说明，你确认后才回调。': 'The AI chooses and writes the explanation; it’s sent once you confirm.',
  '添加按钮': 'Add button',
  '已修好，待发布': 'Fixed, not released',
  '不是 Bug': 'Not a bug',
  '退回补充': 'Needs info',
  '问题已经通过改代码解决时选。说明修了什么、对用户有什么影响': 'Choose this when a code change solved the problem. Say what was fixed and how it affects the user',
  '工单说的问题确实存在过，但最新代码里已经修好、只差发布时选。要能指出是哪段代码修好的；功能本来就是这样设计的不算':
    'Choose this when the problem in the ticket was real but the latest code already fixes it and only a release is missing. You must be able to point to the code that fixes it; a feature that works as designed doesn’t count',
  '功能符合预期、不用改代码时选。说明原因，并告诉用户正确的用法': 'Choose this when the feature works as intended and no code change is needed. Explain why, and tell the user how to use it',
  '信息不足、没法判断时选。列出还需要用户补充什么': 'Choose this when there isn’t enough information to decide. List what the user still needs to provide',
  '还没填回调地址，点了按钮也通知不到对方。': 'There’s no callback URL yet, so pressing a button can’t notify the other side.',
  '去填写': 'Set it',
  '「{name}」要等改动合并才能点，但还没配合并 Webhook，PR 合并了 healloop 不会知道。到「{link}」配置。':
    '“{name}” waits for a merged change, but the merge webhook isn’t set up, so healloop won’t know when a PR is merged. Set it up under {link}.',
  '回调和按钮': 'Callback and buttons',
  '启用：接收工单': 'Enabled: accepting tickets',
  '对接业务系统': 'Connect the business system',
  '张': (v) => plural(v.count, 'ticket', 'tickets'),
  '{n} 张 / 24 小时': (v) => plural(v.count ?? v.n, '{n} ticket / 24 h', '{n} tickets / 24 h'),
  '还没收到工单。怎么对接在「接入说明」里。': 'No tickets received yet. See the Setup tab to connect.',
  '没带服务名': 'no service name',
  '有新工单、或者用户补充了内容时，业务系统把它 POST 到接入地址。': 'When a ticket is filed, or the user adds something to it, have the business system POST it to the ingest URL.',
  '工单示例': 'Example ticket',
  '结算页报错': 'Checkout page shows an error',
  '用户的原话，写得越具体越好': 'What the user wrote, the more specific the better',
  '{id} 必填，title 和 content 至少有一个。同一个 id 再发来、内容变了，就重新处理。{actions} 可选，填按钮标识的数组，限定这张工单能点哪些。其他字段原样给 AI 参考。可以一次 POST 一个数组（最多 100 张）。':
    '{id} is required, and so is at least one of title and content. If the same id comes in again with different content, it’s handled again. {actions} is optional: an array of button IDs that limits which buttons this ticket can use. Other fields are passed to the AI as they are. You can POST an array of up to 100 at once.',
  '请求头要带 {header}，密钥是：': 'Requests must send {header}. The secret is:',
  '请求体': 'body',
  '准备一个接口接收回调，把它的地址填到「设置」的回调地址。点了按钮后会收到：': 'Set up an endpoint for callbacks and enter its address as the callback URL under Settings. When a button is pressed, it receives:',
  '回调示例': 'Example callback',
  '没用优惠券的订单结算时会报错，已经修好，发布后生效。': 'Checkout failed for orders without a coupon. It’s fixed and takes effect with the next release.',
  '回调带同样算法的 X-Signature，先验签再处理。': 'Callbacks carry an X-Signature made the same way; check it before doing anything.',
  '10 秒内返回 2xx 就算收到。连不上、超时或返回 5xx 会自动重试，前后约两小时；其他 4xx 不重试，直接通知你。同一次回调可能收到不止一次，用 {id} 去重。':
    'Return a 2xx within 10 seconds to confirm you got it. If the endpoint can’t be reached, times out or returns a 5xx, healloop retries for about two hours; other 4xx responses aren’t retried and you’re notified. The same callback can arrive more than once, so use {id} to ignore repeats.',
  '按 {action} 改工单状态，{text} 是写给提单人的说明。': 'Update the ticket according to {action}; {text} is the explanation for the person who filed it.',
  '改动合并不等于已经上线。「已修复」建议先对应到「已修复，待发布」这样的状态。': 'Merged doesn’t mean released. Map “Fixed” to something like “Fixed, awaiting release” first.',
  // 会放进命令行的单引号里，译文不能带单引号
  '这是一张测试工单，不用处理': 'This is a test ticket. No action needed.',
  '在终端里运行这条命令发一张测试工单。这个日志源绑定了仓库，AI 会真的分诊，花一点费用，处理完可能会直接回调。':
    'Run this command in a terminal to send a test ticket. This log source is linked to a repository, so the AI triages it for real, which costs a little, and may call back when it’s done.',
  '在终端里运行这条命令发一张测试工单。它对不上任何仓库，会停在「待人工」，不花钱；到事件页点一个按钮，就能验证回调。':
    'Run this command in a terminal to send a test ticket. It matches no repository, so it stops at “Needs a human” and costs nothing. Press a button on the incident page to check the callback.',
  '收到了请求，没有新内容要处理': 'A request came in, but nothing in it was new',
  '连通没问题，等新的工单来就行': 'The connection works. Now wait for a new ticket',
  '连通了，24 小时内收到 {n} 张工单': (v) => plural(v.n, 'Connected. 1 ticket in the last 24 hours', 'Connected. {n} tickets in the last 24 hours'),
  '连通了，收到工单': 'Connected. Tickets are coming in',
  '正在等第一张工单…': 'Waiting for the first ticket…',
  '按接入步骤对接好之后，工单一发来就会显示在这里，不用刷新。': 'Follow the setup steps. As soon as a ticket arrives it shows up here, no refresh needed.',
} satisfies Record<string, Entry>
