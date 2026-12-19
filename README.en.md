# healloop

[中文](README.md)

A log-driven auto-fix agent. It receives production error logs, decides whether they are worth fixing, has a coding engine change the code, runs your checks, and opens a pull request for you to review.

```
error log → dedup → triage model → coding engine → guardrails → build/test → commit → PR
                                        ↑___________ retry on failure ___________|
```

> The web UI is available in English and Chinese: it follows your browser language, and you can switch it (and the light/dark theme) from the sidebar footer or the ⌘K command palette. What healloop writes for you (prompts to the AI and the text it writes back, questions, postmortems, PRs, commit messages and chat notifications) follows the content language under Settings → Language. It defaults to Chinese; switch it to English there, or from the hint on the overview page.

## Features

- **Log ingestion**: native webhooks for Sentry, Prometheus Alertmanager / Grafana alerts and the OpenTelemetry Collector, plus custom JSON (batching, field mapping, HMAC verification). Repeated errors are merged.
- **GitHub Issues**: issues people file can be fixed too. Accept only issues with a trigger label, require approval first, and choose which types (bug / feature request / other) go through. Progress is written to one status comment on the issue; the issue is closed once fixed, and skips only comment.
- **Triage**: an OpenAI-compatible model or the Jev decision model chooses fix / skip / escalate. Without one, every incident is escalated and you can start a fix by hand.
- **Two coding engines**: [OpenCode](https://opencode.ai) or [Claude Code](https://claude.com/claude-code), using your local login or a separate API key.
- **Guardrails**: diff size limit, protected paths, secret scanning, concurrency and daily run/cost limits, global kill switch.
- **Verification**: runs build, lint and test commands, and sends failures back to the engine for up to 3 rounds.
- **Reproduce before fixing**: the AI first writes a test that reproduces the production error; healloop runs it against the code before and after the fix to check, and the PR says whether the error was reproduced.
- **Adversarial tests**: after the fix passes, a second AI writes tests aimed at what the fix missed. If one fails, the fixing engine patches the gap, and the tests are committed with the fix.
- **Learning from your edits**: when you change an AI pull request before merging it, healloop works out the repository's conventions from your edits; once you approve them, later fixes follow them.
- **Postmortems**: one click turns the incident record into a postmortem (impact, root cause, timeline, verification, prevention, follow-ups) you can copy or download as Markdown.
- **Delivery policy**: open a PR (recommended), notify only, or push to the default branch. If the default branch gets new commits during a direct-push fix, healloop rebases onto them before pushing. Conflicts go to the AI to merge (without redoing reproduction, adversarial tests or review), and the check commands run again either way; if the AI can't merge or a check fails, it opens a PR instead. When a change is committed but the push fails, “Push again” redoes just the push, without fixing again. Works with GitHub (including Enterprise), GitLab (including self-hosted) and Gitea / Forgejo.
- **Chat notifications**: Feishu (Lark), DingTalk, WeCom, Slack and Discord, with links to approve a fix or answer the AI's question from the message.
- **Repository skills**: per-repo investigation scripts (query logs or data) offered to the engine. The built-in assistant can write them for you.
- **Requirements**: file one with “New requirement” on the incidents page, or have the assistant help you pin it down and file it. Requirements skip triage and go through the same pipeline: code and tests, checks, adversarial tests, review, then a PR for you to merge. They never push to the default branch. Connect healloop's own repository and you can use it to improve healloop itself.
- **Assistant**: view and operate healloop from a chat panel: look into incidents and fix runs, fix again, file requirements, change repositories and log sources, add fix rules, change settings, write skills. Anything that changes something shows an approval card first by default and only runs once you approve; secrets are never sent to the model.

## Requirements

- Node.js 22.13+
- git
- The `opencode` or `claude` CLI, signed in or with an API key
- An access token for your code host (GitHub, GitLab or Gitea) if you want pull requests

## Install and run

```bash
npm install -g healloop
healloop
```

Or run from source:

```bash
git clone https://github.com/sycsky/healloop.git
cd healloop
npm install
npm --prefix web install
npm run build
npm start
```

The first start generates a config file and prints the admin password. Open http://127.0.0.1:8787.

### Docker

The image includes git, OpenCode and Claude Code. Everything (config, database, repository cache, engine logins) lives in the `/data` volume:

```bash
git clone https://github.com/sycsky/healloop.git && cd healloop
docker compose up -d
docker compose logs healloop   # shows the generated admin password
```

Or run the published image:

```bash
docker run -d --name healloop -p 127.0.0.1:8787:8787 -v healloop-data:/data ghcr.io/sycsky/healloop:latest
```

- Set `HEALLOOP_PASSWORD` before the first start to choose the admin password.
- Sign in to Claude Code [from the dashboard](#signing-in-to-claude-code-from-the-dashboard); for OpenCode pick isolated mode in settings and enter an API key.
- The image only has Node.js. If your build or test commands need another toolchain, extend it:

```dockerfile
FROM ghcr.io/sycsky/healloop:latest
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip && rm -rf /var/lib/apt/lists/*
USER node
```

- Upgrading from the console is not available in a container: pull the new image and recreate the container.

## Quick start

1. **Settings (设置)**: pick the coding engine, save, then test the connection. Add the triage model and GitHub token if needed.
2. **Repositories (仓库)**: add a git URL, bind service names, set the test command. GitLab and Gitea tokens go here.
3. **Log sources (日志源)**: create one, pick its type (Sentry, Alertmanager / Grafana, OpenTelemetry, GitHub Issues or custom JSON), save, and follow 「接入说明」 (setup guide), which has the URL and token filled in.
4. For custom JSON, send errors to it:

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

If the source has a secret, send `X-Signature: sha256=<HMAC-SHA256(secret, body)>`.

### Monitoring integrations

| Type | Where to configure | Verification | Service name from |
|---|---|---|---|
| Sentry | Internal Integration webhook URL + alert rule action; the legacy WebHooks plugin on older self-hosted Sentry | Client Secret checks `Sentry-Hook-Signature` | Project slug |
| Alertmanager / Grafana | `webhook_configs`, or a Grafana Webhook contact point | `Authorization: Bearer <token>` | Labels service, app, job, … |
| OpenTelemetry | Collector `otlphttp` exporter with `encoding: json` | `Authorization: Bearer <token>` | Resource attribute `service.name` |
| GitHub Issues | Repository or organization webhook with only the Issues event | Secret checks `X-Hub-Signature-256` | The issue's repository (matched by URL) |
| Custom JSON | Your code or log shipper | `X-Signature: sha256=<HMAC>` | Field `service` (mappable) |

Only errors open incidents: Sentry installation callbacks, resolved alerts and OTLP logs below ERROR are ignored. Sentry events keep only the title, environment, release, tags and in-app stack frames, so request headers and breadcrumbs don't end up in prompts.

### GitHub Issues

Each issue becomes one incident. The log source's settings decide which issues go to the AI:

- **Trigger label**: only issues with this label are handled (adding labels takes triage access to the repository). Leave it empty to take every new issue. Don't add the label automatically in an issue template.
- **Approval** (on by default): issues wait in "Awaiting approval" until you approve them in healloop or from a chat notification; only then are they triaged and fixed.
- **Types** (bug only by default): the type comes from the issue type and labels (bug, enhancement, documentation and so on); when those don't say, the triage AI decides. Bugs are fixed like errors; feature requests and other issues are built like requirements and always go through a PR. Other types don't open incidents, or are skipped at triage.

Progress is written back to the issue as a single status comment that healloop edits in place. A PR's description includes `Closes owner/repo#N`, so GitHub closes the issue on merge; after a direct push to the default branch healloop closes it. Skips and escalations only explain why in the comment and leave the issue open; only the triage AI's reasoning goes into the comment, never system errors. Reopening the issue or adding the trigger label again handles it again. Comments and closing use the same token as PRs (the repository's access token, or the global GitHub token); a fine-grained token also needs read and write access to Issues.

### Closing incidents when a PR is merged

Add a webhook on your code host pointing to `<your-url>/api/git/webhook`, with the same secret as under 「代码平台」 (code hosts) in settings:

- GitHub, Gitea, Forgejo: content type `application/json`, Pull requests event.
- GitLab: put the secret in Secret token and enable Merge request events.

The old `/api/github/webhook` address keeps working. This webhook is also what [learning from your edits](#learning-from-your-edits) relies on.

### Code hosts

The host is detected from the URL (github.com, gitlab.com, codeberg.org, and self-hosted domains containing gitlab, gitea or forgejo). Pick it by hand in the repository settings otherwise.

| Host | Token | Scopes |
|---|---|---|
| GitHub | Per repository, or the global GitHub token in settings | Contents and Pull requests read/write |
| GitHub Enterprise | Per repository (the global token is not used); pick GitHub by hand unless the domain starts with github. API at `<domain>/api/v3` | Same |
| GitLab | Project or personal access token per repository | `api`, `write_repository` |
| Gitea / Forgejo | Application token per repository | repository read/write |

A token written as `username:token` is used as-is for git (for hosts like Gitee or Bitbucket that need a real username); those hosts get a pushed branch but no automatic PR. With an ssh URL and no token, the machine's ssh keys are used.

### Self-test

Once the models are configured, click 「开始自检」 (start self-test) on the dashboard to check the whole pipeline without connecting a repository or a log source. healloop generates a demo project with a bug plus a local remote under the data directory, sends a simulated error, runs the real triage, fix, verify and push steps, then fetches the pushed branch and runs acceptance checks. Each run calls your models for real and costs a little.

The self-test does not cover: network access and field mapping from your production services to the webhook, your code host token's push and pull request permissions, or your own repository's verify commands.

### Chat notifications

Every channel with a URL under 「通知」 (notifications) on the settings page gets messages. Save, then test each one:

| Channel | How to add | Security |
|---|---|---|
| Feishu (Lark) | Group settings → Bots → Custom bot | Signature verification, or keyword `healloop` |
| DingTalk | Group settings → Bots → Custom | Signing, or keyword `healloop` |
| WeCom | Group chat → Message push / group bot | The key in the webhook URL |
| Slack | Incoming Webhook | The webhook URL |
| Discord | Channel settings → Integrations → Webhooks | The webhook URL |

Feishu, DingTalk and Slack messages have buttons; WeCom and Discord use text links instead. Log text is sent as plain text, with link, mention and tag syntax escaped.

A card is sent when an incident needs a human, fails, opens a PR, pushes a fix, or is notify-only. It includes the service name, error title and reason (these are sent to those services; text that looks like it contains secrets is omitted). Incident links use the address you were visiting when you signed in or saved settings (your domain or reverse proxy); you can override it on the settings page.

When the Claude Code login stops working, a reminder card links to the dashboard so you can [sign in again from the browser](#signing-in-to-claude-code-from-the-dashboard). It is sent once per outage and at most once every 30 minutes.

### Approving and answering from chat

- Cards for incidents that need a human or failed carry a fix button that runs on click, without signing in.
- When the AI hits a choice that needs a business decision it pauses the fix and sends the options; clicking one resumes the same session. Free-text answers require the incident page. Questions can be turned off in settings.

These links are single use, expire after 24 hours and only affect their incident. **Anyone who can read the group message can click them**, so keep the bot in a trusted group.

### How repeated errors are merged

Errors with the same service, message (numbers, UUIDs and long hex strings ignored) and top stack frame count as one problem. Merging only increments the count; nothing is fixed or notified twice.

| Existing incident | The same error again |
|---|---|
| In progress, waiting for your choice, needs a human, PR open, branch awaiting merge | Always merged |
| Failed, notify-only | Merged for 24 hours |
| Resolved, skipped, pushed straight to the main branch | A new incident after the dedup window (300s by default) |

An incident must be closed after its PR is merged for a recurrence to open a new one: configure the [merge webhook](#closing-incidents-when-a-pr-is-merged) or close it by hand. Close it by hand too if the PR is rejected.

### Reproduce before fixing

When a repository has a test command, the AI writes a reproduction test before touching application code: it calls the failing code path directly and builds the data state with stubs or constructed fixtures, without connecting to production databases or copying production data (repository skills can be used to inspect what the bad data looked like). The test is committed with the fix and becomes the regression test for the bug.

healloop does not take the AI's word for it and checks independently:

1. The reproduction command must pass on the fixed code.
2. With application code temporarily switched back to the pre-fix version and only the test files kept, it must fail.
3. The failure must match the production error: exception type, message (numbers and quoted values ignored), and the file of the deepest in-app frame. A test that fails for some other reason, such as a broken test or one that imports code added by the fix, does not count.

If the check fails, the reason goes back to the AI for one correction. Problems a test cannot reproduce, such as timing, external services or configuration, are fixed as usual with the reason stated.

A failed reproduction does not block the fix; it only changes the labels. The PR and notifications say "reproduced" or "not reproduced" with the reason, and the direct-push policy only pushes to the main branch when the error was reproduced. It can be turned off in settings.

### Adversarial tests

After the fix passes verification and the reproduction check, a fresh session acts as an attacker. It had no part in the fix, and its only job is to write tests showing the fix is incomplete: other empty fields, boundary values, other callers of the changed function, or inputs that used to work and now break.

- The attacker may only add test files. Changes to existing files are reverted, undeclared new files are deleted, and files under protected paths are not kept.
- If its tests **pass** on the fixed code, the fix held. The tests are committed with the fix as regression tests.
- If they **fail**, they go back to the fixing engine's original session to patch. The attacker's version of the test files always wins: if the fixing engine edits them, they are restored. If they pass after the patch, the result is "found a gap, patched" and the tests are committed.
- If they still fail, or the fixing engine argues the expected behaviour is wrong (with `<dispute>`), the tests are not committed. The PR lists them as disputed, with their contents, for the AI review and a person to judge, and the direct-push policy pushes a branch for manual merge instead.

The result appears in the PR, chat notifications and the incident page. It needs a test command on the repository and costs one more AI session per fix. It can be turned off in settings; the attacker uses the review model and effort settings.

### Learning from your edits

Maintainers often adjust an AI pull request before merging it. When the merge arrives (through the [merge webhook](#closing-incidents-when-a-pr-is-merged)), healloop compares the AI's commit with the final head of the pull request and asks the AI to state the conventions behind your edits, for example "throw NotFoundError when a record is missing instead of returning null".

- Only files the AI changed, and files changed by later commits on the pull request branch, are compared. Changes brought in by merging the default branch into the pull request do not count. Edits over 600 lines are skipped as a rewrite rather than a correction.
- A pull request merged unchanged costs nothing. When there are edits, one read-only AI session runs, and its cost counts towards the daily budget.
- New rules start as **pending** and a chat notification is sent. Approve, edit or delete them under 「仓库 → 规范」 (Repositories → Rules), or add your own. Only approved rules go into the fix, review and adversarial-test prompts.
- Each repository keeps up to 50 rules; prompts include the 30 most recently approved.

It can be turned off in settings.

### Postmortems

The 「事故复盘」 (postmortem) button on the incident page builds a report from what healloop already recorded, without calling the AI:

- Summary: service, severity, impact (event count, first and last seen), time to fix and time to resolve, AI cost
- Error, root cause, timeline, the change, and verification (reproduction, adversarial tests, AI review)
- Prevention: the AI's prevention note, the reproduction and adversarial tests committed with the fix, and rules learned from this pull request
- Follow-ups: unmerged pull request, not reproduced, disputed adversarial tests, the same error arriving after the merge, and so on

Times are shown in the browser's time zone. Copy the Markdown or download a `.md` file for your docs, tickets or chat. The API is `GET /api/incidents/<incident id>/postmortem`.

### AI review before pushing

After verification passes, a fresh read-only session reviews the change: is the root cause fixed, and are other callers affected. Concrete findings send the fix back for one rework; if it still fails (or the review itself errors), the PR title is marked and a chat notification is sent. Review can be turned off or given its own model in settings. Thinking effort can be set separately for fixing and review (empty = model default).

The direct-push policy only pushes to the main branch when the review passes, the repository has a test command, the error was reproduced (when that check is on) and no adversarial test is disputed; otherwise it pushes a branch or opens a PR. AI review misses things and does not replace tests.

### Signing in to Claude Code from the dashboard

When the server's Claude Code login has expired (or was never set up), the "Claude account" row under System status on the dashboard turns red and the sidebar shows a warning. You can sign in again from the browser without logging in to the server:

1. Click "Sign in" (or "Sign in again"), pick the account type, and get the sign-in link.
2. Open the link in your own browser and authorize with the account healloop should use.
3. Paste the code shown on the authorization page back into the dialog and finish.

The login is stored in the Claude Code config of the system user running healloop (`cc-data` in the data directory in isolated mode), and fixes and the AI assistant use it from then on. The link is valid for 10 minutes and each code can be submitted once. Web sign-in is not offered when credentials come from environment variables, such as an API key in isolated mode. It needs a Claude Code version with the `claude auth` command; upgrade older versions first.

### Upgrading from the console

The version card at the top of the settings page detects how healloop was installed and started, and offers a button when it can upgrade itself. This needs an `npm install -g` installation with a writable install directory:

| How it runs | After installing |
|---|---|
| pm2, systemd (`Restart=always` or `on-failure`), supervisor, NSSM/WinSW | Exits and is restarted by the supervisor |
| Terminal or nohup | Starts a new process itself, logging to `healloop.log` in the data directory |
| Docker, npx, source checkout, no write permission | No self-upgrade; the page shows the manual command |

The new version must load before the switch, otherwise the old one is reinstalled. Upgrading is refused while incidents are being processed.

## Configuration

Read only on the **first start**, when `config.json` is generated (edit that file afterwards):

| Variable | Default | Description |
|---|---|---|
| `HEALLOOP_HOST` | `127.0.0.1` | Listen address |
| `HEALLOOP_PORT` | `8787` | Listen port |
| `OPENCODE_BIN` | `opencode` | OpenCode executable |
| `OPENCODE_PORT` | `4096` | OpenCode server port |
| `HEALLOOP_PASSWORD` | random | Admin password |

Read on every start:

| Variable | Default | Description |
|---|---|---|
| `HEALLOOP_HOME` | `~/.healloop` | Data directory (config, database, repo cache) |
| `CLAUDE_BIN` | `claude` | Claude Code executable |

Upgrading from the old name `agent-devops`: an existing `~/.agent-devops` directory and `AGENT_DEVOPS_*` variables keep working.

## Security

Read this before deploying.

- **Failed logins are rate limited.** 5 failures from one source within 15 minutes lock it out, and 50 failures in total pause all logins; existing sessions keep working and a restart resets the counters. Still use a strong password and HTTPS when exposed.
- **There is no sandbox.** The coding engine and your verification commands run as the user that runs healloop, with access to everything that user can read, including local credentials and the healloop data directory.
- **Log content goes into the prompt.** Anyone who can call your webhook can influence the agent (prompt injection). Set an HMAC secret and keep webhook URLs private.
- **Anyone can file a GitHub issue.** On public repositories keep approval on or set a trigger label, and read each issue before approving it.
- **The assistant can run commands by default**, unsandboxed as well. If you don't need that, turn it off under Settings → Assistant.
- **Blocking git write commands is prefix matching**, not a security boundary.
- **The reproduction and adversarial test commands come from the AI** and healloop runs them in the fix worktree, unsandboxed like your verify commands.
- **Learned rules shape every later fix**, which is why new ones wait for your approval. Read them before approving.
- **Only connect repositories you trust.** Engine settings in the repo (such as hooks under `.claude/`) and test scripts are executed.
- Run it in a dedicated VM or container under a low-privilege account (the [Docker image](#docker) runs as a non-root user), scope access tokens to the repositories being fixed, protect the default branch, and use the PR policy.
- It listens on localhost by default. Put it behind a TLS reverse proxy before exposing it.

## Development

```bash
npm run dev        # backend with reload + UI at http://127.0.0.1:5173
npm run typecheck
```

The assistant's healloop tools do not work in dev mode; use `npm run build && npm start`.

## Releasing

```bash
npm version patch
git push --follow-tags
```

GitHub Actions publishes to npm when the tag is pushed, and builds the Docker image to `ghcr.io/sycsky/healloop`.

## License

[MIT](LICENSE)
