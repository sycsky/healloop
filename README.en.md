<div align="center">

<img src="docs/assets/banner.svg" alt="healloop — production errors in, verified pull requests out" width="100%" />

# healloop

**Turn production errors into pull requests you'll actually merge.**

A log-driven auto-fix agent: it starts from a real error log or a GitHub issue, triages it, reproduces it, fixes it, verifies it, attacks its own fix, reviews the change — and hands you a pull request with the evidence attached.

[![Reproduce first](https://img.shields.io/badge/%F0%9F%A7%AA-REPRODUCE%20FIRST-5b63f0?style=for-the-badge&logoColor=white)](docs/guide.en.md#reproduce-before-fixing)
[![Adversarial tests](https://img.shields.io/badge/%E2%9A%94%EF%B8%8F-ADVERSARIAL%20TESTS-dc2626?style=for-the-badge&logoColor=white)](docs/guide.en.md#adversarial-tests)
[![AI review](https://img.shields.io/badge/%F0%9F%94%8D-AI%20REVIEW-7c3aed?style=for-the-badge&logoColor=white)](docs/guide.en.md#ai-review-before-pushing)
[![Guardrails](https://img.shields.io/badge/%F0%9F%9B%A1%EF%B8%8F-GUARDRAILS-d97706?style=for-the-badge&logoColor=white)](docs/guide.en.md#guardrails)
[![Open source](https://img.shields.io/badge/%F0%9F%8C%B1-OPEN%20SOURCE-16a34a?style=for-the-badge&logoColor=white)](LICENSE)

[![npm version](https://img.shields.io/npm/v/healloop?style=flat-square&label=npm&color=cb3837)](https://www.npmjs.com/package/healloop)
[![npm downloads](https://img.shields.io/npm/dm/healloop?style=flat-square&label=downloads&color=3b82f6)](https://www.npmjs.com/package/healloop)
[![GitHub stars](https://img.shields.io/github/stars/sycsky/healloop?style=flat-square&label=stars&color=7b83ff&logo=github&logoColor=white)](https://github.com/sycsky/healloop)
[![Node.js](https://img.shields.io/node/v/healloop?style=flat-square&label=node&color=339933)](https://nodejs.org)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/sycsky/healloop/pkgs/container/healloop)
[![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)](LICENSE)

[Quick start](#quick-start) · [Why healloop](#why-healloop) · [How it works](#how-it-works) · [Feature map](#feature-map) · [Full manual](docs/guide.en.md) · [中文](README.md)

</div>

## Why healloop

> Most AI coding tools start when a human writes a prompt. healloop starts when production breaks — and only hands you changes that have been **proven** to work.

- **Reproduce first, fix second.** Before touching application code, the AI must write a test that reproduces the production error. After the fix, healloop swaps the application code back to the old version and runs it again to confirm the test fails for the same reason. The AI saying "it's fixed" doesn't count.
- **Adversarial tests: it attacks its own fix.** Once the fix passes, a second AI that had no part in the fix writes tests trying to prove the fix is incomplete. If it breaks through, the fix is patched and the tests are committed with it as permanent regression tests.
- **Guardrails and gates, safe by default.** Diff size limit, protected paths, secret scanning, concurrency and daily cost caps, a global kill switch. PRs are the default; a direct push must pass verification, reproduction, adversarial tests and AI review.
- **Gets smarter about your repo.** Every edit you make to an AI pull request is distilled into repository fix rules on merge; approve them and later fixes follow them. Investigation scripts become repository skills.
- **Approve from chat.** Feishu (Lark), DingTalk, WeCom, Slack and Discord cards let you confirm a fix or pick an option to answer the AI's question without walking back to your desk.

> [!TIP]
> **Start with one command**: `npm install -g healloop && healloop`, then open http://127.0.0.1:8787. No repo or logs yet? Configure a model and hit 「开始自检」 (self-test): healloop generates a demo project with a bug and runs the whole triage → fix → verify → push pipeline on its own.

## How it works

```mermaid
flowchart LR
    A["Logs / Issues"] --> B["Dedup · Triage"]
    B -- "worth fixing" --> C["Write reproduction test"]
    B -- "skip / escalate" --> N["Notify · wait for human"]
    C --> D["Coding engine fixes"]
    D --> E["Guardrails · build · lint · test"]
    E -- "failed, retry up to 3 rounds" --> D
    E -- "passed" --> F["Repro check · adversarial tests · AI review"]
    F --> G["PR / direct push / notify only"]
    G --> H["Postmortem · learned rules"]
```

1. **In** — native webhooks for Sentry, Prometheus Alertmanager / Grafana alerts and the OpenTelemetry Collector, GitHub Issues, or custom JSON; repeated errors are merged so nothing is fixed or notified twice.
2. **Right** — triage decides whether the error is worth fixing; the coding engine (OpenCode or Claude Code) reproduces it first; failed build, lint or test output goes back to the engine automatically; then the reproduction check, adversarial tests and an independent AI review.
3. **Out** — open a PR, notify, or push straight to the default branch; a direct push rebases onto new commits and hands conflicts to the AI to merge, then re-runs your checks; a one-click postmortem closes the loop.

> [!NOTE]
> Reproduction, adversarial tests, review findings, AI cost — every result is written into the PR description, chat notifications and the incident page, so there is evidence to audit.

## Feature map

### From one error

- **Log ingestion**: native webhooks for **Sentry**, **Prometheus Alertmanager / Grafana alerts** and the **OpenTelemetry Collector**, plus custom JSON (batching, field mapping, HMAC verification). Repeated errors are merged automatically.
- **GitHub Issues too**: accept only issues with a trigger label, require approval first, and choose which types (bug / feature request / other) go through. Progress is written to one status comment on the issue; the issue is closed once fixed.
- **Two coding engines**: OpenCode or Claude Code, using your local login or a separate API key.
- **Triage**: any OpenAI-compatible model or the Jev decision model chooses fix / skip / escalate. Without one, everything is escalated and you can start a fix by hand.

### A closed loop of proof

- **Reproduce before fixing**: the AI first writes a test that reproduces the production error; healloop runs it against the code before and after the fix to check, and the PR says whether the error was reproduced.
- **Verification and auto-retry**: runs build, lint and test commands, and sends failures back to the engine for up to 3 rounds.
- **Adversarial tests**: after the fix passes, a second AI writes tests aimed at what the fix missed. If one fails, the fixing engine patches the gap, and the tests are committed with the fix.
- **AI review before pushing**: a fresh read-only session checks whether the root cause is fixed and whether other callers are affected; concrete findings send the fix back for one rework.
- **Guardrails**: diff size limit, protected paths, secret scanning, concurrency and daily run/cost limits, global kill switch.
- **Delivery policy**: open a PR (recommended), notify only, or push to the default branch. A direct push rebases onto new commits and lets the AI merge conflicts; if the AI can't merge or a check fails, it opens a PR instead. A failed push can be retried alone.
- **Code hosts**: GitHub (including Enterprise), GitLab (including self-hosted), Gitea / Forgejo.

### More than bug fixes

- **Requirements**: file one with "New requirement" on the incidents page, or have the assistant help you pin it down. Requirements skip triage and go through the same pipeline, then open a PR for you to merge — never a direct push.
- **Postmortems**: one click turns the incident record into a postmortem (impact, root cause, timeline, verification, prevention, follow-ups) you can copy or download as Markdown, without calling the AI.
- **Assistant**: view and operate healloop from a chat panel — look into incidents, fix again, file requirements, change repositories and log sources, add fix rules, change settings, write skills. Anything that changes something shows an approval card first; secrets are never sent to the model.

### A pleasure to run

- **Learning from your edits**: when you change an AI pull request before merging it, healloop works out the repository's conventions from your edits; once you approve them, later fixes, reviews and adversarial tests follow them.
- **Repository skills**: per-repo investigation scripts (query logs or data) offered to the engine, and the assistant can write them for you.
- **Chat notifications and approvals**: Feishu, DingTalk, WeCom, Slack and Discord; approve a fix or answer the AI's question right from the card.
- **Sign in to Claude Code in the browser**: when the server's Claude Code login expires, sign in again from the dashboard without logging in to the server.
- **Self-test**: without a repository or log source, generate a demo project with a bug and run the whole pipeline.
- **In-console upgrades**, English and Chinese UI, light and dark themes, ⌘K command palette.

## Quick start

**Requirements**: Node.js 22.13+, git, and the `opencode` or `claude` CLI signed in or with an API key; pull requests need an access token for your code host.

### Option 1: npm

```bash
npm install -g healloop
healloop
```

### Option 2: Docker

The image includes git, OpenCode and Claude Code; config, database, repository cache and engine logins all live in the `/data` volume:

```bash
git clone https://github.com/sycsky/healloop.git && cd healloop
docker compose up -d
docker compose logs healloop   # shows the generated admin password
```

Or run the published image directly:

```bash
docker run -d --name healloop -p 127.0.0.1:8787:8787 -v healloop-data:/data ghcr.io/sycsky/healloop:latest
```

The first start generates a config file and prints the admin password. Open http://127.0.0.1:8787; set `HEALLOOP_PASSWORD` before the first start to choose the password.

### Feed it your first error

1. **Settings**: pick the coding engine, save, then test the connection. Add the triage model and GitHub token if needed.
2. **Repositories**: add a git URL, bind service names, set the test command.
3. **Log sources**: create one, pick its type and save, then follow the setup guide on the page — URL and token are already filled in. For custom JSON, send errors from your service:

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

If the source has a secret, send `X-Signature: sha256=<HMAC-SHA256(secret, body)>`.

## Integrations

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

| Category | Supported |
|---|---|
| Log sources | **Sentry** · **Prometheus Alertmanager / Grafana** · **OpenTelemetry Collector** · **GitHub Issues** · custom JSON (batching, field mapping, HMAC) |
| Code hosts | **GitHub** (incl. Enterprise) · **GitLab** (incl. self-hosted) · **Gitea / Forgejo** |
| Chat | **Feishu (Lark)** · **DingTalk** · **WeCom** · **Slack** · **Discord** (approve and answer from cards) |
| Coding engines | **OpenCode** · **Claude Code** (local login or separate API key) |
| Triage model | any **OpenAI-compatible** endpoint · **Jev** decision model |

Only errors open incidents — resolved alerts and logs below ERROR are ignored. Detailed setup for every platform is in [Monitoring integrations](docs/guide.en.md#monitoring-integrations).

## Security

> [!WARNING]
> healloop really edits code and runs commands, and **there is no sandbox**. Read this before deploying.

- **No sandbox**: the coding engine, verification commands, reproduction and adversarial test commands, and the assistant all run as the user that runs healloop, with access to everything that user can read — including local credentials and the healloop data directory.
- **Prompt injection**: log content goes into the prompt, so anyone who can call your webhook can influence the agent. Set an HMAC secret and keep webhook URLs private.
- **Anyone can file a GitHub issue**: on public repositories keep approval on or set a trigger label, and read each issue before approving it.
- **Only connect repositories you trust**: engine settings in the repo (such as hooks under `.claude/`) and test scripts are executed; learned rules shape every later fix, so new rules wait for your approval.
- **Tighten permissions**: scope access tokens to the repositories being fixed, protect the default branch, and use the PR policy. Run it in a dedicated VM or container under a low-privilege account (the Docker image runs as non-root).
- **Exposing it**: it listens on localhost by default. Put it behind a TLS reverse proxy and use a strong password (failed logins are rate limited).

The full list of caveats is in [Full manual · Security](docs/guide.en.md#security).

## Full manual

Detailed configuration, rules and edge cases live in [docs/guide.en.md](docs/guide.en.md) ([中文](docs/guide.md)):

| Topic | Where to look |
|---|---|
| Setting up Sentry / Alertmanager / OTLP / GitHub Issues and how each is verified | [Monitoring integrations](docs/guide.en.md#monitoring-integrations) |
| Trigger label, approval, type scope, status comments for issues | [GitHub Issues](docs/guide.en.md#github-issues) |
| How repeated errors merge and when a new incident opens | [How repeated errors are merged](docs/guide.en.md#how-repeated-errors-are-merged) |
| Closing incidents on merge, learning from your edits | [Closing incidents when a PR is merged](docs/guide.en.md#closing-incidents-when-a-pr-is-merged) |
| Reproduction checks, adversarial test boundaries, AI review, delivery policy | [Fix pipeline](docs/guide.en.md#fix-pipeline) |
| Chat channel setup, approving and answering from messages | [Notifications and collaboration](docs/guide.en.md#notifications-and-collaboration) |
| What a postmortem contains, what the assistant can do | [Getting smarter over time](docs/guide.en.md#getting-smarter-over-time) |
| Self-test, browser sign-in for Claude Code, console upgrades, environment variables | [Operations](docs/guide.en.md#operations) |
| Development, debugging and releasing | [Development and releasing](docs/guide.en.md#development-and-releasing) |

## Development

```bash
npm run dev        # backend with reload + UI at http://127.0.0.1:5173
npm run typecheck
```

Run from source: `npm install && npm --prefix web install && npm run build && npm start`. The assistant's healloop tools do not work in dev mode; use `npm run build && npm start`.

## License

[MIT](LICENSE)

---

<div align="center">

If healloop saves you one 3 a.m. page — give it a **Star**, or drop your first production error on it.

</div>
