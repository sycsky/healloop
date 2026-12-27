# healloop full manual

[← Back to README](../README.md) · [中文](guide.md)

This is the complete manual for healloop: integrations, pipeline details, operations and security. To learn what healloop is, start with the [README](../README.md).

## Contents

- [Log sources](#log-sources)
- [Fix pipeline](#fix-pipeline)
- [Notifications and collaboration](#notifications-and-collaboration)
- [Getting smarter over time](#getting-smarter-over-time)
- [Operations](#operations)
- [Development and releasing](#development-and-releasing)

## Log sources

### Monitoring integrations

| Type | Where to configure | Verification | Service name from |
|---|---|---|---|
| Sentry | Internal Integration webhook URL + alert rule action; the legacy WebHooks plugin on older self-hosted Sentry | Client Secret checks `Sentry-Hook-Signature` | Project slug |
| Alertmanager / Grafana | `webhook_configs`, or a Grafana Webhook contact point | `Authorization: Bearer <token>` | Labels service, app, job, … |
| OpenTelemetry | Collector `otlphttp` exporter with `encoding: json` | `Authorization: Bearer <token>` | Resource attribute `service.name` |
| GitHub Issues | Repository or organization webhook with only the Issues event | Secret checks `X-Hub-Signature-256` | The issue's repository (matched by URL) |
| Tickets / custom events | Your business system's code | `X-Signature: sha256=<HMAC>` | Field `service`, or a repository chosen in the log source |
| Custom JSON | Your code or log shipper | `X-Signature: sha256=<HMAC>` | Field `service` (mappable) |

Only errors open incidents: Sentry installation callbacks, resolved alerts and OTLP logs below ERROR are ignored. Sentry events keep only the title, environment, release, tags and in-app stack frames, so request headers and breadcrumbs don't end up in prompts.

### Custom JSON

Post to `<your-url>/api/webhook/<token>`:

```bash
curl -X POST http://127.0.0.1:8787/api/webhook/<token> \
  -H 'content-type: application/json' \
  -d '{"service":"order-api","level":"error","message":"TypeError: ...","stack":"..."}'
```

Batching and field mapping are supported. If the source has a secret, send `X-Signature: sha256=<HMAC-SHA256(secret, body)>`.

When you create a log source on the dashboard, pick its type (Sentry, Alertmanager / Grafana, OpenTelemetry, GitHub Issues, tickets / custom events or custom JSON), save, and follow 「接入说明」 (setup guide), which has the URL and token filled in.

### GitHub Issues

Each issue becomes one incident. The log source's settings decide which issues go to the AI:

- **Trigger label**: only issues with this label are handled (adding labels takes triage access to the repository). Leave it empty to take every new issue. Don't add the label automatically in an issue template.
- **Approval** (on by default): issues wait in "Awaiting approval" until you approve them in healloop or from a chat notification; only then are they triaged and fixed.
- **Types** (bug only by default): the type comes from the issue type and labels (bug, enhancement, documentation and so on); when those don't say, the triage AI decides. Bugs are fixed like errors; feature requests and other issues are built like requirements and always go through a PR. Other types don't open incidents, or are skipped at triage.

Progress is written back to the issue as a single status comment that healloop edits in place. A PR's description includes `Closes owner/repo#N`, so GitHub closes the issue on merge; after a direct push to the default branch healloop closes it. Skips and escalations only explain why in the comment and leave the issue open; only the triage AI's reasoning goes into the comment, never system errors. Reopening the issue or adding the trigger label again handles it again. Comments and closing use the same token as PRs (the repository's access token, or the global GitHub token); a fine-grained token also needs read and write access to Issues.

### Tickets / custom events

A business system sends healloop things that need handling (support tickets, problem reports, failed jobs), and you give the AI a few buttons, such as "Fixed", "Not a bug" and "Needs info". The AI reads the code and fixes it if a change is needed. When the ticket is done, it chooses a button and writes an explanation, and healloop calls the business system back so that it can update the ticket. The AI never touches the business system itself; pressing these buttons is all it can do.

#### Sending tickets

POST to the log source's ingest URL with the header `X-Signature: sha256=<HMAC-SHA256(signing secret, body)>`. The body is one ticket or an array of up to 100:

```json
{
  "id": "T-1024",
  "title": "Checkout page shows an error",
  "content": "What the user wrote, the more specific the better",
  "service": "order-service",
  "url": "https://crm.example.com/tickets/T-1024",
  "actions": ["fixed", "not_bug"]
}
```

| Field | Meaning |
|---|---|
| `id` | Required. The ticket's ID in your system |
| `title`, `content` | At least one is required |
| `service` | Matched against the services bound to your repositories; not needed if the log source has a repository |
| `url` | Optional link to the ticket, shown on the incident page and in chat notifications |
| `actions` | Optional button IDs that limit which buttons this ticket can use |
| Anything else | Passed to the AI as it is |

Each `id` becomes one incident, and every ticket gets its own answer. If it duplicates another incident, the problem isn't fixed twice; see [Duplicate reports from different sources](#duplicate-reports-from-different-sources). When the same `id` comes in again:

- If the content changed, the ticket is handled again. So after "Needs info", just send the ticket again once the user has added what was missing.
- If nothing changed, it's ignored. If the last result was delivered longer ago than the dedup window (300s by default), the ticket counts as reopened and is handled again.
- An update that arrives during triage restarts triage. One that arrives while a fix is running or a PR is waiting to be merged is recorded but doesn't interrupt anything.

#### Setting up buttons

Each button has a name, an ID (the `action` in the callback) and instructions for the AI, plus two switches:

- **Only after the change is merged**: if the AI chooses it before then, it's stopped and the ticket comes to you. On by default for "Fixed".
- **Needs confirmation**: the AI chooses the button and writes the explanation, and the callback goes out only after you confirm on the incident page, where you can edit it first. On by default for "Not a bug", because a wrong call there could mean nobody looks at a real bug again.

#### When the AI presses a button

| Situation | What happens |
|---|---|
| Triage finds that no code change is needed, or there isn't enough information | The AI presses a button |
| Triage finds that code must change | The fix starts once you approve it; you can turn approval off in the log source |
| The PR is merged, or the change was pushed straight to the default branch | The AI presses a button |
| While fixing, the AI finds that no code change is needed | The AI chooses a button and you confirm it |
| The AI isn't confident enough, no button fits, or the explanation looks like it contains a secret | It waits for you |
| The fix failed, the budget is used up, or the kill switch is on | It stops and waits for you; the AI presses nothing |

Whenever an incident isn't being worked on, you can press a button yourself on its page.

healloop learns that a PR was merged from the [merge webhook](#closing-incidents-when-a-pr-is-merged). Without it, you have to press "Fixed" yourself. The same goes for changes pushed to a branch without a PR.

#### Receiving callbacks

When a button is pressed, healloop POSTs to the callback URL set in the log source:

```json
{
  "delivery_id": "cb_…",
  "event_id": "T-1024",
  "action": "fixed",
  "by": "ai",
  "text": "Checkout failed for orders without a coupon. It's fixed and takes effect with the next release.",
  "incident_id": "inc_…",
  "at": "2026-01-02T03:04:05.000Z",
  "evidence": { "merged": true, "pr_url": "https://github.com/acme/shop/pull/87", "commit": "3f2a…" }
}
```

- The `X-Signature` header uses the same secret and algorithm as the tickets you send. Check it before doing anything.
- `by` is `ai` or `human`, whoever pressed the button. `text` is the explanation for the person who filed the ticket and can be empty.
- `evidence` backs up the result: `merged` says whether the change is in the default branch. If it is, `commit` is the commit on that branch (also after a squash or rebase merge), and `pr_url` is there if there was a PR. If nothing was merged and the conclusion is the AI's, `checked_commit` is the latest commit on the default branch when the AI read the code.
- Return a 2xx within 10 seconds to confirm you got it. If the endpoint can't be reached, times out or returns a 5xx, 408, 425 or 429, healloop tries 8 times over about two hours. Any other status, redirects included, isn't retried.
- If a callback isn't delivered, you get a chat notification. Fix the cause, then press "Send again" on the incident page.
- The same callback can arrive more than once, so use `delivery_id` to ignore repeats. Pressing another button cancels an earlier callback that hasn't been delivered.
- Merged doesn't mean released. Map "Fixed" to something like "Fixed, awaiting release" first. After a successful release, check that it contains the change with `git merge-base --is-ancestor <commit> <released commit>` or your code host's compare API, then tell the user. "Fixed, not released" works the same way with `checked_commit`.

### How repeated errors are merged

Errors with the same service, message (numbers, UUIDs and long hex strings ignored) and top stack frame count as one problem. Merging only increments the count; nothing is fixed or notified twice.

| Existing incident | The same error again |
|---|---|
| In progress, waiting for your choice, needs a human, PR open, branch awaiting merge | Always merged |
| Failed, notify-only | Merged for 24 hours |
| Resolved, skipped, pushed straight to the main branch | A new incident after the dedup window (300s by default) |

An incident must be closed after its PR is merged for a recurrence to open a new one: configure the [merge webhook](#closing-incidents-when-a-pr-is-merged) or close it by hand. Close it by hand too if the PR is rejected.

### Duplicate reports from different sources

A user may file a ticket before the log reports the same problem. The wording differs, so the rule above can't merge them. During triage the AI also sees earlier incidents for the same repository, from every log source, and decides whether this is the same problem. It sees up to 30: unsettled ones first, then those active in the last 30 days. With Jev the limit is 12.

| Earlier incident | What happens to this one |
|---|---|
| Being triaged or fixed, waiting for approval or an answer, PR or branch awaiting merge | Excluded |
| Fixed and merged, judged to need no change, skipped or closed by a human | Checked against the latest code: excluded if the conclusion still holds, handled as usual if the problem is still there |
| Needs a human, nobody fixing it | Handled as usual if this one has enough information to fix right away; otherwise excluded |
| Fix failed | Handled as usual |

- Only a coding engine can check the latest code during triage. An LLM or Jev can't see the code and goes by when the change was merged.
- An excluded incident shows "Duplicate, excluded" and links to the original. The same error keeps merging into it until the original is settled. If the AI got it wrong, "Let AI fix it" handles it on its own.
- When the AI isn't confident enough, the incident isn't excluded; it goes to a human.
- An excluded ticket isn't answered right away. Once the original has a result, the AI checks again and answers with a button. If the original fix failed, the ticket is handled as usual.
- On an excluded GitHub issue, the comment only says that it duplicates another problem, without any of that problem's content. Close the issue yourself once the original is fixed.

### Closing incidents when a PR is merged

Add a webhook on your code host pointing to `<your-url>/api/git/webhook`, with the same secret as under 「代码平台」 (code hosts) in settings:

- GitHub, Gitea, Forgejo: content type `application/json`, Pull requests event.
- GitLab: put the secret in Secret token and enable Merge request events.

The old `/api/github/webhook` address keeps working. [Learning from your edits](#learning-from-your-edits) and answering [tickets](#tickets--custom-events) after a merge both rely on this webhook.

### Code hosts

The host is detected from the URL (github.com, gitlab.com, codeberg.org, and self-hosted domains containing gitlab, gitea or forgejo). Pick it by hand in the repository settings otherwise.

| Host | Token | Scopes |
|---|---|---|
| GitHub | Per repository, or the global GitHub token in settings | Contents and Pull requests read/write |
| GitHub Enterprise | Per repository (the global token is not used); pick GitHub by hand unless the domain starts with github. API at `<domain>/api/v3` | Same |
| GitLab | Project or personal access token per repository | `api`, `write_repository` |
| Gitea / Forgejo | Application token per repository | repository read/write |

A token written as `username:token` is used as-is for git (for hosts like Gitee or Bitbucket that need a real username); those hosts get a pushed branch but no automatic PR. With an ssh URL and no token, the machine's ssh keys are used.

## Fix pipeline

### Triage

An OpenAI-compatible model or the Jev decision model chooses fix / skip / escalate. Without one, every incident is escalated and you can start a fix by hand.

Triage also looks at earlier incidents for the same repository and excludes duplicates of them; see [Duplicate reports from different sources](#duplicate-reports-from-different-sources).

### Coding engines

[OpenCode](https://opencode.ai) or [Claude Code](https://claude.com/claude-code), using your local login or a separate API key.

If one is already installed on the server, healloop uses it. If not, click **Install** on the Overview page or under Settings → Coding engine. healloop downloads a copy from npm into `engines/` in its data directory, so it needs no admin rights and doesn't affect other versions on the system. Claude Code takes about 310 MB, OpenCode about 410 MB.

A copy installed by healloop doesn't update itself. To update it, click **Update to latest** under Settings → Coding engine. If you later install the engine on the server yourself, healloop switches to yours.

The engine runs directly on the server by default. With Claude Code, you can run it in a [Docker sandbox](#docker-sandbox) instead.

### Guardrails

Diff size limit, protected paths, secret scanning, concurrency and daily run/cost limits, global kill switch.

### Verification and retries

Runs build, lint and test commands, and sends failures back to the engine for up to 3 rounds.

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

### AI review before pushing

After verification passes, a fresh read-only session reviews the change: is the root cause fixed, and are other callers affected. Concrete findings send the fix back for one rework; if it still fails (or the review itself errors), the PR title is marked and a chat notification is sent. Review can be turned off or given its own model in settings. Thinking effort can be set separately for fixing and review (empty = model default).

The direct-push policy only pushes to the main branch when the review passes, the repository has a test command, the error was reproduced (when that check is on) and no adversarial test is disputed; otherwise it pushes a branch or opens a PR. AI review misses things and does not replace tests.

### Delivery policy

Open a PR (recommended), notify only, or push to the default branch.

If the default branch gets new commits during a direct-push fix, healloop rebases onto them before pushing. Conflicts go to the AI to merge (without redoing reproduction, adversarial tests or review), and the check commands run again either way; if the AI can't merge or a check fails, it opens a PR instead.

When a change is committed but the push fails, "Push again" redoes just the push, without fixing again. Works with GitHub (including Enterprise), GitLab (including self-hosted) and Gitea / Forgejo.

### Delivery summary

Once a change is handed over, the overview on the incident page starts with a 「交付结论」 (Delivery summary) card. It puts in one place whether you need to look, what wasn't verified, and how to undo the change. It is worked out from the recorded steps by fixed rules, without calling the AI, and it doesn't score the fix:

- **Needs your decision**: the AI review failed, or the adversarial tests are disputed
- **Worth a look**: the review left comments, existing tests were edited, the problem wasn't reproduced, there is no test command, or a step was skipped
- **Fully checked**: every step was done and found nothing. That doesn't prove the fix is right; the effect in production is only known after deploying

"Tested" lists results healloop produced by running things itself. "AI opinion" is what another AI thinks. They are kept apart.

After a merge, a direct push or a manual close, the card counts how many times the same error came in again and links to the latest incident. healloop doesn't know when you deploy, so it counts from the merge (push, close); an error right after merging may just mean the fix isn't deployed yet. The merge time comes from the [merge webhook](#closing-incidents-when-a-pr-is-merged).

"Recent changes" on the home page lists the latest PRs and pushed fixes, with whether each was merged and whether the same error came back. It makes room when three or more incidents need you, and isn't shown on phones.

### Requirements

File one with "New requirement" on the incidents page, or have the assistant help you pin it down and file it. Requirements skip triage and go through the same pipeline: code and tests, checks, adversarial tests, review, then a PR for you to merge. They never push to the default branch. Connect healloop's own repository and you can use it to improve healloop itself.

## Notifications and collaboration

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
- When a ticket needs a code change, you can approve it right in the card. Cards are also sent when a ticket's reply needs your confirmation, when the AI couldn't choose a button, and when a callback wasn't delivered; handle these on the incident page.
- When the AI hits a choice that needs a business decision it pauses the fix and sends the options; clicking one resumes the same session. Free-text answers require the incident page. Questions can be turned off in settings.

These links are single use, expire after 24 hours and only affect their incident. **Anyone who can read the group message can click them**, so keep the bot in a trusted group.

## Getting smarter over time

### Learning from your edits

Maintainers often adjust an AI pull request before merging it. When the merge arrives (through the [merge webhook](#closing-incidents-when-a-pr-is-merged)), healloop compares the AI's commit with the final head of the pull request and asks the AI to state the conventions behind your edits, for example "throw NotFoundError when a record is missing instead of returning null".

- Only files the AI changed, and files changed by later commits on the pull request branch, are compared. Changes brought in by merging the default branch into the pull request do not count. Edits over 600 lines are skipped as a rewrite rather than a correction.
- A pull request merged unchanged costs nothing. When there are edits, one read-only AI session runs, and its cost counts towards the daily budget.
- New rules start as **pending** and a chat notification is sent. Approve, edit or delete them under 「仓库 → 规范」 (Repositories → Rules), or add your own. Only approved rules go into the fix, review and adversarial-test prompts.
- Each repository keeps up to 50 rules; prompts include the 30 most recently approved.

It can be turned off in settings.

### Repository skills

Per-repo investigation scripts (query logs or data) offered to the engine. The built-in assistant can write them for you.

### Postmortems

The 「事故复盘」 (postmortem) button on the incident page builds a report from what healloop already recorded, without calling the AI:

- Summary: service, severity, impact (event count, first and last seen), time to fix and time to resolve, AI cost
- Error, root cause, timeline, the change, and verification (reproduction, adversarial tests, AI review)
- Prevention: the AI's prevention note, the reproduction and adversarial tests committed with the fix, and rules learned from this pull request
- Follow-ups: unmerged pull request, not reproduced, disputed adversarial tests, the same error arriving after the merge, and so on

Times are shown in the browser's time zone. Copy the Markdown or download a `.md` file for your docs, tickets or chat. The API is `GET /api/incidents/<incident id>/postmortem`.

### Assistant

View and operate healloop from a chat panel: look into incidents and fix runs, fix again, file requirements, change repositories and log sources, add fix rules, change settings, write skills. Anything that changes something shows an approval card first by default and only runs once you approve; secrets are never sent to the model.

The assistant's healloop tools do not work in dev mode; use `npm run build && npm start`.

## Operations

### Command line and admin password

On first start healloop prints a link in the terminal. Open it to set the admin password; the link stops working once the password is set. Nobody can set the password without that link, so no one else can claim your instance first.

| Option | Description |
|---|---|
| `--host <address>` | Listen address. Defaults to `127.0.0.1`, this machine only |
| `--port <port>`, `-p` | Listen port. Defaults to `8787` |
| `--password [value]` | Set a new admin password, at least 8 characters. Without a value, it prompts you |
| `--version`, `--help` | Print the version or the help text |

**Forgot the password?** On the machine that runs healloop, run `healloop --password` as the same user. If healloop is running, the new password takes effect right away with no restart; if it isn't, this starts it. All earlier sessions are signed out, and a lockout from too many failed attempts is lifted.

- `healloop --password <new password>` is quicker, but the password stays in your shell history.
- Don't put `--password` in a service or pm2 start command: every restart would set that password again. Use the `HEALLOOP_PASSWORD` environment variable there. It applies only when its value changes, so it won't undo a password you change later in the web UI.
- Once signed in, change the password or sign out other devices under Settings → Access and security.
- Only a hash of the password is stored. `config.json` and the database are readable only by the user that runs healloop.

### Running in the background

Started from a terminal, healloop stops when the terminal closes. On a Linux server, run it as a systemd service. Put this in `/etc/systemd/system/healloop.service`:

```ini
[Unit]
Description=healloop
After=network-online.target
Wants=network-online.target

[Service]
User=healloop
ExecStart=/usr/bin/healloop
Environment=PATH=/usr/local/bin:/usr/bin:/bin
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

- Set `User` to the user that runs healloop. The coding engine must be signed in as that user.
- Set `ExecStart` to the path printed by `which healloop`.
- `PATH` must include the directories of `node` and `git`, and of `claude` / `opencode` if you installed them yourself; find them with `which`. Node.js installed with nvm is not on the default path, which is easy to miss.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now healloop
sudo journalctl -u healloop                      # on first start, the link to set the password is here
sudo -H -u healloop healloop --password          # or set the password in the terminal
```

### Access from outside

healloop can run commands on the server, so **don't open its port to the internet directly**. Settings → Access and security walks through the three options below and generates configuration for your domain and port, ready to copy.

**Just you**: use an SSH tunnel. No ports to open, but outside services can't send errors in. Run this on your own computer, keep it open, then open http://127.0.0.1:8787.

```bash
ssh -L 8787:127.0.0.1:8787 user@server
```

**You have a domain and a public IP**: point the domain at the server, allow ports 80 and 443, [install Caddy](https://caddyserver.com/docs/install), put this in `/etc/caddy/Caddyfile` and run `sudo systemctl reload caddy`. Caddy gets the HTTPS certificate for you.

```
healloop.example.com {
	@public path /api/webhook/* /api/git/webhook /api/github/webhook /api/act/*
	handle @public {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		respond 404
	}
}
```

**No public IP**: use [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/advanced/local-management/create-local-tunnel/). Your domain must be on Cloudflare. Install `cloudflared`, then:

```bash
cloudflared tunnel login
cloudflared tunnel create healloop
cloudflared tunnel route dns healloop healloop.example.com
```

Put this in `~/.cloudflared/config.yml`, using the tunnel ID and credentials file path printed in the previous step. Check it with `cloudflared tunnel ingress validate` and start it with `cloudflared tunnel run healloop`:

```yaml
tunnel: <tunnel ID>
credentials-file: /home/you/.cloudflared/<tunnel ID>.json

ingress:
  - hostname: healloop.example.com
    path: ^/api/(webhook/|git/webhook$|github/webhook$|act/)
    service: http://127.0.0.1:8787
  - service: http_status:404
```

The last two examples **only let through the addresses outside services need**: incoming errors and tickets, PR merge notices, and buttons in messages. Keep opening the console over an SSH tunnel; "Open incident" links in messages won't work. To expose the console as well, keep just `reverse_proxy 127.0.0.1:8787` in the Caddy site or drop the `path` line for Cloudflare, and use a strong password.

Finally, fill in and save **Public address** under Settings → Access and security. Log source URLs, the merge webhook and links in messages will use it.

### Docker image

The image includes git, OpenCode and Claude Code; everything (config, database, repository cache, engine logins) lives in the `/data` volume. See the [README](../README.md#up-and-running-in-a-minute) for how to start it.

- After the first start, `docker logs healloop` shows the link to set the admin password. If you mapped the port to a different one, change the port in the link to match.
- Forgot the password? Run `docker exec -it healloop healloop --password`. It takes effect right away.
- You can also set the password with the `HEALLOOP_PASSWORD` environment variable.
- Sign in to Claude Code [from the dashboard](#signing-in-to-claude-code-from-the-dashboard); for OpenCode pick isolated mode in settings and enter an API key.
- The image only has Node.js. If your build or test commands need another toolchain, extend it:

```dockerfile
FROM ghcr.io/sycsky/healloop:latest
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip && rm -rf /var/lib/apt/lists/*
USER node
```

- Upgrading from the console is not available in a container: pull the new image and recreate the container.

### Docker sandbox

> Beta, off by default. It only works with the Claude Code engine on Linux servers for now.

When it's on, every step that edits code, installs dependencies or runs check commands happens in a new Docker container, which is deleted afterwards.

| | Sandbox off | Sandbox on |
|---|---|---|
| Files | Everything the user running healloop can access | Only this fix's code and dependencies; git data is read-only |
| Network | Unrestricted | No network. Only the model, common package registries and the domains you add, all through healloop |
| Model credentials | Readable by commands the AI runs | Never enter the container; healloop adds them when it forwards a request |
| Repository skills | Run in the worktree, where the AI can read `.devops-env.json` | healloop runs them outside the container; the AI only sees the output |
| Resources | Unrestricted | Memory and CPU limits per repository, 4 GB and 2 cores by default |

In steps that only look at code, such as triage, review and learning conventions, the code directory is read-only too.

#### Turning it on

1. Install Docker on the server and give the user running healloop access to it. Access to Docker is practically root access, so [rootless Docker](https://docs.docker.com/engine/security/rootless/) is recommended.
2. In the repository's settings, fill in the image and install command under **Sandbox**, then click **Test environment**. It only installs dependencies and runs the check commands; no model is called.
3. Turn on **Fix in the sandbox** under Settings → Sandbox. If something still has to be solved, it stays off and the page tells you why. You can't switch it while incidents are being processed.

With a Claude subscription, also run `claude setup-token` on the server and paste the token into **Subscription token**, because the browser sign-in can't be used inside the sandbox. If healloop installed Claude Code, the command needs its full path, which the page shows. You don't need this with an API key.

Turning the sandbox on also turns off **Let the assistant run commands**: the assistant is outside the sandbox and reads error reports that come from outside. You can turn it back on yourself.

#### Repository settings

- **Image**: leave it empty to pick an official image from the check commands and the repository's files. If you choose your own, use one based on Debian, Ubuntu or similar; Alpine isn't supported yet.
- **Install command**: for example `npm ci`. It runs once at the start of each fix, before the AI does anything. It can only install into the code and home directories, not system packages with apt; for those, use a different image. If the image has no pnpm, use `npm i -g pnpm && pnpm i`.
- **Memory and CPU limits**: a process that goes over the memory limit is killed.
- **Allowed domains**: the official registries for npm, PyPI, Maven, Gradle, Go, Cargo, RubyGems and NuGet, plus common mirrors in China, are already allowed. Add internal registries here, as `nexus.example.com:8081` or `*.example.com`. Without a port, only 80 and 443 are allowed.

Downloaded packages are cached per repository. Only an install on code the AI hasn't touched can write to that cache, so malicious code in one fix can't affect later ones.

#### When something goes wrong

If Docker isn't running, an image can't be pulled or the install command fails, the fix stops with an error. It **never continues without isolation**, and it doesn't count as a failed AI fix.

A fix also stops if a nested git repository appears in the worktree, because handling it outside the container could run commands configured inside it.

#### What it doesn't protect against

- Containers share the server's kernel, so it can't stop attacks on kernel vulnerabilities.
- The AI can see your code, which could still leak out through an allowed registry or the model API.
- Repository skill scripts run outside the container as the user running healloop. The AI chooses their arguments, so scripts should treat them as untrusted input.
- The assistant is not in the sandbox.

#### Not supported yet

- The OpenCode engine.
- Running healloop itself in Docker, or on macOS or Windows.
- Tests that need a database or Redis, or that start their own containers (such as Testcontainers).

### Self-test

Once the models are configured, click 「开始自检」 (start self-test) on the dashboard to check the whole pipeline without connecting a repository or a log source. healloop generates a demo project with a bug plus a local remote under the data directory, sends a simulated error, runs the real triage, fix, verify and push steps, then fetches the pushed branch and runs acceptance checks. Each run calls your models for real and costs a little.

The self-test does not cover: network access and field mapping from your production services to the webhook, your code host token's push and pull request permissions, or your own repository's verify commands.

### Signing in to Claude Code from the dashboard

When the server's Claude Code login has expired (or was never set up), the "Claude account" row under System status on the dashboard turns red and the sidebar shows a warning (on a phone, a red dot on Settings). You can sign in again from the browser without logging in to the server:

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

### Anonymous usage statistics

On by default. The overview page shows a notice first, and nothing is sent until 24 hours after it first appears. Turn it off before then and nothing is ever sent. You can turn it on or off at any time in Settings → Version.

In 0.1.27 and 0.1.28 it was off until you agreed. When you upgrade from either, it stays off if you declined. If you never chose, it is now on by default, with the same notice and 24-hour wait.

While it is on, healloop sends one request to `https://healloop.dev/api/v1/telemetry` at most once per UTC day. If it fails, healloop waits until the next day; nothing else is affected. This is everything it sends:

| Field | Content |
|---|---|
| `schema` | Format version, currently `1` |
| `id` | A random install ID, not tied to your machine or account. Deleted when you turn this off; turning it on again creates a new one |
| `version` | healloop version |
| `os`, `node` | Operating system family and Node.js major version |
| `install` | Install method: `npm`, `npx`, `docker` or `source` |
| `selftest` | Result of the latest self-test: `passed`, `failed` or `never` |
| `incidents`, `prs` | Total incidents and pull requests, as a range such as `10-99` |

It never includes code, logs, error contents, repository names, domains or hostnames, and our statistics don't store IP addresses. Our host, Cloudflare, keeps request records for a short time; see [Privacy](https://healloop.dev/privacy/). "See what would be sent" in the console shows the actual content. The AI assistant can't change this setting.

Setting the environment variable `DO_NOT_TRACK=1` forces it off, and the console no longer shows the notice.

### Environment variables

Read on every start. They take precedence over `config.json` in the data directory; `--host` and `--port` take precedence over them.

| Variable | Default | Description |
|---|---|---|
| `HEALLOOP_HOME` | `~/.healloop` | Data directory (config, database, repo cache) |
| `HEALLOOP_HOST` | `127.0.0.1` | Listen address |
| `HEALLOOP_PORT` | `8787` | Listen port |
| `HEALLOOP_PASSWORD` | none | Admin password. Applied again only when its value changes |
| `OPENCODE_BIN` | `opencode` | OpenCode executable |
| `OPENCODE_PORT` | `4096` | OpenCode server port |
| `CLAUDE_BIN` | `claude` | Claude Code executable |
| `DO_NOT_TRACK` | none | Set to `1` to force [anonymous usage statistics](#anonymous-usage-statistics) off |

Terminal messages are in Chinese or English depending on the system language (`LC_ALL`, `LC_MESSAGES`, `LANG`).

Upgrading from 0.1.25 or earlier: your password keeps working, and the plain text in `config.json` is replaced with a hash. Older versions read these variables only on the first start. So that an upgrade never opens your port to the network by surprise, variables that differ from `config.json` at that point stay ignored, with a note at startup; to use one, set the same value in `config.json`. To go back to an older version, first add `"adminPassword": "your password"` to `config.json`.

Upgrading from the old name `agent-devops`: an existing `~/.agent-devops` directory and `AGENT_DEVOPS_*` variables keep working.

### UI and language

The web UI is available in English, Simplified Chinese, Traditional Chinese, Japanese, Korean and Spanish. Until you pick a language, it uses the first one in your browser's language preferences that it supports, or English if there is none. Once you pick one in the sidebar footer (on a phone, the account menu at the top right), under Settings → Language or in the ⌘K command palette, this browser keeps using it; choose “Browser language” to go back. The sidebar footer also switches between the light and dark themes. It also works in a phone browser, with the main navigation at the bottom of the screen. What healloop writes for you (prompts to the AI and the text it writes back, questions, postmortems, PRs, commit messages and chat notifications) follows the content language under Settings → Language. It defaults to Chinese; switch it to English there, or from the hint on the overview page.

### Security

Read this before deploying.

- **There is no sandbox by default.** The coding engine and your verification commands run as the user that runs healloop, with access to everything that user can read, including local credentials and the healloop data directory. With Claude Code, you can turn on the [Docker sandbox](#docker-sandbox) (beta).
- **Failed logins are rate limited.** 5 failures from one source within 15 minutes lock it out, and 50 failures in total pause all logins; existing sessions keep working, and a restart or a new password set with `healloop --password` resets the counters. Still use a strong password and HTTPS when exposed.
- **Log content goes into the prompt.** Anyone who can call your webhook can influence the agent (prompt injection). Set an HMAC secret and keep webhook URLs private.
- **Anyone can file a GitHub issue.** On public repositories keep approval on or set a trigger label, and read each issue before approving it.
- **Tickets are written by outside users.** Set a signing secret, keep approval before code changes on, and read each ticket before approving it. The AI's explanation goes to the business system in the callback, where the person who filed the ticket may see it. During triage the AI may only read files in the repository directory (enforced by the engine's permission rules; with the sandbox on, that directory is also all the container has), and explanations are checked for secrets before they're sent.
- **The assistant can run commands by default**, and it is never sandboxed. If you don't need that, turn it off under Settings → Assistant. Turning the sandbox on turns it off for you.
- **Blocking git write commands is prefix matching**, not a security boundary.
- **The reproduction and adversarial test commands come from the AI** and healloop runs them in the fix worktree. Like your verify commands, they are isolated only when the sandbox is on.
- **Learned rules shape every later fix**, which is why new ones wait for your approval. Read them before approving.
- **Only connect repositories you trust.** Engine settings in the repo (such as hooks under `.claude/`) and test scripts are executed.
- Run it in a dedicated VM or container under a low-privilege account (the Docker image runs as a non-root user), scope access tokens to the repositories being fixed, protect the default branch, and use the PR policy.
- It listens on localhost by default. To expose it, put it behind HTTPS as described in [Access from outside](#access-from-outside), and preferably let through only the addresses that receive errors.

## Development and releasing

```bash
npm run dev        # backend with reload + UI at http://127.0.0.1:5173
npm run typecheck
```

The assistant's healloop tools do not work in dev mode; use `npm run build && npm start`.

Run from source:

```bash
git clone https://github.com/sycsky/healloop.git
cd healloop
npm install
npm --prefix web install
npm run build
npm start
```

Releasing:

```bash
npm version patch
git push --follow-tags
```

GitHub Actions publishes to npm when the tag is pushed, and builds the Docker image to `ghcr.io/sycsky/healloop`.

## License

[MIT](../LICENSE)
