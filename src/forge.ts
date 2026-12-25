import { getSetting } from './db.js'
import { hmacHex, safeEqual, tail } from './util.js'
import type { ForgeKind, Repo } from './types.js'
import { L } from './i18n.js'

// 代码托管平台：GitHub（含 Enterprise）、GitLab（含自建）、Gitea / Forgejo（含 Codeberg）。
// 负责带凭据的 git 地址、开 PR / 合并请求、网页链接，以及识别「已合并」的 webhook

export const FORGE_KINDS: ForgeKind[] = ['github', 'gitlab', 'gitea']

export const FORGE_LABEL: Record<ForgeKind, string> = { github: 'GitHub', gitlab: 'GitLab', gitea: 'Gitea' }

export interface Forge {
  kind: ForgeKind | null
  scheme: 'https' | 'http'
  host: string // 网页和 API 用的主机名，可带端口
  path: string // owner/repo，GitLab 可以有多级 group
}

// 支持 https://host/a/b(.git)、ssh://git@host:port/a/b.git、git@host:a/b.git
export function parseRemote(url: string): Omit<Forge, 'kind'> | null {
  const u = url.trim()
  let m = u.match(/^(https?):\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/i)
  if (m) return { scheme: m[1].toLowerCase() as 'https' | 'http', host: m[2], path: m[3] }
  m = u.match(/^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/i)
  if (m) return { scheme: 'https', host: m[1], path: m[2] }
  m = u.match(/^(?:[^@/]+@)?([^/:]+):(?!\/)(.+?)(?:\.git)?\/?$/)
  if (m && !/^[a-z]$/i.test(m[1])) return { scheme: 'https', host: m[1], path: m[2] } // 排除 Windows 盘符
  return null
}

export function detectKind(host: string): ForgeKind | null {
  const h = host.toLowerCase().replace(/:\d+$/, '')
  if (h === 'github.com' || h.startsWith('github.')) return 'github'
  if (h === 'gitlab.com' || /(^|[.-])gitlab([.-]|$)/.test(h)) return 'gitlab'
  if (h === 'codeberg.org' || /(^|[.-])(gitea|forgejo)([.-]|$)/.test(h)) return 'gitea'
  return null
}

export function forgeOf(repo: Pick<Repo, 'url' | 'forge'>): Forge | null {
  const r = parseRemote(repo.url)
  if (!r) return null
  return { ...r, kind: repo.forge || detectKind(r.host) }
}

// 仓库自己的令牌优先；github.com 的仓库没填时用设置页的全局 GitHub Token。
// GitHub Enterprise 不套用全局令牌：它属于 github.com，套上去会把原本可用的 ssh 地址改成用错误令牌的 https
export function repoToken(repo: Pick<Repo, 'url' | 'forge' | 'token'>): string {
  if (repo.token) return repo.token
  const f = forgeOf(repo)
  return f?.kind === 'github' && f.host.toLowerCase() === 'github.com' ? getSetting('github_token') : ''
}

const GIT_USER: Record<ForgeKind, string> = { github: 'x-access-token', gitlab: 'oauth2', gitea: 'oauth2' }

// 令牌写成 用户名:令牌 时原样使用（Gitee、Bitbucket 等要求真实用户名的平台）
export function authedUrl(repo: Pick<Repo, 'url' | 'forge'>, token: string): string {
  if (!token) return repo.url
  const f = forgeOf(repo)
  if (!f) return repo.url
  const cred = token.includes(':')
    ? token.split(':').map(encodeURIComponent).join(':')
    : `${GIT_USER[f.kind ?? 'gitlab']}:${encodeURIComponent(token)}`
  return `${f.scheme}://${cred}@${f.host}/${f.path}.git`
}

// 日志和报错里要抹掉的凭据：原文和 URL 编码后的形式
export const tokenSecrets = (token: string) => token ? [...new Set([token, ...token.split(':'), encodeURIComponent(token)])].filter(s => s.length > 3) : []

const webBase = (f: Forge) => `${f.scheme}://${f.host}/${f.path}`

export function commitUrl(f: Forge, sha: string): string {
  return f.kind === 'gitlab' ? `${webBase(f)}/-/commit/${sha}` : `${webBase(f)}/commit/${sha}`
}

export function compareUrl(f: Forge, base: string, head: string): string {
  return f.kind === 'gitlab' ? `${webBase(f)}/-/compare/${base}...${head}` : `${webBase(f)}/compare/${base}...${head}`
}

function apiBase(f: Forge): string {
  if (f.kind === 'github') return f.host.toLowerCase() === 'github.com' ? 'https://api.github.com' : `${f.scheme}://${f.host}/api/v3`
  if (f.kind === 'gitlab') return `${f.scheme}://${f.host}/api/v4`
  return `${f.scheme}://${f.host}/api/v1`
}

function authHeaders(kind: ForgeKind, token: string): Record<string, string> {
  // 用户名:令牌 的写法只用于 git，调 API 只取令牌部分
  const t = token.includes(':') ? token.slice(token.indexOf(':') + 1) : token
  if (kind === 'github') return { authorization: `Bearer ${t}`, accept: 'application/vnd.github+json' }
  if (kind === 'gitlab') return { 'private-token': t }
  return { authorization: `token ${t}` }
}

async function call(f: Forge, token: string, method: string, path: string, body?: unknown): Promise<{ status: number; json: any; text: string }> {
  const label = FORGE_LABEL[f.kind!]
  let res: Response
  try {
    res = await fetch(`${apiBase(f)}${path}`, {
      method,
      headers: { ...authHeaders(f.kind!, token), 'content-type': 'application/json', 'user-agent': 'healloop' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000)
    })
  } catch (e: any) {
    const why = e?.cause?.message ?? e?.message ?? e
    throw new Error(L({ zh: `无法连接 ${label} API ${apiBase(f)}: ${why}`, en: `Couldn’t reach the ${label} API at ${apiBase(f)}: ${why}` }))
  }
  const text = await res.text()
  let json: any = null
  try { json = JSON.parse(text) } catch { /* 非 JSON */ }
  return { status: res.status, json, text }
}

export const prNoun = (kind: ForgeKind | null) => kind === 'gitlab' ? L({ zh: '合并请求', en: 'merge request' }) : 'PR'

export async function openPullRequest(f: Forge, token: string, opts: { title: string; head: string; base: string; body: string }): Promise<string> {
  if (!f.kind) throw new Error(L({ zh: '无法识别代码平台', en: 'Couldn’t tell which code host this is' }))
  const label = FORGE_LABEL[f.kind]
  const fail = (r: { status: number; text: string }) => new Error(L({
    zh: `${label} 创建${prNoun(f.kind)}失败 HTTP ${r.status}: ${tail(r.text, 300)}`,
    en: `${label} couldn’t create the ${prNoun(f.kind)}: HTTP ${r.status}: ${tail(r.text, 300)}`
  }))
  if (f.kind === 'github') {
    const r = await call(f, token, 'POST', `/repos/${f.path}/pulls`, { title: opts.title, head: opts.head, base: opts.base, body: opts.body })
    if (r.status < 300) return r.json.html_url
    // 重新修复时分支被强推，原来的 PR 还开着
    if (r.status === 422 && /already exists/i.test(r.text)) {
      const owner = f.path.split('/')[0]
      const list = await call(f, token, 'GET', `/repos/${f.path}/pulls?state=open&head=${encodeURIComponent(`${owner}:${opts.head}`)}`)
      if (Array.isArray(list.json) && list.json[0]?.html_url) return list.json[0].html_url
    }
    throw fail(r)
  }
  if (f.kind === 'gitlab') {
    const project = `/projects/${encodeURIComponent(f.path)}`
    const r = await call(f, token, 'POST', `${project}/merge_requests`, {
      source_branch: opts.head, target_branch: opts.base, title: opts.title, description: opts.body, remove_source_branch: true
    })
    if (r.status < 300) return r.json.web_url
    if (r.status === 409) {
      const q = `source_branch=${encodeURIComponent(opts.head)}&target_branch=${encodeURIComponent(opts.base)}&state=opened`
      const list = await call(f, token, 'GET', `${project}/merge_requests?${q}`)
      if (Array.isArray(list.json) && list.json[0]?.web_url) return list.json[0].web_url
    }
    throw fail(r)
  }
  const r = await call(f, token, 'POST', `/repos/${f.path}/pulls`, { title: opts.title, head: opts.head, base: opts.base, body: opts.body })
  if (r.status < 300) return r.json.html_url
  if (r.status === 409) {
    const list = await call(f, token, 'GET', `/repos/${f.path}/pulls?state=open&limit=50`)
    const found = Array.isArray(list.json) ? list.json.find((p: any) => p?.head?.ref === opts.head) : null
    if (found?.html_url) return found.html_url
  }
  throw fail(r)
}

// 合并 webhook：返回已合并的 PR / 合并请求网页地址；验签失败返回 null，其他事件返回空串
// 签名不对返回 null；不是合并事件时 url 为空；head 是合并时 PR 分支的最新提交；
// commit 是合并后主分支上的提交，压缩合并、变基合并时和 head 不同，平台没给时为空
export function mergedFromWebhook(secret: string, raw: string, header: (n: string) => string | undefined): { url: string; head: string; commit: string } | null {
  const hex = (h: string | undefined) => !!h && safeEqual(h.trim().replace(/^sha256=/, ''), hmacHex(secret, raw))
  let kind: ForgeKind
  if (header('x-gitlab-event') || header('x-gitlab-token')) {
    if (!safeEqual(header('x-gitlab-token') ?? '', secret)) return null
    kind = 'gitlab'
  } else if (header('x-gitea-signature') || header('x-forgejo-signature')) {
    if (!hex(header('x-gitea-signature')) && !hex(header('x-forgejo-signature'))) return null
    kind = 'gitea'
  } else {
    const sig = header('x-hub-signature-256')
    if (!sig?.startsWith('sha256=') || !hex(sig)) return null
    kind = 'github'
  }
  const none = { url: '', head: '', commit: '' }
  let p: any
  try { p = JSON.parse(raw) } catch { return none }
  const sha = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{40,64}$/i.test(v) ? v : ''
  if (kind === 'gitlab') {
    const a = p?.object_attributes
    return p?.object_kind === 'merge_request' && (a?.action === 'merge' || a?.state === 'merged') && a?.url
      // 快进合并没有合并提交，主分支上就是压缩后的提交，或者分支原来的最新提交
      ? { url: String(a.url), head: sha(a.last_commit?.id), commit: sha(a.merge_commit_sha) || sha(a.squash_commit_sha) || sha(a.last_commit?.id) }
      : none
  }
  const pr = p?.pull_request
  return p?.action === 'closed' && pr?.merged && pr.html_url ? { url: String(pr.html_url), head: sha(pr.head?.sha), commit: sha(pr.merge_commit_sha) } : none
}

// 合并后分支可能被删，学习时按 PR 编号拉取最终版本
export function prHeadRef(prUrl: string): string {
  const m = prUrl.match(/\/(?:pull|pulls|merge_requests)\/(\d+)/)
  if (!m) return ''
  return /\/merge_requests\//.test(prUrl) ? `refs/merge-requests/${m[1]}/head` : `refs/pull/${m[1]}/head`
}

// ---------- GitHub Issue ----------
// healloop 在每个 Issue 里只留一条状态评论，状态变了原地修改；修好了关闭 Issue

export function parseIssueUrl(url: string): { forge: Forge; number: number } | null {
  const m = url.match(/^(https?):\/\/([^/]+)\/([^/]+\/[^/]+)\/issues\/(\d+)\/?$/i)
  if (!m) return null
  return { forge: { kind: 'github', scheme: m[1].toLowerCase() as 'https' | 'http', host: m[2], path: m[3] }, number: Number(m[4]) }
}

// PR 描述和提交信息里的关闭关键字：合并到默认分支后 GitHub 自动关闭 Issue。
// 只在代码仓库也在同一个 GitHub 上时有用
export function closingRef(issueUrl: string, repo: Pick<Repo, 'url' | 'forge'>): string {
  const issue = parseIssueUrl(issueUrl)
  const f = forgeOf(repo)
  if (!issue || f?.kind !== 'github' || f.host.toLowerCase() !== issue.forge.host.toLowerCase()) return ''
  return `Closes ${issue.forge.path}#${issue.number}`
}

const issueFail = (what: { zh: string; en: string }, r: { status: number; text: string }) => {
  // 令牌没有 Issues 权限时 GitHub 回 403 / 404
  const hint = r.status === 403 || r.status === 404
    ? L({ zh: '（访问令牌要有这个仓库 Issues 的读写权限）', en: ' (the access token needs read and write access to this repository’s issues)' })
    : ''
  return new Error(`${L(what)} HTTP ${r.status}${hint}: ${tail(r.text, 200)}`)
}

// 有评论 id 就改那条，被删了（404）再新建；返回评论 id
export async function upsertIssueComment(f: Forge, token: string, number: number, body: string, commentId?: number): Promise<number> {
  if (commentId) {
    const r = await call(f, token, 'PATCH', `/repos/${f.path}/issues/comments/${commentId}`, { body })
    if (r.status < 300) return commentId
    if (r.status !== 404) throw issueFail({ zh: '修改 Issue 评论失败', en: 'Couldn’t edit the issue comment:' }, r)
  }
  const r = await call(f, token, 'POST', `/repos/${f.path}/issues/${number}/comments`, { body })
  if (r.status < 300 && typeof r.json?.id === 'number') return r.json.id
  throw issueFail({ zh: '评论 Issue 失败', en: 'Couldn’t comment on the issue:' }, r)
}

export async function closeIssue(f: Forge, token: string, number: number): Promise<void> {
  const r = await call(f, token, 'PATCH', `/repos/${f.path}/issues/${number}`, { state: 'closed', state_reason: 'completed' })
  if (r.status >= 300) throw issueFail({ zh: '关闭 Issue 失败', en: 'Couldn’t close the issue:' }, r)
}
