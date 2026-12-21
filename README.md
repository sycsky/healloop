<div align="center">

<img src="docs/assets/banner.svg" alt="healloop — 把线上报错变成修好的 PR" width="100%" />

# healloop

**把线上报错，变成等你点 Merge 的 PR。**

日志驱动的自动修复 Agent：从线上错误日志或 GitHub Issue 出发，自动分诊、复现、修复、验证、对抗测试、审查，最后把一张有据可查的 PR 送到你面前。

[![Reproduce first](https://img.shields.io/badge/%F0%9F%A7%AA-REPRODUCE%20FIRST-5b63f0?style=for-the-badge&logoColor=white)](docs/guide.md#先复现再修复)
[![Adversarial tests](https://img.shields.io/badge/%E2%9A%94%EF%B8%8F-ADVERSARIAL%20TESTS-dc2626?style=for-the-badge&logoColor=white)](docs/guide.md#对抗测试)
[![AI review](https://img.shields.io/badge/%F0%9F%94%8D-AI%20REVIEW-7c3aed?style=for-the-badge&logoColor=white)](docs/guide.md#推送前-ai-审查)
[![Guardrails](https://img.shields.io/badge/%F0%9F%9B%A1%EF%B8%8F-GUARDRAILS-d97706?style=for-the-badge&logoColor=white)](docs/guide.md#护栏)
[![Open source](https://img.shields.io/badge/%F0%9F%8C%B1-OPEN%20SOURCE-16a34a?style=for-the-badge&logoColor=white)](LICENSE)

[![npm version](https://img.shields.io/npm/v/healloop?style=flat-square&label=npm&color=cb3837)](https://www.npmjs.com/package/healloop)
[![npm downloads](https://img.shields.io/npm/dm/healloop?style=flat-square&label=downloads&color=3b82f6)](https://www.npmjs.com/package/healloop)
[![GitHub stars](https://img.shields.io/github/stars/sycsky/healloop?style=flat-square&label=stars&color=7b83ff&logo=github&logoColor=white)](https://github.com/sycsky/healloop)
[![Node.js](https://img.shields.io/node/v/healloop?style=flat-square&label=node&color=339933)](https://nodejs.org)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/sycsky/healloop/pkgs/container/healloop)
[![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)](LICENSE)

[快速开始](#快速开始) · [为什么是 healloop](#为什么是-healloop) · [工作原理](#工作原理) · [功能地图](#功能地图) · [完整手册](docs/guide.md) · [English](README.en.md)

</div>

## 为什么是 healloop

> 大多数 AI 编程工具从「人写提示词」开始。healloop 从**线上真实发生的错误**开始——而且只把**被证明修好了**的改动交给你。

- **先复现，再修复。** 改动业务代码之前，AI 必须先写一个能复现线上错误的测试；修复后 healloop 把业务代码换回旧版本再跑一次，独立核实测试确实因同样的错误而失败。AI 说自己修好了不算数。
- **对抗测试，自己打自己。** 修复通过后，另派一个没参与修复的 AI 专门找茬，写测试证明这次修复还有漏洞。攻破了就返修，测试随修复一起提交，变成永久的回归测试。
- **护栏与门禁，默认安全。** 改动行数上限、禁改路径、密钥扫描、并发与每日成本上限、全局停机开关；默认开 PR，直推主分支必须同时通过验证、复现、对抗测试和 AI 审查。
- **越用越懂你的仓库。** 你在 AI 的 PR 上做的每一次修改，合并时都会被总结成这个仓库的修复规范，你确认后用于以后的修复；排查脚本也可以沉淀成仓库技能。
- **在群里就能批。** 飞书、钉钉、企业微信、Slack、Discord 卡片直达：点按钮确认修复、选一个选项回答 AI 的提问，不用回到电脑前。

> [!TIP]
> **一条命令开始**：`npm install -g healloop && healloop`，打开 http://127.0.0.1:8787。还没接仓库和日志？配好模型后在仪表盘点「开始自检」，healloop 会生成一个带 bug 的演示项目，自己走完分诊 → 修复 → 验证 → 推送的全流程。

## 工作原理

```mermaid
flowchart LR
    A["日志 / Issue"] --> B["去重 · 分诊"]
    B -- "值得修" --> C["写复现测试"]
    B -- "跳过 / 转人工" --> N["通知 · 等待人工"]
    C --> D["编码引擎修复"]
    D --> E["护栏 · 构建 · Lint · 测试"]
    E -- "未通过，返修（最多 3 轮）" --> D
    E -- "通过" --> F["复现核实 · 对抗测试 · AI 审查"]
    F --> G["开 PR / 直推 / 仅通知"]
    G --> H["事故复盘 · 沉淀规范"]
```

1. **进得来** — Sentry、Prometheus Alertmanager / Grafana、OpenTelemetry Collector、GitHub Issues、自定义 JSON 都能直接接入；相同错误自动合并，不重复修复、不重复打扰。
2. **修得对** — 分诊判断值不值得修；编码引擎（OpenCode / Claude Code）先复现再动手；构建、Lint、测试失败就带着报错输出自动返修；再过复现核实、对抗测试、独立 AI 审查三道关。
3. **交得稳** — 按你的策略开 PR、发通知或直推主分支；直推遇到新提交自动变基，冲突交给 AI 合并，合完重新验证；修完一键生成事故复盘。

> [!NOTE]
> 复现、对抗测试、审查意见、AI 花费……每一步的结果都会写进 PR 描述、群通知和事件详情页，审计有据可查。

## 功能地图

### 从一条报错开始

- **多源接入**：原生对接 **Sentry**、**Prometheus Alertmanager / Grafana 告警**、**OpenTelemetry Collector**，也支持自定义 JSON（批量、字段映射、HMAC 验签）；相同错误自动合并。
- **GitHub Issues 也能修**：可只认触发标签、先经人工审批、限定缺陷 / 功能需求 / 其他类型；进展原地写回一条状态评论，修好自动关闭 Issue。
- **双编码引擎**：OpenCode 或 Claude Code，可复用本机登录，也可用独立的 API Key。
- **分诊**：用任意 OpenAI 兼容接口的模型或 Jev 决策模型判断「修复 / 跳过 / 转人工」；未配置时全部转人工，随时可手动触发修复。

### 把修复做成闭环

- **先复现再修复**：AI 先写能复现线上错误的测试；healloop 在修复前、修复后两份代码上各跑一次独立核实，PR 里标明「已复现」或「未复现」。
- **验证与自动返修**：依次运行构建、Lint、测试命令，失败把输出交回引擎返修，最多 3 轮。
- **对抗测试**：修复通过后另派一个 AI 专门写测试攻击这次修复；找到漏洞就补修，测试随修复一起提交。
- **推送前 AI 审查**：全新只读会话检查根因是否修掉、有没有影响其他调用方；有具体意见就返工一次。
- **护栏**：改动行数上限、禁改路径、密钥扫描、并发与每日次数 / 成本上限、全局停机开关。
- **提交策略**：开 PR（推荐）、仅通知、直推主分支。直推遇到新提交会自动变基，冲突先交给 AI 合并；AI 合不了或验证不过就改开 PR。提交了但推送失败，可只「重新推送」。
- **代码平台**：GitHub（含 Enterprise）、GitLab（含自建）、Gitea / Forgejo。

### 不止修 Bug

- **需求**：在事件页「新建需求」，或让 AI 助手帮你把需求写清楚再提。需求不经分诊，走同一条流水线，最后开 PR 等你合并，不会直推主分支。
- **事故复盘**：一键把已有处理记录生成复盘报告（影响、根因、时间线、验证、预防措施、待跟进），可复制或下载 Markdown，不调用 AI。
- **AI 助手**：在页面右侧对话查看和操作 healloop——查事件、重新修复、提需求、改仓库与日志源、加规范、改设置、写技能。会改动东西的操作先给确认卡片；密钥不会发给模型。

### 用起来顺手

- **从人工修改中学习**：你在 AI 的 PR 上所做的修正，合并时被总结成仓库规范，确认后用于以后的修复、审查和对抗测试。
- **仓库技能**：给每个仓库配置排查脚本（查日志、查数据），修复时提供给引擎，也可以让 AI 帮你写。
- **群通知与审批**：飞书、钉钉、企业微信、Slack、Discord；卡片里直接点按钮确认修复、选选项回答 AI 提问。
- **网页登录 Claude Code**：服务器上的 Claude Code 登录失效时，直接在仪表盘重新登录，不用登录服务器。
- **链路自检**：不接仓库和日志，一键生成带 bug 的演示项目跑通整条链路。
- **控制台一键升级**、中英文界面、浅色 / 深色主题、⌘K 命令面板。

## 快速开始

**环境要求**：Node.js 22.13+、git，以及已登录或准备好 API Key 的 `opencode` / `claude` 命令行；自动开 PR 需要代码平台的访问令牌。

### 方式一：npm

```bash
npm install -g healloop
healloop
```

### 方式二：Docker

镜像自带 git、OpenCode 和 Claude Code，配置、数据库、仓库缓存和引擎登录信息都在 `/data` 卷里：

```bash
git clone https://github.com/sycsky/healloop.git && cd healloop
docker compose up -d
docker compose logs healloop   # 查看首次生成的管理密码
```

或者直接运行发布的镜像：

```bash
docker run -d --name healloop -p 127.0.0.1:8787:8787 -v healloop-data:/data ghcr.io/sycsky/healloop:latest
```

首次启动会生成配置文件并在终端打印管理密码，打开 http://127.0.0.1:8787 登录；首次启动前设置 `HEALLOOP_PASSWORD` 可以指定密码。

### 接入你的第一个错误

1. **设置**：选择编码引擎并「保存设置」，再点「测试连接」；按需填写决策模型和 GitHub Token。
2. **仓库**：添加 Git 地址，绑定服务名，填写测试命令。
3. **日志源**：新建日志源，选择类型并保存，再按页面上的「接入说明」配置监控平台——地址和令牌已经填好。用自定义 JSON 时，让线上服务推送错误日志：

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

日志源配置了密钥时，需带请求头 `X-Signature: sha256=<HMAC-SHA256(密钥, 请求体)>`。

## 接入与集成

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
| 日志源 | **Sentry** · **Prometheus Alertmanager / Grafana** · **OpenTelemetry Collector** · **GitHub Issues** · 自定义 JSON（批量、字段映射、HMAC 验签） |
| 代码平台 | **GitHub**（含 Enterprise）· **GitLab**（含自建）· **Gitea / Forgejo** |
| 群通知 | **飞书** · **钉钉** · **企业微信** · **Slack** · **Discord**（卡片内审批、回答提问） |
| 编码引擎 | **OpenCode** · **Claude Code**（本机登录或独立 API Key） |
| 决策模型 | 任意 **OpenAI 兼容接口** · **Jev** 决策模型 |

只有错误会建事件，已恢复的告警、低于 ERROR 级别的日志等会被忽略。各平台的详细配置见[对接监控平台](docs/guide.md#对接监控平台)。

## 安全须知

> [!WARNING]
> healloop 会真实修改代码、执行命令，而且**没有沙箱**。部署前请务必读完这一节。

- **没有沙箱**：编码引擎、验证命令、复现命令、对抗测试命令和 AI 助手都以运行 healloop 的系统用户身份执行，能读写该用户访问得到的一切，包括本机凭据和 healloop 数据目录。
- **提示词注入**：日志内容会进入提示词，能访问 Webhook 的人就能影响 AI 的行为。请为日志源配置 HMAC 密钥，不要公开 Webhook 地址。
- **GitHub Issue 谁都能提**：公开仓库请保留人工审批或设置触发标签，批准前先读一遍 Issue 内容。
- **只接入你信任的仓库**：仓库里的引擎配置（如 `.claude/` 下的 hooks）和测试脚本都会被执行；学到的规范会长期影响以后的修复，新规范默认待确认。
- **收紧权限**：访问令牌只授权需要修复的仓库，主分支开启保护，提交策略用「开 PR」；建议在独立的虚拟机或容器里用低权限账号运行（Docker 镜像默认非 root）。
- **对外暴露**：默认只监听本机。对外开放时请放在带 TLS 的反向代理之后，并使用强密码（登录失败有次数限制）。

完整的边界与注意事项见[完整手册 · 安全须知](docs/guide.md#安全须知)。

## 完整手册

更细的配置、规则与边界情况都在 [docs/guide.md](docs/guide.md)（[English](docs/guide.en.md)）：

| 想了解 | 去哪里看 |
|---|---|
| Sentry / Alertmanager / OTLP / GitHub Issues 怎么接、如何校验 | [对接监控平台](docs/guide.md#对接监控平台) |
| Issue 触发标签、人工审批、类型范围、状态评论怎么写 | [GitHub Issues](docs/guide.md#github-issues) |
| 相同报错如何合并、什么时候新建事件 | [重复报错怎么合并](docs/guide.md#重复报错怎么合并) |
| PR 合并后自动关闭事件、从人工修改中学习 | [PR 合并后自动关闭事件](docs/guide.md#pr-合并后自动关闭事件) |
| 复现核实怎么判定、对抗测试的边界、AI 审查、提交策略 | [修复流水线](docs/guide.md#修复流水线) |
| 群通知各渠道配置、消息内审批与回答 | [通知与协作](docs/guide.md#通知与协作) |
| 复盘报告包含什么、AI 助手能做什么 | [越用越聪明](docs/guide.md#越用越聪明) |
| 链路自检、网页登录 Claude Code、控制台升级、环境变量 | [运维](docs/guide.md#运维) |
| 开发调试与发版 | [开发与发版](docs/guide.md#开发与发版) |

## 开发

```bash
npm run dev        # 后端热重载 + 前端 http://127.0.0.1:5173
npm run typecheck
```

从源码运行：`npm install && npm --prefix web install && npm run build && npm start`。开发模式下 AI 助手的 healloop 工具不可用，需要 `npm run build && npm start`。

## License

[MIT](LICENSE)

---

<div align="center">

如果 healloop 让你少被一条半夜的告警叫醒——点个 **Star**，或者把仓库里的第一个报错丢给它。

</div>
