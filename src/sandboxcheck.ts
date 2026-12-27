import { inContainer } from './config.js'
import { getRepo, getSetting, sandboxOn } from './db.js'
import { sandboxBin, sandboxModel } from './claude.js'
import { currentEngine } from './engine.js'
import { repoToken } from './forge.js'
import { validHostRule } from './gateway.js'
import * as git from './git.js'
import { L } from './i18n.js'
import { dockerVersion, dropBox, imageFor, installDeps, nodePortable, runInBox, SandboxError } from './sandbox.js'
import { now, tail } from './util.js'
import { SANDBOX_DEFAULTS, type RepoSandbox } from './types.js'

// 沙箱能不能用，以及在默认分支上试跑一个仓库的环境（不调用模型，不花钱）

export interface SandboxStatus {
  on: boolean
  // Docker 版本号，连不上时为空
  docker: string
  // 不解决就开不了
  problems: string[]
  warnings: string[]
}

const attempt = (fn: () => unknown): string => {
  try { fn(); return '' } catch (e) { return e instanceof Error ? e.message : String(e) }
}

async function dockerProblem(): Promise<{ docker: string; problem: string }> {
  if (process.platform !== 'linux') return { docker: '', problem: L({ zh: '沙箱目前只支持 Linux 服务器', en: 'The sandbox only works on Linux servers for now' }) }
  if (inContainer()) {
    return { docker: '', problem: L({ zh: 'healloop 自己跑在容器里时，沙箱暂时用不了', en: 'The sandbox can’t be used yet when healloop itself runs in a container' }) }
  }
  if (!nodePortable()) {
    return {
      docker: '', problem: L({
        zh: '运行 healloop 的 Node 是系统软件源里的版本，放进容器跑不起来。请改用 nodejs.org 的官方版本（用 nvm、fnm 装的也行）',
        en: 'healloop is running on a distribution-packaged Node, which can’t run inside a container. Use the official build from nodejs.org (nvm and fnm install that one)'
      })
    }
  }
  try {
    return { docker: await dockerVersion(), problem: '' }
  } catch (e) {
    return { docker: '', problem: e instanceof Error ? e.message : String(e) }
  }
}

export async function sandboxStatus(): Promise<SandboxStatus> {
  const { docker, problem } = await dockerProblem()
  const problems = [
    problem,
    ...(currentEngine() === 'claude'
      ? [attempt(sandboxBin), attempt(sandboxModel)]
      : [L({ zh: '沙箱目前只支持 Claude Code，请先把编码引擎换成 Claude Code', en: 'The sandbox only supports Claude Code for now. Switch the coding engine to Claude Code first' })])
  ].filter(Boolean)
  const warnings = process.getuid?.() === 0
    ? [L({ zh: 'healloop 正以 root 身份运行，容器里的程序也会是 root。建议换成普通用户运行', en: 'healloop is running as root, so programs in the container run as root too. Running it as a regular user is safer' })]
    : []
  return { on: sandboxOn(), docker, problems, warnings }
}

// 接口收到的仓库沙箱配置。不合法时返回原因
export function cleanSandbox(v: unknown): RepoSandbox | string {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof RepoSandbox, unknown>>
  const image = String(o.image ?? '').trim()
  if (image && !/^[a-z0-9][\w./:@-]*$/i.test(image)) return '镜像名不对'
  const setup = String(o.setup ?? '').trim()
  if (setup.length > 2000) return '装依赖的命令太长'
  const memory = o.memory === undefined ? SANDBOX_DEFAULTS.memory : Number(o.memory)
  if (!(memory >= 0.5 && memory <= 512)) return '内存上限要在 0.5 到 512 GB 之间'
  const cpus = o.cpus === undefined ? SANDBOX_DEFAULTS.cpus : Number(o.cpus)
  if (!(cpus >= 0.5 && cpus <= 256)) return 'CPU 上限要在 0.5 到 256 核之间'
  const hosts = (Array.isArray(o.hosts) ? o.hosts : []).map(h => String(h).trim()).filter(Boolean)
  if (hosts.length > 50) return '允许访问的域名最多 50 个'
  const bad = hosts.find(h => !validHostRule(h))
  if (bad) return `域名写法不对：${bad}`
  return { image, setup, memory, cpus, hosts }
}

// ---------- 测试环境

export interface EnvTest {
  running: boolean
  ok: boolean | null
  image: string
  log: string[]
  started_at: string
}

const tests = new Map<string, EnvTest>()

export const getEnvTest = (repoId: string): EnvTest | null => tests.get(repoId) ?? null

export function startEnvTest(repoId: string): boolean {
  if (tests.get(repoId)?.running) return false
  const t: EnvTest = { running: true, ok: null, image: '', log: [], started_at: now() }
  tests.set(repoId, t)
  void envTest(repoId, t).then(ok => { t.ok = ok }, e => {
    t.ok = false
    t.log.push(e instanceof Error ? e.message : String(e))
  }).finally(() => { t.running = false })
  return true
}

async function envTest(repoId: string, t: EnvTest): Promise<boolean> {
  const repo = getRepo(repoId)
  if (!repo) return false
  const log = (line: string) => { t.log.push(line) }
  const { problem } = await dockerProblem()
  if (problem) throw new SandboxError(problem)
  let cache = ''
  let wt = ''
  try {
    log(L({ zh: `拉取 ${repo.default_branch} 分支最新代码…`, en: `Fetching the latest code on ${repo.default_branch}…` }))
    cache = await git.ensureCache(repo, repoToken(repo))
    wt = await git.createSnapshot(repo, cache, 'test', repo.default_branch, 'env')
    t.image = imageFor(repo, wt)
    log(L({ zh: `镜像：${t.image}`, en: `Image: ${t.image}` }))
    if (!repo.sandbox.setup.trim()) log(L({ zh: '没有填装依赖的命令，跳过这一步', en: 'No install command is set, so this step was skipped' }))
    await installDeps(repo, wt, true, log)
    const cmds = [repo.build_cmd, repo.lint_cmd, repo.test_cmd].map(c => c.trim()).filter(Boolean)
    if (!cmds.length) {
      log(L({ zh: '仓库没有配置构建、检查或测试命令，只验证了容器能启动', en: 'The repository has no build, lint or test command, so only starting the container was checked' }))
      cmds.push('true')
    }
    const timeout = (Number(getSetting('verify_timeout_sec')) || 900) * 1000
    for (const cmd of cmds) {
      log(`$ ${cmd}`)
      const r = await runInBox(repo, cmd, { cwd: wt, timeout, log })
      const out = tail(r.stdout + r.stderr, 4000).trim()
      if (out) log(out)
      if (r.code === 0) continue
      log(r.code === 127
        ? L({ zh: '镜像里没有这个命令，请换一个带有所需工具的镜像', en: 'The image doesn’t have this command. Choose an image with the tools it needs' })
        : L({ zh: `命令在沙箱里没有通过（退出码 ${r.code}）。如果它在服务器上能通过，多半是缺依赖、缺数据库，或者要访问被拦下的地址`, en: `The command failed in the sandbox (exit code ${r.code}). If it passes on the server, it’s most likely missing dependencies or a database, or it needs an address that was blocked` }))
      return false
    }
    log(L({ zh: '全部通过，这个仓库可以在沙箱里跑', en: 'Everything passed. This repository works in the sandbox' }))
    return true
  } finally {
    if (wt) await dropBox(wt)
    if (cache && wt) await git.removeWorktree(cache, wt)
  }
}
