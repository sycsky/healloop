<div align="center">

<img src="assets/hero-zh.svg" alt="healloop：凌晨三点的报错，醒来时已是一张证据齐全的 PR" width="100%" />

<h3>你睡觉，它修 Bug。</h3>

healloop 是一个开源、自托管的自动修复 Agent。<br/>
它接住 Sentry、Prometheus、OpenTelemetry 或 GitHub Issue 里的错误，**先写测试复现，再修复，再派另一个 AI 专门攻击这次修复**。<br/>
四道关都过了，才开一张 PR 等你点 Merge。

```bash
npm install -g healloop && healloop
```

[![npm version](https://img.shields.io/npm/v/healloop?style=flat-square&label=npm&color=cb3837)](https://www.npmjs.com/package/healloop)
[![npm downloads](https://img.shields.io/npm/dm/healloop?style=flat-square&label=downloads&color=3b82f6)](https://www.npmjs.com/package/healloop)
[![GitHub stars](https://img.shields.io/github/stars/sycsky/healloop?style=flat-square&label=stars&color=7b83ff&logo=github&logoColor=white)](https://github.com/sycsky/healloop)
[![Node.js](https://img.shields.io/node/v/healloop?style=flat-square&label=node&color=339933)](https://nodejs.org)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/sycsky/healloop/pkgs/container/healloop)
[![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)](../LICENSE)

[官网](https://healloop.dev/zh/) · [一分钟跑起来](#一分钟跑起来) · [真实运行记录](#一个报错从头到尾) · [凭什么信它](#ai-说修好了不算数) · [PR 长什么样](#你会收到这样一张-pr) · [常见问题](#常见问题) · [完整手册](guide.md) · [English](../README.md)

</div>

## 一个报错，两种夜晚

|  | 😩 以前：你自己来 | 😴 现在：交给 healloop |
|---|---|---|
| **发现** | 凌晨三点被告警吵醒 | 接住报错；同一个错误反复出现只算一个事件，不重复打扰 |
| **判断** | 翻日志、找代码、猜根因 | 分诊决定修复、跳过还是转人工，并给出根因假设 |
| **复现** | 在本地凑数据，试上半天 | 先写复现测试，并核实它在旧代码上和线上**以同样的方式**失败 |
| **修复** | 改代码、补测试、等 CI | 修完跑构建、Lint、测试，挂了就带着报错自动返修 |
| **查漏** | 祈祷没漏掉边界情况 | 另一个 AI 专门写测试攻击这次修复，攻破了就补 |
| **交付** | 顶着黑眼圈找人 review | 群里收到一张卡片，PR 里证据齐全，你只需要点 Merge |

## 一个报错，从头到尾

下面是一次真实运行的记录：healloop 用 OpenCode 和 DeepSeek Flash 处理一个小演示项目，报错是真的调用出错的代码抛出来的。**全程 5 分 02 秒。**

|  | 发生了什么 |
|---|---|
| 0:00 | **接住**：结算接口连着崩了六次，报 `Cannot read properties of undefined (reading 'discount')`。healloop 把它们算成一个事件 |
| 0:15 | **分诊**：读代码后判断是代码缺陷，要修。同一批里还有一条数据库连接超时，改代码没用，直接跳过 |
| 3:06 | **复现**：新写的测试在旧代码上失败，和线上是同样的 `TypeError`；换回修好的代码就通过 |
| 4:47 | **攻击**：另一个没参与修复的 AI 找到了漏洞：订单里没有商品时，照样会崩 |
| 4:55 | **补修**：修复被退回去补好，再把检查全部跑一遍。攻击用的测试一起提交，以后就是回归测试 |
| 5:02 | **交付**：只读审查通过，分支推送出去。演示项目没有接代码平台，所以停在这一步；配好访问令牌，healloop 会直接开 PR |

<img src="assets/incident-zh.webp" alt="这次运行后的事件详情页：流水线每一步都已完成，报错已复现，对抗测试发现的漏洞已补修，AI 审查通过" width="100%" />

<sub>这次运行后的事件详情页，截图来自 healloop 0.1.23。</sub>

<details>
<summary><b>攻破第一版修复的测试，和最终的改动</b></summary>

```js
test('缺少 items 字段时按空订单处理', () => {
  assert.deepEqual(orderSummary({}), { count: 0, total: 0 })
})
```

```diff
- const count = order.items.reduce((n, item) => n + item.qty, 0)
- const subtotal = order.items.reduce((sum, item) => sum + item.price * item.qty, 0)
- return { count, total: subtotal - order.coupon.discount }
+ const items = order?.items ?? []
+ const count = items.reduce((n, item) => n + item.qty, 0)
+ const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
+ return { count, total: subtotal - (order?.coupon?.discount ?? 0) }
```

</details>

官网上有[这次运行每一步的细节](https://healloop.dev/zh/#run)，包括每个 AI 写了什么。

## AI 说修好了，不算数

大多数 AI 编程工具从「人写提示词」开始，以「AI 说完成了」结束。healloop 从**线上真实发生的错误**开始，每一次修复都要闯过四道关；任何一关没过，都会带着失败原因退回去重修。

<img src="assets/flow-zh.svg" alt="healloop 修复流水线：报错进来，去重分诊，写复现测试，修复，过四道关（验证、复现核实、对抗测试、AI 审查），交付；任何一关没过就带着原因返修" width="100%" />

<table>
<tr>
<td width="50%" valign="top">

### ✅ 验证

依次运行你仓库自己的构建、Lint、测试命令。失败了，把输出原样交回编码引擎返修，最多 3 轮。

</td>
<td width="50%" valign="top">

### 🧪 复现核实

AI 动业务代码之前，必须先写一个复现测试。healloop 不听它说，自己核实：把业务代码换回修复前的版本再跑，**必须失败**，而且异常类型、错误信息、出错文件都要和线上对得上；换回修复后的代码，**必须通过**。

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ⚔️ 对抗测试

修复过关后，另开一个**没参与修复**的 AI，只干一件事：写测试证明这次修复不完整——空字段、边界值、其他调用方。攻破了就补修；这些测试随修复一起提交，成为永久的回归测试。

</td>
<td width="50%" valign="top">

### 🔍 独立审查

再开一个全新的只读会话审查改动：根因真的修掉了吗？会不会影响别的调用方？有具体意见就返工一次；仍不通过，PR 标题会直接写明「审查未通过」。

</td>
</tr>
</table>

> [!IMPORTANT]
> **护栏默认开启**：改动行数上限、禁改路径、密钥扫描、并发上限、每日修复次数与成本预算、全局一键停机。默认**开 PR 等你合并**；就算你选了直推主分支，也只有审查通过、配了测试命令、已复现、对抗测试没有争议时才会直推，否则自动改走 PR。

## 你会收到这样一张 PR

复现、对抗测试、审查的结论都写在 PR 描述里，也会同步到群通知和事件详情页。你不用相信 AI，只需要看证据。

<table>
<tr>
<td>

<sub>示例：修复内置自检的演示项目时，healloop 写进 PR 描述的内容（AI 写的具体文字每次不同）</sub>

自动运维修复 incident `inc_7f3a2c`

- 服务: order-service
- 错误: TypeError: Cannot read properties of undefined (reading 'discount')
- 累计事件: 37
- 根因假设: `orderSummary` 默认每个订单都带 `coupon`，没用优惠券的订单在这里直接取 `coupon.discount`

**复现：已复现**<br/>
修复前失败，异常类型 TypeError、错误信息、出错文件 src/cart.js 与线上一致；修复后通过<br/>
复现命令：`node --test test/repro-missing-coupon.test.js`

**对抗测试：发现漏洞，已补修**<br/>
订单带 `coupon: {}`（有优惠券对象、没有 `discount`）时总价变成 `NaN`，已补修。<br/>
随修复提交的测试：`test/attack-coupon-edge.test.js`

**AI 审查：通过**<br/>
根因是直接访问可选字段 `coupon`。修复在入口统一处理缺省值，有优惠券时的计算结果不变，`orderSummary` 的其他调用方不受影响。

验证命令已通过。请人工审查后合并。

</td>
</tr>
</table>

## 一分钟跑起来

**你需要**：Node.js 22.13+、git，以及 Claude 订阅账号或模型的 API Key。干活的是 Claude Code 或 OpenCode：服务器上装了就直接用，没装的话在控制台里点一下就能装好。要自动开 PR，再准备一个代码平台的访问令牌。

```bash
npm install -g healloop
healloop
```

终端会打印一个链接，用浏览器打开它设置管理密码，就能进入控制台。忘了密码时运行 `healloop --password` 重新设置。

装在服务器上，或者要接收 Sentry 等外部服务的报错？看[从外网访问](guide.md#从外网访问)和[后台常驻运行](guide.md#后台常驻运行)，不要直接把端口开放到外网。

> [!TIP]
> **还没想好接哪个仓库？先看它修一次。** 在设置页选好编码引擎，回到概览点「开始自检」：healloop 会生成一个带 bug 的演示项目、发一条模拟的线上报错，然后用真实流水线走完分诊 → 修复 → 验证 → 审查 → 推送。不碰你的任何仓库，只会真实调用模型、产生少量费用。

<details>
<summary><b>用 Docker 运行</b>（镜像自带 git、Claude Code 和 OpenCode）</summary>

```bash
docker run -d --name healloop -p 127.0.0.1:8787:8787 -v healloop-data:/data ghcr.io/sycsky/healloop:latest
docker logs healloop   # 打开里面的链接，设置管理密码
```

或者用仓库里的 compose 文件：

```bash
git clone https://github.com/sycsky/healloop.git && cd healloop
docker compose up -d
```

配置、数据库、仓库缓存和引擎登录信息都在 `/data` 卷里。忘了密码时运行 `docker exec -it healloop healloop --password`。

</details>

<details>
<summary><b>接入你的第一个真实报错</b>（三步）</summary>

1. **设置**：选择编码引擎，「保存设置」后点「测试连接」；按需填写决策模型和代码平台令牌。
2. **仓库**：添加 Git 地址，绑定服务名，填写测试命令。
3. **日志源**：新建日志源，按页面上的「接入说明」配置监控平台，地址和令牌已经替你填好。

用自定义 JSON 时，让线上服务把错误日志推过来就行：

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

日志源配置了密钥时，需带请求头 `X-Signature: sha256=<HMAC-SHA256(密钥, 请求体)>`。

</details>

## 接进你已经在用的工具

<div align="center">

![Sentry](https://img.shields.io/badge/Sentry-362D59?style=flat-square&logo=sentry&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-E6522C?style=flat-square&logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-F46800?style=flat-square&logo=grafana&logoColor=white)
![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-425CC7?style=flat-square&logo=opentelemetry&logoColor=white)
![GitHub](https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white)
![GitLab](https://img.shields.io/badge/GitLab-FC6D26?style=flat-square&logo=gitlab&logoColor=white)
![Gitea](https://img.shields.io/badge/Gitea-609926?style=flat-square&logo=gitea&logoColor=white)
![Forgejo](https://img.shields.io/badge/Forgejo-6E5494?style=flat-square&logo=forgejo&logoColor=white)
![Feishu](https://img.shields.io/badge/Feishu-3370FF?style=flat-square)
![DingTalk](https://img.shields.io/badge/DingTalk-0089FF?style=flat-square)
![WeCom](https://img.shields.io/badge/WeCom-0082EF?style=flat-square)
![Slack](https://img.shields.io/badge/Slack-4A154B?style=flat-square)
![Discord](https://img.shields.io/badge/Discord-5865F2?style=flat-square&logo=discord&logoColor=white)
![Claude Code](https://img.shields.io/badge/Claude%20Code-D97757?style=flat-square&logo=claude&logoColor=white)
![OpenCode](https://img.shields.io/badge/OpenCode-111111?style=flat-square&logo=opencode&logoColor=white)

</div>

| 类别 | 支持 |
|---|---|
| **报错从哪来** | Sentry · Prometheus Alertmanager / Grafana 告警 · OpenTelemetry Collector · GitHub Issues · 工单 / 自定义事件 · 自定义 JSON（批量、字段映射、HMAC 验签） |
| **谁来修** | Claude Code · OpenCode（复用本机登录，或用独立的 API Key） |
| **谁来分诊** | 任意 OpenAI 兼容接口的模型 · Jev 决策模型（不配置时全部转人工） |
| **PR 开到哪** | GitHub（含 Enterprise）· GitLab（含自建）· Gitea / Forgejo |
| **消息发到哪** | 飞书 · 钉钉 · 企业微信 · Slack · Discord（卡片里直接审批、回答 AI 的提问） |

GitHub Issue 也能直接当报错源：可以只认带触发标签的 Issue、先经人工审批、限定类型；进展原地写回一条状态评论，修好后自动关闭 Issue。各平台怎么接见[对接监控平台](guide.md#对接监控平台)。

业务系统的工单也能交给它。你配好「已修复」「不是 Bug」「退回补充」这样的按钮，AI 处理完点一个、写好说明，healloop 自动回调业务系统去改工单状态。怎么对接见[工单 / 自定义事件](guide.md#工单--自定义事件)。

## 不止修 Bug

<table>
<tr>
<td width="33%" valign="top">

**📚 越用越懂你的仓库**

你在 AI 的 PR 上改过的每一处，合并时都会被总结成这个仓库的修复规范；你确认后，以后的修复、审查和对抗测试都会照着来。

</td>
<td width="33%" valign="top">

**💬 在群里就能批**

飞书、钉钉、企业微信、Slack、Discord 卡片直达：点按钮确认修复，选一个选项回答 AI 的提问，不用回到电脑前。

</td>
<td width="33%" valign="top">

**📝 提需求也行**

在事件页新建需求，或让 AI 助手帮你把需求写清楚。需求走同一条流水线，最后开 PR 等你合并，不会直推主分支。

</td>
</tr>
<tr>
<td width="33%" valign="top">

**🧰 仓库技能**

给每个仓库配排查脚本（查日志、查数据），修复前先找证据，而不是对着一条报错猜。脚本也可以让 AI 帮你写。

</td>
<td width="33%" valign="top">

**📋 一键事故复盘**

从处理记录直接生成复盘报告：影响、根因、时间线、验证、预防措施、待跟进。可复制或下载 Markdown，不调用 AI。

</td>
<td width="33%" valign="top">

**🤖 AI 助手**

用对话查事件、重新修复、改仓库和日志源、写技能。会改动东西的操作先弹确认卡片，密钥不会发给模型。

</td>
</tr>
</table>

还有：⌘K 命令面板 · 界面支持简体中文、繁体中文、英文、日文、韩文、西班牙文 · 浅色 / 深色主题 · 在网页上重新登录 Claude Code · 控制台一键升级。

## 安全须知

> [!WARNING]
> healloop 会真实修改代码、执行命令，而且**默认没有沙箱**。部署前请读完这一节。

- **默认以运行它的系统用户身份执行一切**：编码引擎、验证命令、复现与对抗测试、AI 助手，都能读写这个用户访问得到的东西。建议放在独立的虚拟机或容器里用低权限账号运行（Docker 镜像默认非 root）。
- **可以打开 Docker 沙箱（测试版）**：用 Claude Code 时，改代码和跑测试可以放进一次性容器，不能直接联网，也看不到你的凭据。默认关闭，不包括 AI 助手。[说明](guide.md#docker-沙箱)
- **日志会进入提示词**：能访问 Webhook 的人就能影响 AI 的行为。请为日志源配置 HMAC 密钥，不要公开 Webhook 地址；公开仓库的 Issue 源请保留人工审批或触发标签。
- **只接入你信任的仓库**：仓库里的引擎配置（如 `.claude/` 下的 hooks）和测试脚本都会被执行。
- **收紧权限**：访问令牌只授权需要修复的仓库，主分支开启保护，提交策略用「开 PR」。
- **不要直接开放端口**：默认只监听本机；要从外网访问，放在 HTTPS 后面，尽量只放行接收报错的地址。[配置示例](guide.md#从外网访问)

完整的边界与注意事项见[完整手册 · 安全须知](guide.md#安全须知)。

## 常见问题

<details>
<summary><b>它会不会把我的代码改坏？</b></summary>

默认它只开 PR，代码进不进主分支由你决定。每次改动都要先过构建、Lint、测试，再过复现核实、对抗测试和独立审查；护栏会拦下超出行数上限、碰了禁改路径或疑似带了密钥的改动。建议同时给主分支开启保护。

</details>

<details>
<summary><b>支持什么语言和技术栈？</b></summary>

不挑语言。代码由 Claude Code 或 OpenCode 来改，验证跑的是你仓库自己的构建、Lint、测试命令。能在命令行里跑测试的项目都能接；复现核实和对抗测试需要配置测试命令。

</details>

<details>
<summary><b>仓库没有测试怎么办？</b></summary>

照样能修，但复现核实和对抗测试需要测试命令才能运行。这种改动的 PR 会写明「改动未经测试」，也永远不会被直推到主分支。

</details>

<details>
<summary><b>我的代码和日志会发到哪里？</b></summary>

healloop 自托管，数据存在本机（默认 `~/.healloop`，可用 `HEALLOOP_HOME` 修改）。匿名使用统计默认开启：控制台会先告诉你，满 24 小时后才开始发，每天最多一次，只有版本、系统、安装方式、自检结果和用量区间，不含代码、日志、报错内容和仓库信息。你[随时可以关掉](guide.md#匿名使用统计)，或者设置 `DO_NOT_TRACK=1`。除此之外，healloop 只用 `npm view` 检查有没有新版本，其他对外请求只发往你自己配置的服务：编码引擎和决策模型会拿到相关的日志与代码，代码平台收到 PR，群里收到处理进展。

</details>

<details>
<summary><b>要花多少钱？</b></summary>

healloop 本身是 MIT 协议，免费。花费来自你自己的模型调用：每次修复的花费都记在事件详情里，还可以设置每日成本预算和每个仓库每天的修复次数上限，到了就停。

</details>

<details>
<summary><b>和直接用 Claude Code / OpenCode 有什么区别？</b></summary>

它们是 healloop 的编码引擎。healloop 负责引擎之外的一切：接日志、去重、分诊、复现核实、对抗测试、独立审查、开 PR、群通知、学习你的规范、生成复盘。Claude Code 是一把好刀，healloop 是让它在凌晨三点自己干活、还不出事的那套流程和护栏。

</details>

<details>
<summary><b>不值得修的报错会不会也被修一遍？</b></summary>

不会。只有错误级别的日志才会建事件，已恢复的告警会被忽略；分诊模型会判断修复、跳过还是转人工。没有配置决策模型时全部转人工，你可以随时手动触发修复。

</details>

## 文档

更细的配置、规则与边界情况都在 **[完整手册](guide.md)**（[English](guide.en.md)）：

| 想了解 | 去哪里看 |
|---|---|
| Sentry / Alertmanager / OTLP / GitHub Issues / 工单怎么接 | [对接监控平台](guide.md#对接监控平台) · [GitHub Issues](guide.md#github-issues) · [工单 / 自定义事件](guide.md#工单--自定义事件) |
| 相同报错如何合并、PR 合并后怎么自动关闭事件 | [重复报错怎么合并](guide.md#重复报错怎么合并) · [PR 合并后自动关闭事件](guide.md#pr-合并后自动关闭事件) |
| 复现怎么判定、对抗测试的边界、AI 审查、提交策略 | [修复流水线](guide.md#修复流水线) |
| 群通知配置、在消息里审批和回答 | [通知与协作](guide.md#通知与协作) |
| 从人工修改中学习、仓库技能、复盘、AI 助手 | [越用越聪明](guide.md#越用越聪明) |
| 管理密码、后台运行、外网访问、Docker、链路自检、升级、环境变量 | [运维](guide.md#运维) |

## 参与开发

```bash
npm install && npm --prefix web install
npm run dev        # 后端热重载 + 前端 http://127.0.0.1:5173
npm run typecheck
```

从源码运行：`npm run build && npm start`。开发模式下 AI 助手的 healloop 工具不可用，需要构建后运行。发版流程见[开发与发版](guide.md#开发与发版)。

## License

[MIT](../LICENSE)

---

<div align="center">

**如果 healloop 让你少被一次半夜的告警叫醒，给它点个 ⭐ Star。**<br/>
<sub>或者现在就把仓库里的第一个报错丢给它。</sub>

</div>
