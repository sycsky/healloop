# healloop

[English](README.en.md)

日志驱动的自动修复 Agent：接收线上错误日志，判断是否值得修，让编码引擎改代码、跑验证，最后开 PR 等你审。

```
错误日志 → 去重 → 决策模型分诊 → 编码引擎修复 → 护栏检查 → 构建/测试 → 提交 → PR
                                      ↑______________未通过则返修______________|
```

## 功能

- **日志接入**：直接对接 Sentry、Prometheus Alertmanager / Grafana 告警、OpenTelemetry Collector，也可以推自定义 JSON（支持批量、字段映射和 HMAC 验签）；相同错误自动合并。
- **分诊**：用 OpenAI 兼容接口的模型或 Jev 决策模型判断「修复 / 跳过 / 转人工」。未配置时全部转人工，可手动触发修复。
- **两种编码引擎**：[OpenCode](https://opencode.ai) 或 [Claude Code](https://claude.com/claude-code)，可复用本机登录，也可单独配置 key。
- **护栏**：改动行数上限、禁改路径、密钥扫描、并发与每日次数/成本上限、全局停机开关。
- **验证与返修**：依次运行构建、Lint、测试命令，失败后把输出交回引擎返修，最多 3 轮。
- **先复现再修复**：AI 先写一个能复现线上错误的测试，healloop 在修复前后的代码上各跑一次独立核实，PR 里标明「已复现」或「未复现」。
- **对抗测试**：修复通过后，另派一个 AI 专门写测试找修复没覆盖到的情况；找到就让修复引擎补上，测试随修复一起提交。
- **从人工修改中学习**：AI 的 PR 被你改过再合并时，总结出这个仓库的修复规范，你确认后用于以后的修复。
- **提交策略**：开 PR（推荐）、仅通知、直推主分支。支持 GitHub（含 Enterprise）、GitLab（含自建）、Gitea / Forgejo。
- **群通知**：飞书、钉钉、企业微信、Slack、Discord，可以在消息里直接确认修复、回答 AI 的提问。
- **仓库技能**：给每个仓库配置排查脚本（查日志、查数据），修复时提供给引擎；也可以在页面里让 AI 帮你写。

## 环境要求

- Node.js 22.13 或更高
- git
- `opencode` 或 `claude` 命令行（用哪个装哪个），并已登录或准备好 API Key
- 自动开 PR 需要代码平台的访问令牌（GitHub、GitLab 或 Gitea）

## 安装与启动

```bash
npm install -g healloop
healloop
```

或从源码运行：

```bash
git clone https://github.com/sycsky/healloop.git
cd healloop
npm install
npm --prefix web install
npm run build
npm start
```

首次启动会生成配置文件，并在终端打印管理密码。打开 http://127.0.0.1:8787 登录。

### 用 Docker 运行

镜像自带 git、OpenCode 和 Claude Code，数据（配置、数据库、仓库缓存、引擎登录信息）都在 `/data` 卷里：

```bash
git clone https://github.com/sycsky/healloop.git && cd healloop
docker compose up -d
docker compose logs healloop   # 查看首次生成的管理密码
```

或者直接运行发布的镜像：

```bash
docker run -d --name healloop -p 127.0.0.1:8787:8787 -v healloop-data:/data ghcr.io/sycsky/healloop:latest
```

- 首次启动前设置环境变量 `HEALLOOP_PASSWORD` 可以指定管理密码。
- Claude Code 在仪表盘上[网页登录](#在仪表盘登录-claude-code)即可；OpenCode 在设置页选「项目隔离」并填 API Key。
- 镜像里只有 Node.js。仓库的构建、测试命令需要别的语言环境时，以它为基础再装一层，例如：

```dockerfile
FROM ghcr.io/sycsky/healloop:latest
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip && rm -rf /var/lib/apt/lists/*
USER node
```

- 容器内不能在控制台升级，拉取新镜像后重建容器即可。

## 快速上手

1. **设置**：选择编码引擎并「保存设置」，再点「测试连接」。按需填写决策模型和 GitHub Token。
2. **仓库**：添加 Git 地址，绑定服务名，填写测试命令。GitLab、Gitea 仓库在这里填访问令牌。
3. **日志源**：新建日志源，选择类型（Sentry、Alertmanager / Grafana、OpenTelemetry 或自定义 JSON），保存后按「接入说明」配置监控平台，地址和令牌已经填好。
4. 用自定义 JSON 时，让线上服务推送错误日志：

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

日志源配置了密钥时，需带请求头 `X-Signature: sha256=<HMAC-SHA256(密钥, 请求体)>`。

### 对接监控平台

| 类型 | 配置位置 | 校验方式 | 服务名取自 |
|---|---|---|---|
| Sentry | Internal Integration 的 Webhook URL + 告警规则动作；旧版自建可用 WebHooks 插件 | Client Secret 校验 `Sentry-Hook-Signature` | 项目 slug |
| Alertmanager / Grafana | `webhook_configs` 或 Grafana 的 Webhook 联系点 | `Authorization: Bearer <令牌>` | 标签 service、app、job 等 |
| OpenTelemetry | Collector 的 `otlphttp` 导出器，`encoding: json` | `Authorization: Bearer <令牌>` | 资源属性 `service.name` |
| 自定义 JSON | 自己的代码或日志采集器 | `X-Signature: sha256=<HMAC>` | 字段 `service`（可映射） |

只有错误会建事件：Sentry 的安装回调、已恢复的告警、低于 ERROR 级别的 OTLP 日志都会忽略。Sentry 事件只保留标题、环境、版本、标签和业务代码的堆栈，不会把请求头、面包屑等原样塞进提示词。

### PR 合并后自动关闭事件

在代码平台给仓库添加 Webhook，地址 `<你的地址>/api/git/webhook`，密钥与设置页「代码平台」里的一致：

- GitHub、Gitea、Forgejo：Content type 选 `application/json`，事件选 Pull requests。
- GitLab：Secret token 填密钥，触发器勾选 Merge request events。

旧地址 `/api/github/webhook` 继续可用。配了这个 Webhook，才能[从人工修改中学习](#从人工修改中学习)。

### 代码平台

仓库的平台按地址自动识别（github.com、gitlab.com、codeberg.org，以及域名里带 gitlab、gitea、forgejo 的自建实例），识别不出时在仓库设置里手动选择。

| 平台 | 令牌 | 权限 |
|---|---|---|
| GitHub | 仓库里单独填，或用设置页的全局 GitHub Token | Contents、Pull requests 读写 |
| GitHub Enterprise | 在仓库里单独填令牌（不套用全局 Token），域名不以 github. 开头时手动选 GitHub。API 走 `<域名>/api/v3` | 同上 |
| GitLab | 仓库里填 Project 或 Personal Access Token | `api`、`write_repository` |
| Gitea / Forgejo | 仓库里填应用令牌 | repository 读写 |

令牌写成 `用户名:令牌` 时原样用于 git（Gitee、Bitbucket 等要求真实用户名的平台），这类平台只推送分支，不自动开 PR。ssh 地址且不填令牌时使用本机的 ssh 密钥。

### 链路自检

配好模型之后，不用接仓库和日志，直接在仪表盘点「开始自检」就能确认整条链路是否可用。healloop 会在数据目录下生成一个带 bug 的演示项目和本地远端仓库，发一条模拟报错，走一遍真实的分诊、修复、验证和推送，最后取回推送的分支做验收。每次自检都会真实调用模型，产生少量费用。

自检覆盖不到：生产服务到 Webhook 的网络和字段映射、代码平台令牌的推送与开 PR 权限、你自己仓库的验证命令。

### 群通知

设置页「通知」里填了地址的渠道都会收到消息，保存后可以逐个点「测试」：

| 渠道 | 添加方式 | 安全设置 |
|---|---|---|
| 飞书 | 群设置 → 群机器人 → 自定义机器人 | 签名校验，或关键词 `healloop` |
| 钉钉 | 群设置 → 机器人 → 自定义 | 加签，或关键词 `healloop` |
| 企业微信 | 群聊 → 消息推送 / 群机器人 | Webhook 地址里的 key |
| Slack | Incoming Webhook | Webhook 地址 |
| Discord | 频道设置 → 整合 → Webhook | Webhook 地址 |

飞书、钉钉、Slack 的消息带按钮，企业微信和 Discord 用文字链接代替。日志内容按纯文本发送，链接、@ 和标签语法会被转义。

Claude Code 登录失效时也会发一条提醒，附仪表盘链接，点开即可[在网页上重新登录](#在仪表盘登录-claude-code)（同一次失效只发一次，30 分钟内最多一条）。

事件进入「待人工」「修复失败」「已开 PR」「已推送」「仅通知」时发送卡片消息，内容包含服务名、错误标题和原因（会发送到这些平台，疑似含密钥的内容会省略）。消息里的事件链接自动使用你登录或保存设置时访问 healloop 的地址（域名或反向代理地址），也可以在设置页手动指定。

### 在群消息里审批和回答

- 「待人工」和「修复失败」的卡片带「确认修复 / 重新修复」按钮，点开即执行，不需要登录。
- AI 修复中途遇到需要业务判断的选择时会暂停（状态「等你选择」），卡片上列出选项，点一个就在原会话里继续。需要自由输入时打开事件页回答。可在设置页关闭提问。

这些链接一次性有效、24 小时过期、只作用于对应事件。**能看到群消息的人都能点**，请只把机器人放在可信的群里。

### 重复报错怎么合并

服务名、错误信息（数字、UUID、长十六进制串忽略）和堆栈首帧相同的报错视为同一个问题。合并只累加次数，不重复修复和通知。

| 已有事件的状态 | 同样的报错再来 |
|---|---|
| 处理中、等你选择、待人工、已开 PR、分支待合并 | 一直合并 |
| 修复失败、仅通知 | 24 小时内合并 |
| 已解决、已跳过、已直接推到主分支 | 超过「去重窗口」（默认 300 秒）后新建事件 |

PR 合并后需要让事件关闭，复发时才能新建：配置[合并 Webhook](#pr-合并后自动关闭事件)，或手动点「关闭」。PR 被拒绝时也请手动关闭。

### 先复现再修复

仓库配了测试命令时，AI 修改业务代码之前要先写一个复现测试：直接调用出错的代码路径，用打桩或构造的数据模拟出错时的数据状态，不连线上数据库，也不搬线上数据（可以先用仓库技能查清出错数据的结构）。复现测试随修复一起提交，之后就是这个 bug 的回归测试。

AI 说自己复现了不算数，healloop 会独立核实：

1. 在修复后的代码上运行复现命令，必须通过。
2. 把业务代码临时换回修复前的版本，只保留测试文件，再运行一次，必须失败。
3. 失败输出要和线上报错对得上：异常类型、错误信息（数字和引号里的值不比较）、线上最深一层业务代码所在的文件。只是失败了、但原因不一样（比如测试本身写错、引用了这次新增的代码）不算复现。

核实不成立时会把原因交回 AI 修正一次。并发时序、外部服务异常、配置问题这类用测试复现不了的，AI 会说明原因，照常修复。

复现不了不会阻止修复，只影响标注：PR 和通知里写明「已复现」或「未复现」及原因；「直推主分支」只有在已复现时才会直推。可在设置页关闭。

### 对抗测试

修复通过验证和复现核实后，另开一个全新会话当「攻击者」：它没参与修复，任务只有一个，写测试证明这个修复不完整，比如别的字段为空、边界值、被改函数的其他调用方，或者修复改坏了原本正常的输入。

- 攻击者只能新建测试文件。它改动的已有文件会被还原，没有声明的新文件会被删掉，禁止修改路径里的文件不会保留。
- 测试在修复后的代码上**通过**：说明没攻破，测试随修复一起提交，作为回归测试。
- 测试**失败**：交回修复引擎原来的会话补修，测试文件以攻击者写的为准，修复引擎改了也会还原。补修后通过，标为「发现漏洞，已补修」，测试一起提交。
- 补修后仍失败，或修复引擎认为测试的预期不对（用 `<dispute>` 说明理由）：这些测试不提交，PR 里列为「有争议」并附上测试内容，交给 AI 审查和人判断；「直推主分支」改为提交分支待人工合并。

结论写在 PR、群通知和事件详情页里。需要仓库配置测试命令，每次修复多一轮 AI 调用，可在设置页关闭。攻击者的模型和思考强度跟随审查的设置。

### 从人工修改中学习

AI 开的 PR，维护者常常会改一改再合并。合并时（需要配置[合并 Webhook](#pr-合并后自动关闭事件)），healloop 对比 AI 提交的版本和合并时 PR 的最终版本，让 AI 总结出以后在这个仓库修复问题时应该遵守的做法，例如「查不到记录时抛 NotFoundError，不要返回 null」。

- 只比较 AI 改过的文件和之后在 PR 分支上提交改过的文件；PR 分支合并过主分支时，主分支带进来的改动不算。改动超过 600 行的不总结（更像重写而不是修正）。
- 原样合并的不调用 AI，不花钱；有修改时多一次只读的 AI 调用，花费计入每日成本。
- 学到的规范是**待确认**状态，会发群通知。在「仓库 → 规范」里确认、编辑或删除，也可以手动添加；只有确认过的规范才会写进修复、审查和对抗测试的提示词。
- 每个仓库最多 50 条规范，提示词里最多放最近确认的 30 条。

可在设置页关闭。

### 推送前 AI 审查

测试通过后，另开一个全新的只读会话审查改动：根因是否修掉，有没有影响其他调用方。有具体意见时让修复引擎返工一次；仍不通过（或审查本身出错）时，PR 标题带「审查未通过」并发群通知。可在设置页关闭，或为审查单独指定模型和思考强度（修复与审查的思考强度各自可配，留空用模型默认）。

「直推主分支」只有在审查通过、仓库配置了测试命令、（开启时）已复现、对抗测试没有争议时才会直推，否则改为提交分支或开 PR。AI 审查会漏问题，不能代替测试。

### 在仪表盘登录 Claude Code

服务器上的 Claude Code 登录失效（或从没登录过）时，仪表盘「系统状态」的「Claude 账号」一行会变红，侧边栏也会提示。不用登录服务器，直接在网页上重新登录：

1. 点「登录」或「重新登录」，选账号类型，点「获取登录链接」。
2. 在你自己的浏览器里打开链接，用要给 healloop 使用的账号授权。
3. 把授权页显示的授权码粘贴回来，点「完成登录」。

登录写入的是运行 healloop 的系统用户的 Claude Code 配置（项目隔离模式下是数据目录的 `cc-data`），修复和 AI 助手随后都用这个账号。链接 10 分钟内有效，授权码提交一次后作废。凭据来自环境变量（如隔离模式填了 API Key）时不提供网页登录。需要 Claude Code 支持 `claude auth` 命令，旧版本请先升级。

### 在控制台升级

设置页顶部的「版本与升级」会识别安装和启动方式，能自动升级的给出按钮。仅支持 `npm install -g` 安装且对安装目录有写权限的情况：

| 运行方式 | 升级后 |
|---|---|
| pm2、systemd（`Restart=always` 或 `on-failure`）、supervisor、NSSM/WinSW | 退出后由守护进程拉起 |
| 终端或 nohup 直接运行 | 自行启动新进程，日志写到数据目录 `healloop.log` |
| Docker、npx、源码运行、无写权限 | 不自动升级，页面给出手动命令 |

安装后会先确认新版本能加载，失败则装回原版本。有事件正在处理时不能升级。

## 配置

以下环境变量只在**首次启动**生成 `config.json` 时读取，之后请直接改该文件：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HEALLOOP_HOST` | `127.0.0.1` | 监听地址 |
| `HEALLOOP_PORT` | `8787` | 监听端口 |
| `OPENCODE_BIN` | `opencode` | OpenCode 可执行文件 |
| `OPENCODE_PORT` | `4096` | OpenCode 服务端口 |
| `HEALLOOP_PASSWORD` | 随机生成 | 管理密码 |

每次启动都读取：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HEALLOOP_HOME` | `~/.healloop` | 数据目录（配置、数据库、仓库缓存） |
| `CLAUDE_BIN` | `claude` | Claude Code 可执行文件 |

从旧名 `agent-devops` 升级：已有的 `~/.agent-devops` 目录和 `AGENT_DEVOPS_*` 变量继续有效。

## 安全须知

部署前请务必阅读。

- **没有沙箱。** 编码引擎和验证命令以运行 healloop 的系统用户身份执行，能读写该用户能访问的内容，包括本机凭据和 healloop 的数据目录。
- **登录有失败次数限制。** 同一来源 15 分钟内输错 5 次会锁定，所有来源合计 50 次会暂停登录；已登录的会话不受影响，重启服务会清零。对外开放时仍请使用强密码和 HTTPS。
- **日志内容会进入提示词。** 能向 Webhook 发请求的人，就能影响 AI 的行为（提示词注入）。请为日志源配置 HMAC 密钥，不要公开 Webhook 地址。
- **git 写操作只按命令前缀拦截**，不是安全边界。
- **复现命令和对抗测试命令由 AI 给出**，healloop 会在修复工作区里执行它们，和验证命令一样没有沙箱。
- **学到的规范会长期影响以后的修复。** 所以新规范默认待确认，请确认前读一遍。
- **只接入你信任的仓库。** 仓库里的引擎配置（如 `.claude/` 下的 hooks）和测试脚本都会被执行。
- 建议在独立的虚拟机或容器里用低权限账号运行（[Docker 镜像](#用-docker-运行)默认用非 root 用户），访问令牌只授权需要修复的仓库，主分支开启保护，提交策略用「开 PR」。
- 默认只监听本机。对外开放时请放在带 TLS 的反向代理之后。

## 开发

```bash
npm run dev        # 后端热重载 + 前端 http://127.0.0.1:5173
npm run typecheck
```

开发模式下 AI 助手的技能创作工具不可用，需要 `npm run build && npm start`。

## 发版

```bash
npm version patch
git push --follow-tags
```

推送标签后由 GitHub Actions 发布到 npm，同时构建 Docker 镜像发布到 `ghcr.io/sycsky/healloop`。

## License

[MIT](LICENSE)
