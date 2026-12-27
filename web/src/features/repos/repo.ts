import type { ForgeKind, Repo, RepoSandbox } from '@/api'
import { t } from '@/i18n'

export const FORGE_LABEL: Record<ForgeKind, string> = { github: 'GitHub', gitlab: 'GitLab', gitea: 'Gitea / Forgejo' }

// 与后端 forge.ts 的识别规则一致，只用来在表单里提示
export function detectForge(url: string): ForgeKind | null {
  const m = url.trim().match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)/i)
  const h = (m?.[1] ?? '').toLowerCase()
  if (!h) return null
  if (h === 'github.com' || h.startsWith('github.')) return 'github'
  if (h === 'gitlab.com' || /(^|[.-])gitlab([.-]|$)/.test(h)) return 'gitlab'
  if (h === 'codeberg.org' || /(^|[.-])(gitea|forgejo)([.-]|$)/.test(h)) return 'gitea'
  return null
}

export const forgeOf = (r: Pick<Repo, 'forge' | 'url'>): ForgeKind | null => r.forge || detectForge(r.url)

export const isGithubCom = (url: string) => /(^|@|\/\/)github\.com[:/]/i.test(url.trim())

// 从 Git 地址里取「组织/仓库」当默认名称
export function nameFromUrl(url: string): string {
  const m = url.trim().replace(/\.git$/, '').match(/[:/]([^/:]+\/[^/]+)$/)
  return m?.[1] ?? ''
}

// 地址里的 https 凭据不显示出来
export const displayUrl = (url: string) => url.replace(/\/\/[^@/]+@/, '//')

export const TOKEN_HINT: Record<ForgeKind, string> = {
  github: t('需要 Contents 和 Pull requests 的读写权限。github.com 的仓库留空时用设置页的全局 GitHub Token；Enterprise 请单独填写。'),
  gitlab: t('Project 或 Personal Access Token，权限选 api 和 write_repository（Developer 及以上角色）。'),
  gitea: t('应用令牌，权限选 repository 读写。')
}

// 配置页的表单：令牌显示为 ***，原样提交表示不改
export interface ConfigForm {
  name: string; url: string; forge: ForgeKind | ''; token: string; default_branch: string; services: string[]
  build_cmd: string; lint_cmd: string; test_cmd: string
  policy: Repo['policy']; deny_paths: string[]; max_daily_fixes: number; enabled: boolean
  env: [string, string][]
  sandbox: RepoSandbox
}

export const toForm = (r: Repo): ConfigForm => ({
  name: r.name, url: r.url, forge: r.forge ?? '', token: r.token ?? '', default_branch: r.default_branch, services: r.services,
  build_cmd: r.build_cmd, lint_cmd: r.lint_cmd, test_cmd: r.test_cmd,
  policy: r.policy, deny_paths: r.deny_paths, max_daily_fixes: r.max_daily_fixes, enabled: !!r.enabled,
  env: Object.entries(r.env ?? {}),
  sandbox: r.sandbox
})

export const fromForm = (f: ConfigForm): Partial<Repo> => ({
  name: f.name.trim(), url: f.url.trim(), forge: f.forge, token: f.token, default_branch: f.default_branch.trim() || 'main',
  services: f.services, build_cmd: f.build_cmd.trim(), lint_cmd: f.lint_cmd.trim(), test_cmd: f.test_cmd.trim(),
  policy: f.policy, deny_paths: f.deny_paths, max_daily_fixes: Math.max(1, Math.floor(Number(f.max_daily_fixes)) || 5),
  enabled: f.enabled ? 1 : 0,
  env: Object.fromEntries(f.env.map(([k, v]) => [k.trim(), v] as const).filter(([k]) => k)),
  sandbox: { ...f.sandbox, image: f.sandbox.image.trim(), setup: f.sandbox.setup.trim() }
})

// 表单里能挑出来的问题；有错误时不让保存
export function formErrors(f: ConfigForm): Partial<Record<'name' | 'url' | 'env' | 'hosts' | 'limits', string>> {
  const e: ReturnType<typeof formErrors> = {}
  if (!f.name.trim()) e.name = t('名称不能为空')
  if (!f.url.trim()) e.url = t('Git 地址不能为空')
  // 和后端 gateway.ts 的 validHostRule 一致
  const host = f.sandbox.hosts.find(h => !/^(\*\.)?[a-z0-9]([a-z0-9._-]*[a-z0-9])?(:\d{1,5})?$/i.test(h))
  if (host) e.hosts = t('域名 {host} 写法不对：只写域名，可以带端口，不要带 https:// 和路径', { host })
  if (!(f.sandbox.memory >= 0.5) || !(f.sandbox.cpus >= 0.5)) e.limits = t('内存和 CPU 都不能小于 0.5')
  const keys = f.env.map(([k]) => k.trim()).filter(Boolean)
  const bad = keys.find(k => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
  if (bad) e.env = t('变量名 {name} 只能用字母、数字和下划线，且不能以数字开头', { name: bad })
  else if (new Set(keys).size !== keys.length) e.env = t('有重复的变量名')
  return e
}

export const verifyCommand = (r: Pick<Repo, 'build_cmd' | 'lint_cmd' | 'test_cmd'>) =>
  [r.build_cmd, r.lint_cmd, r.test_cmd].filter(Boolean).join(' && ')
