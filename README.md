<div align="center">

<img src="docs/assets/hero-en.svg" alt="healloop: the 3 a.m. production error is a proven pull request by morning" width="100%" />

<h3>You sleep. It fixes the bug.</h3>

healloop is an open-source, self-hosted auto-fix agent.<br/>
It catches errors from Sentry, Prometheus, OpenTelemetry or GitHub Issues, **writes a test that reproduces each one, fixes it, then sends a second AI to attack the fix**.<br/>
Only when all four gates pass does it open a pull request for you to merge.

```bash
npm install -g healloop && healloop
```

[![npm version](https://img.shields.io/npm/v/healloop?style=flat-square&label=npm&color=cb3837)](https://www.npmjs.com/package/healloop)
[![npm downloads](https://img.shields.io/npm/dm/healloop?style=flat-square&label=downloads&color=3b82f6)](https://www.npmjs.com/package/healloop)
[![GitHub stars](https://img.shields.io/github/stars/sycsky/healloop?style=flat-square&label=stars&color=7b83ff&logo=github&logoColor=white)](https://github.com/sycsky/healloop)
[![Node.js](https://img.shields.io/node/v/healloop?style=flat-square&label=node&color=339933)](https://nodejs.org)
[![Docker image](https://img.shields.io/badge/docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/sycsky/healloop/pkgs/container/healloop)
[![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)](LICENSE)

[Website](https://healloop.dev) · [Get started](#up-and-running-in-a-minute) · [A real run](#a-real-run-start-to-finish) · [Why trust it](#the-ai-saying-its-fixed-doesnt-count) · [What the PR looks like](#the-pull-request-you-wake-up-to) · [FAQ](#faq) · [Full manual](docs/guide.en.md) · [简体中文](docs/README.zh-CN.md)

</div>

## One error, two nights

|  | 😩 Before: you do it | 😴 Now: healloop does it |
|---|---|---|
| **Notice** | A 3 a.m. page wakes you up | Catches the error; the same error firing again and again is one incident, not a flood of pings |
| **Assess** | Dig through logs, find the code, guess the cause | Triage decides to fix, skip or escalate, with a root-cause hypothesis |
| **Reproduce** | Fake up data locally until something breaks | Writes a reproduction test and checks it fails on the old code **the same way production did** |
| **Fix** | Patch, add tests, wait for CI | Runs your build, lint and tests; when they fail, the output goes straight back for another pass |
| **Hunt for gaps** | Hope you didn't miss an edge case | A second AI writes tests to break the fix; if it does, the fix gets patched |
| **Hand off** | Chase someone for review, bleary-eyed | A card in your team chat, a pull request with the evidence attached, one click to merge |

## A real run, start to finish

This is healloop working on a small demo project, with OpenCode and DeepSeek Flash. The error came from actually calling the broken code. **Start to finish: 4 minutes 47 seconds.**

| Time | Step | What happened |
|---|---|---|
| 0:00 | **Caught** | A checkout crashes six times with `Cannot read properties of undefined (reading 'discount')`. healloop files it as one incident |
| 0:12 | **Triaged** | It reads the code and decides this is a bug worth fixing. A database timeout sent in the same batch is skipped, because no code change would help |
| 3:17 | **Reproduced** | The new test fails on the old code with the same `TypeError` as production, and passes on the fixed code |
| 4:32 | **Attacked** | A second AI that took no part in the fix finds a way to break it: an order without items still crashes |
| 4:39 | **Patched** | The fix goes back, gets patched, and passes every check again. The attacker's tests stay as regression tests |
| 4:47 | **Handed over** | A read-only review passes and the branch is pushed. The demo has no code host, so it stops there; with an access token, healloop opens the pull request |

<img src="docs/assets/incident-en.webp" alt="Incident page after this run: every pipeline step is done, the error was reproduced, the adversarial tests found a gap that was fixed, and the AI review passed" width="100%" />

<sub>The incident page after this run, in healloop 0.1.23.</sub>

<details>
<summary><b>The test that broke the first fix, and the final change</b></summary>

```js
test('order without an items collection', () => {
  assert.deepEqual(orderSummary({}), { count: 0, total: 0 })
})
```

```diff
- const count = order.items.reduce((n, item) => n + item.qty, 0)
- const subtotal = order.items.reduce((sum, item) => sum + item.price * item.qty, 0)
- return { count, total: subtotal - order.coupon.discount }
+ const items = order.items ?? []
+ const count = items.reduce((n, item) => n + item.qty, 0)
+ const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
+ return { count, total: subtotal - (order.coupon?.discount ?? 0) }
```

</details>

The website has [the same run step by step](https://healloop.dev/#run), with what each AI wrote.

## The AI saying it's fixed doesn't count

Most AI coding tools start when a human writes a prompt and stop when the AI says it's done. healloop starts from **an error that actually happened in production**, and every fix has to get through four gates. Fail any of them, and the fix goes back for another pass with the reason attached.

<img src="docs/assets/flow-en.svg" alt="healloop pipeline: an error comes in, is deduplicated and triaged, reproduced with a test, fixed, put through four gates (checks, reproduction check, adversarial tests, AI review) and shipped; failing any gate sends it back to the fix with the reason" width="100%" />

<table>
<tr>
<td width="50%" valign="top">

### ✅ Checks

Runs your repository's own build, lint and test commands, in that order. When one fails, the output goes back to the coding engine as-is for another attempt, up to 3 rounds.

</td>
<td width="50%" valign="top">

### 🧪 Reproduction check

Before touching application code, the AI has to write a test that reproduces the error. healloop doesn't take its word for it: it swaps the application code back to the pre-fix version and runs the test, which **must fail**, with the exception type, error message and failing file matching production. On the fixed code, it **must pass**.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ⚔️ Adversarial tests

Once the fix gets through, a fresh AI that **had no part in the fix** gets one job: write tests proving the fix is incomplete, such as empty fields, boundary values or other callers. If it breaks the fix, the fix gets patched, and those tests ship with it as permanent regression tests.

</td>
<td width="50%" valign="top">

### 🔍 Independent review

A new read-only session reviews the change: is the root cause really gone? Does it break other callers? Specific concerns send the fix back for one more pass; if it still fails, the PR title says so.

</td>
</tr>
</table>

> [!IMPORTANT]
> **Guardrails are on by default**: a diff size limit, protected paths, secret scanning, a concurrency limit, daily fix and cost budgets, and a global kill switch. By default healloop **opens a pull request and waits for you**. Even if you pick direct push, it only pushes when the review passed, a test command is configured, the error was reproduced and the adversarial tests aren't disputed. Otherwise it falls back to a pull request.

## The pull request you wake up to

The reproduction, adversarial test and review results are written into the PR description, and they also show up in chat notifications and on the incident page. You don't have to trust the AI. You just read the evidence.

<table>
<tr>
<td>

<sub>Example: what healloop writes into the PR description when it fixes the built-in self-test's demo project (the AI's wording differs every run)</sub>

Automated fix for incident `inc_7f3a2c`

- Service: order-service
- Error: TypeError: Cannot read properties of undefined (reading 'discount')
- Events so far: 37
- Suspected root cause: `orderSummary` assumes every order has a `coupon` and reads `coupon.discount` directly, so orders without one crash

**Reproduction: Reproduced**<br/>
Fails before the fix the same way production does (exception type TypeError, the error message, failing file src/cart.js); passes after the fix<br/>
Reproduction command: `node --test test/repro-missing-coupon.test.js`

**Adversarial tests: Gap found and fixed**<br/>
An order with `coupon: {}` (a coupon object with no `discount`) produced a total of `NaN`. The fix now handles it.<br/>
Tests committed with the fix: `test/attack-coupon-edge.test.js`

**AI review: passed**<br/>
The root cause was direct access to the optional `coupon` field. The fix handles the missing value at the entry point, leaves totals with a coupon unchanged, and doesn't affect other callers of `orderSummary`.

The check commands passed. Please review before merging.

</td>
</tr>
</table>

## Up and running in a minute

**You need**: Node.js 22.13+, git, and a Claude subscription or a model API key. healloop runs on Claude Code or OpenCode: it uses the one already on your server, and if there is none, you can install it from the console with one click. To open pull requests automatically, also have an access token for your code host.

```bash
npm install -g healloop
healloop
```

The terminal prints a link. Open it in your browser to set an admin password, and you're in. If you forget the password, run `healloop --password` to set a new one.

Installing on a server, or receiving errors from outside services such as Sentry? See [Access from outside](docs/guide.en.md#access-from-outside) and [Running in the background](docs/guide.en.md#running-in-the-background). Don't open the port to the internet directly.

> [!TIP]
> **Not sure which repo to connect yet? Watch it fix one first.** Pick a coding engine in Settings, then click **Run self-test** on the Overview page. healloop generates a demo project with a bug, sends a simulated production error, and runs the real pipeline: triage → fix → verify → review → push. None of your repositories are touched; it does call your model for real, which costs a little.

<details>
<summary><b>Run with Docker</b> (the image ships with git, Claude Code and OpenCode)</summary>

```bash
docker run -d --name healloop -p 127.0.0.1:8787:8787 -v healloop-data:/data ghcr.io/sycsky/healloop:latest
docker logs healloop   # open the link it prints to set the admin password
```

Or use the compose file in the repo:

```bash
git clone https://github.com/sycsky/healloop.git && cd healloop
docker compose up -d
```

Configuration, the database, repository caches and engine logins all live in the `/data` volume. If you forget the password, run `docker exec -it healloop healloop --password`.

</details>

<details>
<summary><b>Connect your first real error</b> (three steps)</summary>

1. **Settings**: pick a coding engine, save, then click **Test connection**. Add a triage model and a code host token if you need them.
2. **Repositories**: add the Git URL, bind service names, fill in the test command.
3. **Log sources**: create a log source and follow the setup instructions on the page. The URL and token are already filled in.

With custom JSON, have your services push their error logs:

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

If the log source has a secret, send the header `X-Signature: sha256=<HMAC-SHA256(secret, body)>`.

</details>

## Plugs into the tools you already use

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

| | Supported |
|---|---|
| **Where errors come from** | Sentry · Prometheus Alertmanager / Grafana alerts · OpenTelemetry Collector · GitHub Issues · tickets / custom events · custom JSON (batching, field mapping, HMAC signatures) |
| **Who writes the fix** | Claude Code · OpenCode (reuse the local login, or a separate API key) |
| **Who triages** | Any OpenAI-compatible model · the Jev decision model (without one, everything is escalated to a human) |
| **Where PRs go** | GitHub (incl. Enterprise) · GitLab (incl. self-managed) · Gitea / Forgejo |
| **Where messages go** | Feishu (Lark) · DingTalk · WeCom · Slack · Discord (approve and answer the AI's questions right in the card) |

GitHub Issues work as an error source too: accept only issues with a trigger label, require human approval first, or limit the issue types. Progress is written back into a single status comment, and the issue is closed once the fix lands. Setup for each platform is in [Monitoring integrations](docs/guide.en.md#monitoring-integrations).

It can take tickets from your business system too. Set up buttons such as "Fixed", "Not a bug" and "Needs info"; when the AI is done, it presses one and writes an explanation, and healloop calls your system back so that it can update the ticket. See [Tickets / custom events](docs/guide.en.md#tickets--custom-events).

## More than bug fixes

<table>
<tr>
<td width="33%" valign="top">

**📚 Learns your repo**

Every edit you make to an AI pull request is distilled into fix rules for that repository when it merges. Approve them, and later fixes, reviews and adversarial tests follow them.

</td>
<td width="33%" valign="top">

**💬 Approve from chat**

Cards in Feishu, DingTalk, WeCom, Slack and Discord: confirm a fix with a button, or answer the AI's question by picking an option, without going back to your desk.

</td>
<td width="33%" valign="top">

**📝 Feature requests, too**

File a requirement on the incidents page, or let the AI assistant help you write it up. It runs through the same pipeline and ends in a PR for you to merge, never a direct push.

</td>
</tr>
<tr>
<td width="33%" valign="top">

**🧰 Repository skills**

Give each repository investigation scripts (query logs, query data) so fixes start from evidence instead of guessing from one error line. The AI can write the scripts for you.

</td>
<td width="33%" valign="top">

**📋 One-click postmortems**

Generate a report straight from the incident history: impact, root cause, timeline, verification, prevention, follow-ups. Copy it or download Markdown. No AI call involved.

</td>
<td width="33%" valign="top">

**🤖 AI assistant**

Chat to look up incidents, re-run fixes, change repositories and log sources, or write skills. Anything that changes something asks for confirmation first, and secrets never go to the model.

</td>
</tr>
</table>

Also: a ⌘K command palette · UI in English, Simplified and Traditional Chinese, Japanese, Korean and Spanish · light and dark themes · sign Claude Code back in from the browser · one-click upgrades from the dashboard.

## Security

> [!WARNING]
> healloop really changes code and runs commands, and **by default nothing is sandboxed**. Read this section before you deploy it.

- **By default everything runs as the system user running healloop**: the coding engine, check commands, reproduction and adversarial tests, and the AI assistant can all read and write whatever that user can. Run it in a separate VM or container under a low-privilege account (the Docker image runs as non-root).
- **A Docker sandbox is available (beta)**: with Claude Code, code changes and tests can run in throwaway containers with no direct network access and no access to your credentials. It is off by default and does not cover the AI assistant. [How it works](docs/guide.en.md#docker-sandbox)
- **Logs end up in prompts**: anyone who can reach a webhook can influence the AI. Give log sources an HMAC secret and keep webhook URLs private; for issue sources on public repositories, keep human approval or a trigger label on.
- **Only connect repositories you trust**: engine configuration in the repo (such as hooks under `.claude/`) and test scripts get executed.
- **Keep permissions tight**: scope access tokens to the repositories you want fixed, protect the default branch, and use the pull request policy.
- **Don't open the port directly**: it listens on localhost by default. To reach it from outside, put it behind HTTPS and preferably let through only the addresses that receive errors. [Example configuration](docs/guide.en.md#access-from-outside)

The full list of boundaries and caveats is in [Full manual · Security](docs/guide.en.md#security).

## FAQ

<details>
<summary><b>Will it break my code?</b></summary>

By default it only opens pull requests; whether code reaches your default branch is up to you. Every change has to pass your build, lint and tests, then the reproduction check, adversarial tests and an independent review. Guardrails block changes that exceed the diff size limit, touch protected paths or look like they contain secrets. Protect your default branch as well.

</details>

<details>
<summary><b>Which languages and stacks does it support?</b></summary>

It doesn't care about the language. Claude Code or OpenCode writes the code, and verification runs your repository's own build, lint and test commands. Any project whose tests run from the command line works; the reproduction check and adversarial tests need a test command.

</details>

<details>
<summary><b>What if my repository has no tests?</b></summary>

It can still fix things, but the reproduction check and adversarial tests need a test command to run. Those pull requests say the change is untested, and they are never pushed directly to the default branch.

</details>

<details>
<summary><b>Where do my code and logs go?</b></summary>

healloop is self-hosted and keeps its data on your machine (`~/.healloop` by default, configurable with `HEALLOOP_HOME`). Anonymous usage statistics are on by default: the console tells you first, and nothing is sent for the next 24 hours. After that they are sent at most once a day and cover only the version, operating system, install method, self-test result and usage ranges, never code, logs, error contents or repository details. You can [turn them off at any time](docs/guide.en.md#anonymous-usage-statistics), or set `DO_NOT_TRACK=1`. Apart from that, healloop checks for new versions with `npm view` and otherwise only talks to services you configure: the coding engine and triage model see the relevant logs and code, your code host receives pull requests, and your team chat receives progress updates.

</details>

<details>
<summary><b>What does it cost?</b></summary>

healloop itself is free under the MIT license. The cost is your own model usage: every fix's cost is recorded on the incident page, and you can set a daily cost budget and a per-repository daily fix limit so it stops when it hits them.

</details>

<details>
<summary><b>How is this different from just using Claude Code or OpenCode?</b></summary>

They are healloop's coding engines. healloop does everything around the engine: ingesting logs, deduplication, triage, the reproduction check, adversarial tests, independent review, pull requests, chat notifications, learning your conventions and writing postmortems. Claude Code is a great knife; healloop is the process and guardrails that let it work on its own at 3 a.m. without causing trouble.

</details>

<details>
<summary><b>Will it try to fix errors that aren't worth fixing?</b></summary>

No. Only error-level logs create incidents, and resolved alerts are ignored. The triage model decides whether to fix, skip or escalate. Without a triage model, everything is escalated to a human, and you can start a fix by hand at any time.

</details>

## Docs

Detailed configuration, rules and edge cases are in the **[full manual](docs/guide.en.md)** ([中文](docs/guide.md)):

| To learn about | Read |
|---|---|
| Connecting Sentry / Alertmanager / OTLP / GitHub Issues / tickets | [Monitoring integrations](docs/guide.en.md#monitoring-integrations) · [GitHub Issues](docs/guide.en.md#github-issues) · [Tickets / custom events](docs/guide.en.md#tickets--custom-events) |
| How repeated errors are merged, closing incidents when PRs merge | [How repeated errors are merged](docs/guide.en.md#how-repeated-errors-are-merged) · [Closing incidents when a PR is merged](docs/guide.en.md#closing-incidents-when-a-pr-is-merged) |
| How reproduction is judged, adversarial test limits, AI review, push policies | [Fix pipeline](docs/guide.en.md#fix-pipeline) |
| Chat notification setup, approving and answering in messages | [Notifications and collaboration](docs/guide.en.md#notifications-and-collaboration) |
| Learning from your edits, repository skills, postmortems, the AI assistant | [Getting smarter over time](docs/guide.en.md#getting-smarter-over-time) |
| Admin password, running in the background, access from outside, Docker, self-test, upgrades, environment variables | [Operations](docs/guide.en.md#operations) |

## Contributing

```bash
npm install && npm --prefix web install
npm run dev        # backend hot reload + frontend at http://127.0.0.1:5173
npm run typecheck
```

Run from source with `npm run build && npm start`. The AI assistant's healloop tools aren't available in dev mode; build and start to use them. The release process is in [Development and releasing](docs/guide.en.md#development-and-releasing).

## License

[MIT](LICENSE)

---

<div align="center">

**If healloop saves you from even one 3 a.m. page, give it a ⭐ Star.**<br/>
<sub>Or hand it the first error in your repo right now.</sub>

</div>
