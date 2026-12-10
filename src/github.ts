import { hmacHex, safeEqual, tail } from './util.js'
import { parseGitHub } from './git.js'

export { parseGitHub }

export async function createPR(token: string, gh: { owner: string; repo: string }, opts: {
  title: string; head: string; base: string; body: string
}): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${gh.owner}/${gh.repo}/pulls`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'agent-devops'
    },
    body: JSON.stringify({ title: opts.title, head: opts.head, base: opts.base, body: opts.body }),
    signal: AbortSignal.timeout(30_000)
  })
  if (!res.ok) throw new Error(`GitHub 创建 PR 失败 HTTP ${res.status}: ${tail(await res.text(), 300)}`)
  return (await res.json() as any).html_url
}

export function verifyGithubSignature(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!header || !header.startsWith('sha256=')) return false
  return safeEqual(header.slice(7), hmacHex(secret, rawBody))
}