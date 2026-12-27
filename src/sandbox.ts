import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { getSetting, sandboxOn, waitingRuns } from './db.js'
import * as git from './git.js'
import { openGateway, type Upstream } from './gateway.js'
import { L } from './i18n.js'
import { RELAY, RELAY_PORT } from './relay.js'
import { exec, execShell, sha1, tail, type ExecResult } from './util.js'
import type { Repo } from './types.js'

// Docker 沙箱：AI 改代码、装依赖、跑验证命令，每一步都新开一个一次性容器，跑完就删。
// 容器没有网络，只有一个 Unix socket 通到 gateway.ts；能看到的只有这次修复的代码目录和一份依赖。
// 跨步骤留下来的只有：代码目录、依赖目录，以及 AI 的会话记录（只给 AI 步骤）

// 沙箱本身的问题（Docker 没启动、镜像拉不下来、装依赖失败、现场不安全），不是 AI 没修好。
// 出错就停下，绝不退回到不隔离的方式运行
export class SandboxError extends Error {}

// read：只读代码；edit：AI 改代码；check：跑验证、复现、对抗测试；setup：装依赖
export type Mode = 'read' | 'edit' | 'check' | 'setup'

export interface Mount { src: string; dst: string; write?: boolean }

export interface BoxOptions {
  repo: Repo | null
  cwd: string
  mode: Mode
  argv: string[]
  env?: Record<string, string>
  mounts?: Mount[]
  // 有它才能访问模型
  model?: Upstream
  // AI 的会话目录（claude 的配置和会话记录），只有 AI 步骤有
  session?: string
  // 依赖目录，默认是这个工作区自己的那份
  deps?: string
  stdin?: boolean
  skill?: (name: string, args: unknown) => Promise<{ ok: boolean; output: string }>
  log?: (line: string) => void
}

export interface Box {
  child: ChildProcess
  kill(): void
  // 进程结束后必须调用：确认容器没了、清理临时目录、核对现场是否安全
  finish(stderr: string): Promise<void>
}

// 容器里访问网关的地址，模型请求和代理都走它
export const GATEWAY_URL = `http://127.0.0.1:${RELAY_PORT}`

// 容器里的固定位置。放在根目录下的隐藏目录里，不会和镜像或工作区的路径撞上
const BOX = '/.healloop'
// 用户目录放在依赖目录里：包管理器多半装在、缓存在用户目录下，这样装依赖、AI 修复、跑验证看到的是同一份
const HOME = `${BOX}/deps/home`
export const SESSION = `${BOX}/session`
export const BIN = `${BOX}/bin`
const LABEL = 'dev.healloop.instance'

let root = ''
let instance = ''

const dirs = { run: () => join(root, 'run'), sessions: () => join(root, 'sessions'), deps: () => join(root, 'deps'), cache: () => join(root, 'cache') }

// 常用语言的软件源，装依赖和跑测试时放行。其他地址由用户在仓库配置里加
const REGISTRIES = [
  'registry.npmjs.org', 'registry.yarnpkg.com', 'repo.yarnpkg.com', 'registry.npmmirror.com', 'cdn.npmmirror.com', 'nodejs.org',
  'pypi.org', 'files.pythonhosted.org', 'pypi.tuna.tsinghua.edu.cn', 'mirrors.aliyun.com', 'mirrors.cloud.tencent.com',
  'repo.maven.apache.org', 'repo1.maven.org', 'maven.aliyun.com', 'plugins.gradle.org', 'plugins-artifacts.gradle.org', 'services.gradle.org', 'downloads.gradle.org',
  'proxy.golang.org', 'sum.golang.org', 'goproxy.cn', 'goproxy.io',
  'index.crates.io', 'static.crates.io', 'crates.io', 'rubygems.org', 'index.rubygems.org', 'api.nuget.org'
]

export function initSandbox(dir: string): void {
  root = join(dir, 'sandbox')
  instance = sha1(root).slice(0, 12)
  if (!sandboxOn() && !existsSync(root)) return
  layout()
  ready = sweep()
}

// 清理完上次留下的容器和目录才能开新的，不然会把新开的也清掉
let ready: Promise<void> = Promise.resolve()

function layout(): void {
  for (const d of Object.values(dirs)) mkdirSync(d(), { recursive: true, mode: 0o700 })
  writeFileSync(join(root, 'relay.mjs'), RELAY)
  // 有些程序查不到当前用户会直接报错（git、ssh、Java、Node 的 os.userInfo）
  writeFileSync(join(root, 'passwd'), [
    'root:x:0:0:root:/root:/bin/sh',
    'nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin',
    ...(uid() ? [`healloop:x:${uid()}:${gid()}:healloop:${HOME}:/bin/sh`] : []), ''
  ].join('\n'))
}

const uid = () => process.getuid?.() ?? 0
const gid = () => process.getgid?.() ?? 0

// 上次没来得及清理的容器和目录。等人回答的修复，会话和依赖要留着
async function sweep(): Promise<void> {
  try {
    const { stdout } = await exec('docker', ['ps', '-aq', '--filter', `label=${LABEL}=${instance}`], { timeout: 30_000 })
    const ids = stdout.split('\n').map(s => s.trim()).filter(Boolean)
    if (ids.length) await exec('docker', ['rm', '-f', ...ids], { timeout: 60_000 })
  } catch { /* Docker 没装或没启动 */ }
  const waiting = waitingRuns()
  const keep = new Set([...waiting.map(r => r.session_id), ...waiting.map(r => depsName(r.worktree))])
  for (const d of [dirs.run(), dirs.sessions(), dirs.deps()]) {
    for (const name of readdirSync(d)) if (!keep.has(name)) await wipe(join(d, name))
  }
}

// 包管理器会留下只读目录（比如 Go 的模块缓存），直接删会失败
async function wipe(path: string): Promise<void> {
  if (!existsSync(path)) return
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    await exec('chmod', ['-R', 'u+rwX', path], { timeout: 120_000 }).catch(() => {})
    try { rmSync(path, { recursive: true, force: true }) } catch { /* 留给下次启动清理 */ }
  }
}

// ---------- 镜像

const DEFAULT_IMAGE = 'node:22-bookworm'
// 先看测试命令用的是什么工具，再看仓库根目录有什么文件
const BY_TOOL: [RegExp, string][] = [
  [/^(npm|npx|pnpm|yarn|node|corepack)$/, DEFAULT_IMAGE],
  [/^(mvn|mvnw)$/, 'maven:3.9-eclipse-temurin-21'],
  [/^gradle$/, 'gradle:8-jdk21'],
  [/^gradlew$/, 'eclipse-temurin:21-jdk'],
  [/^go$/, 'golang:1-bookworm'],
  [/^cargo$/, 'rust:1-bookworm'],
  [/^(python3?|pytest|pip3?|uv|poetry|tox)$/, 'python:3.12-bookworm'],
  [/^(bundle|rake|rspec|ruby)$/, 'ruby:3.3-bookworm'],
  [/^dotnet$/, 'mcr.microsoft.com/dotnet/sdk:8.0']
]
const BY_FILE: [string, string][] = [
  ['pom.xml', 'maven:3.9-eclipse-temurin-21'], ['gradlew', 'eclipse-temurin:21-jdk'], ['build.gradle', 'gradle:8-jdk21'], ['build.gradle.kts', 'gradle:8-jdk21'],
  ['go.mod', 'golang:1-bookworm'], ['Cargo.toml', 'rust:1-bookworm'],
  ['pyproject.toml', 'python:3.12-bookworm'], ['requirements.txt', 'python:3.12-bookworm'], ['setup.py', 'python:3.12-bookworm'],
  ['Gemfile', 'ruby:3.3-bookworm'], ['package.json', DEFAULT_IMAGE]
]

export function imageFor(repo: Repo | null, cwd: string): string {
  if (repo?.sandbox.image.trim()) return repo.sandbox.image.trim()
  for (const cmd of repo ? [repo.test_cmd, repo.build_cmd, repo.lint_cmd] : []) {
    // 跳过 CI=1 这类写在命令前面的环境变量
    const tool = cmd.trim().split(/\s+/).find(w => !/^\w+=/.test(w))
    const hit = tool && BY_TOOL.find(([re]) => re.test(basename(tool)))
    if (hit) return hit[1]
  }
  return BY_FILE.find(([f]) => existsSync(join(cwd, f)))?.[1] ?? DEFAULT_IMAGE
}

const pulls = new Map<string, Promise<void>>()

async function ensureImage(image: string, log?: (line: string) => void): Promise<void> {
  // 以 - 开头会被 docker 当成参数
  if (!/^[a-z0-9][\w./:@-]*$/i.test(image)) throw new SandboxError(L({ zh: `镜像名不对：${image}`, en: `Invalid image name: ${image}` }))
  const has = await exec('docker', ['image', 'inspect', '--format', '{{.Id}}', image], { timeout: 30_000 }).then(() => true, e => {
    if (/no such image/i.test(String(e?.stderr ?? ''))) return false
    throw dockerError(e)
  })
  if (has) return
  let pull = pulls.get(image)
  if (!pull) {
    pull = exec('docker', ['pull', '--quiet', image], { timeout: 20 * 60_000 }).then(() => {}, e => {
      const why = tail(String(e?.stderr || e?.message || e), 400)
      throw new SandboxError(L({ zh: `拉取镜像 ${image} 失败：${why}`, en: `Couldn’t pull the image ${image}: ${why}` }))
    }).finally(() => pulls.delete(image))
    pulls.set(image, pull)
  }
  log?.(L({ zh: `[sandbox] 第一次用镜像 ${image}，正在拉取…`, en: `[sandbox] First use of the image ${image}; pulling it…` }))
  await pull
}

export function dockerError(e: any): SandboxError {
  const detail = String(e?.stderr || e?.message || e).trim()
  if (e?.code === 'ENOENT') return new SandboxError(L({ zh: '沙箱需要 Docker，但这台服务器上没有找到 docker 命令', en: 'The sandbox needs Docker, but there is no docker command on this server' }))
  if (/permission denied/i.test(detail)) {
    return new SandboxError(L({ zh: '运行 healloop 的用户没有权限使用 Docker。把它加进 docker 组，或改用 rootless Docker', en: 'The user running healloop isn’t allowed to use Docker. Add it to the docker group, or use rootless Docker' }))
  }
  if (/cannot connect|is the docker daemon running/i.test(detail)) return new SandboxError(L({ zh: 'Docker 没有在运行', en: 'Docker isn’t running' }))
  return new SandboxError(L({ zh: `Docker 出错：${tail(detail, 400)}`, en: `Docker error: ${tail(detail, 400)}` }))
}

// ---------- 容器

const comma = (p: string) => {
  if (/[,"\n]/.test(p)) throw new SandboxError(L({ zh: `路径里有逗号、引号或换行，Docker 没法挂载：${p}`, en: `Docker can’t mount a path with a comma, quote or line break: ${p}` }))
  return p
}
const mountArg = (m: Mount) => ['--mount', `type=bind,src=${comma(m.src)},dst=${comma(m.dst)}${m.write ? '' : ',readonly'}`]

const depsName = (wt: string) => `${basename(dirname(wt))}--${basename(wt)}`
const depsDir = (wt: string) => join(dirs.deps(), depsName(wt))
export const sessionDir = (sessionId: string) => join(dirs.sessions(), sessionId)

// 默认装在、缓存在用户目录的包管理器不用管；官方镜像把位置改到别处的（Go、Rust、Ruby、Maven），在这里改回来
function boxEnv(): Record<string, string> {
  const java = ['http', 'https'].flatMap(s => [`-D${s}.proxyHost=127.0.0.1`, `-D${s}.proxyPort=${RELAY_PORT}`]).join(' ')
  const local = 'localhost,127.0.0.1,::1'
  return {
    HOME, CI: '1', HEALLOOP_SANDBOX: '1',
    http_proxy: GATEWAY_URL, https_proxy: GATEWAY_URL, HTTP_PROXY: GATEWAY_URL, HTTPS_PROXY: GATEWAY_URL, no_proxy: local, NO_PROXY: local,
    YARN_HTTP_PROXY: GATEWAY_URL, YARN_HTTPS_PROXY: GATEWAY_URL,
    // 仓库的 git 数据是只读的，不要去刷新索引
    GIT_OPTIONAL_LOCKS: '0',
    npm_config_prefix: `${HOME}/.npm-global`, npm_config_update_notifier: 'false',
    GOPATH: `${HOME}/go`, GOFLAGS: '-modcacherw', CARGO_HOME: `${HOME}/.cargo`,
    BUNDLE_PATH: `${HOME}/.bundle/gems`, BUNDLE_APP_CONFIG: `${HOME}/.bundle`,
    // maven 镜像自带的这个变量会被 mvnw 当成命令行参数
    MAVEN_CONFIG: '',
    JAVA_TOOL_OPTIONS: `-Duser.home=${HOME} ${java}`
  }
}

const selinux = () => existsSync('/sys/fs/selinux/enforce')

const running = new Set<Box>()

export function stopSandbox(): void {
  for (const b of running) b.kill()
}

// 运行 healloop 的用户在容器里对应谁。rootless Docker 里容器的 root 就是宿主机上的当前用户，
// 用别的 uid 反而写不了代码目录
let docker: Promise<{ rootless: boolean; userns: boolean }> | null = null

function dockerMode(): Promise<{ rootless: boolean; userns: boolean }> {
  docker ??= exec('docker', ['info', '--format', '{{json .SecurityOptions}}'], { timeout: 30_000 }).then(
    ({ stdout }) => ({ rootless: stdout.includes('name=rootless'), userns: stdout.includes('name=userns') }),
    e => { docker = null; throw dockerError(e) }
  )
  return docker
}

export async function launch(o: BoxOptions): Promise<Box> {
  await ready
  layout()
  const { rootless, userns } = await dockerMode()
  const image = imageFor(o.repo, o.cwd)
  await ensureImage(image, o.log)

  const id = randomBytes(6).toString('hex')
  const name = `healloop-${id}`
  const runDir = join(dirs.run(), id)
  const sockDir = join(runDir, 'gw')
  mkdirSync(sockDir, { recursive: true, mode: 0o700 })
  const socket = join(sockDir, 's')
  const discard = () => wipe(runDir)
  // Unix socket 的路径不能超过 107 字节
  if (Buffer.byteLength(socket) > 107) {
    await discard()
    throw new SandboxError(L({ zh: `数据目录的路径太长，沙箱用不了：${root}`, en: `The data directory path is too long for the sandbox: ${root}` }))
  }

  const writable = o.mode !== 'read'
  // 只读的步骤用不到依赖，给一个临时目录
  const deps = writable ? o.deps ?? depsDir(o.cwd) : join(runDir, 'deps')
  mkdirSync(deps, { recursive: true, mode: 0o700 })
  const mounts: Mount[] = [
    { src: o.cwd, dst: o.cwd, write: writable },
    { src: deps, dst: `${BOX}/deps`, write: true },
    { src: sockDir, dst: `${BOX}/run` },
    { src: join(root, 'relay.mjs'), dst: `${BOX}/relay.mjs` },
    { src: realpathSync(process.execPath), dst: `${BIN}/node` },
    ...(o.mounts ?? [])
  ]
  if (uid() && !rootless) mounts.push({ src: join(root, 'passwd'), dst: '/etc/passwd' })
  // git 数据只读：AI 能看历史、看改动，但写不了。工作区里的 .git 文件也单独盖一层只读，换不掉
  const dotGit = join(o.cwd, '.git')
  const isWorktree = !!o.repo && existsSync(dotGit) && statSync(dotGit).isFile()
  if (existsSync(dotGit)) mounts.push({ src: dotGit, dst: dotGit })
  if (o.repo && isWorktree) mounts.push({ src: git.cachePath(o.repo.id), dst: git.cachePath(o.repo.id) })
  if (o.session !== undefined) {
    // 空串：用完就丢的会话
    const session = o.session || join(runDir, 'session')
    mkdirSync(session, { recursive: true, mode: 0o700 })
    mounts.push({ src: session, dst: SESSION, write: true })
  }

  const limits = o.repo?.sandbox ?? { memory: 4, cpus: 2 }
  const memory = `${Math.max(0.5, Number(limits.memory) || 4)}g`
  const env = { ...boxEnv(), ...o.env }
  const gateway = await openGateway(socket, {
    model: o.model,
    hosts: writable ? [...REGISTRIES, ...(o.repo?.sandbox.hosts ?? [])] : [],
    skill: o.skill,
    onBlocked: host => {
      o.log?.(L({ zh: `[sandbox] 拦下了对 ${host} 的访问。确实需要的话，加到仓库配置的「允许访问的域名」`, en: `[sandbox] Blocked access to ${host}. If it’s really needed, add it to the allowed domains in the repository settings` }))
    }
  }).catch(async e => { await discard(); throw e })

  let args: string[]
  try {
    args = [
      'run', '--rm', '--init', '--pull', 'never', '--name', name, '--label', `${LABEL}=${instance}`, '--log-driver', 'none',
      ...(o.stdin ? ['-i'] : []),
      // 根目录只读：装到别处的东西下一步就没了，不如当场报错
      '--read-only', '--network', 'none', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      ...(selinux() ? ['--security-opt', 'label=disable'] : []),
      '--user', rootless ? '0:0' : `${uid()}:${gid()}`,
      ...(userns ? ['--userns', 'host'] : []),
      '--memory', memory, '--memory-swap', memory, '--cpus', String(Math.min(availableParallelism(), Math.max(0.5, Number(limits.cpus) || 2))), '--pids-limit', '2048', '--shm-size', '512m',
      '--tmpfs', '/tmp:rw,exec,nosuid,nodev,size=2g', '--tmpfs', '/var/tmp:rw,exec,nosuid,nodev,size=2g', '--tmpfs', '/run:rw,nosuid,nodev,size=64m',
      ...mounts.flatMap(mountArg),
      ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
      '--workdir', o.cwd,
      '--entrypoint', `${BIN}/node`,
      image, `${BOX}/relay.mjs`, ...o.argv
    ]
  } catch (e) {
    gateway.close()
    await discard()
    throw e
  }
  const child = spawn('docker', args, { stdio: [o.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] })
  let killed = false
  const kill = () => {
    if (killed) return
    killed = true
    // 只结束 docker 客户端的话容器还会接着跑
    execFile('docker', ['kill', name], { timeout: 30_000 }, () => { child.kill('SIGKILL') })
  }
  const box: Box = {
    child,
    kill,
    async finish(stderr) {
      running.delete(box)
      gateway.close()
      // 容器不在了才能去碰代码目录，否则里面的进程还可能在改文件
      if (killed || child.exitCode === null) await exec('docker', ['rm', '-f', name], { timeout: 60_000 }).catch(() => {})
      await discard()
      if (!gateway.started && !killed) {
        const why = tail(stderr.trim(), 600)
        if (/cannot connect to the docker daemon|permission denied while trying/i.test(why)) throw dockerError({ stderr: why })
        throw new SandboxError(L({
          zh: `沙箱容器没有启动起来（镜像 ${image}）：${why || '没有输出'}。镜像要用基于 glibc 的 Linux（Debian、Ubuntu 等），Alpine 暂不支持`,
          en: `The sandbox container didn’t start (image ${image}): ${why || 'no output'}. Use a glibc-based Linux image (Debian, Ubuntu and so on); Alpine isn’t supported yet`
        }))
      }
      if (writable && isWorktree) await assertSafe(o.cwd)
    }
  }
  running.add(box)
  return box
}

async function assertSafe(wt: string): Promise<void> {
  const nested = await git.nestedRepos(wt)
  if (!nested.length) return
  throw new SandboxError(L({
    zh: `工作区里多出了嵌套的 git 仓库（${nested.slice(0, 5).join(', ')}），healloop 不会处理这样的现场，已中止`,
    en: `Nested git repositories appeared in the worktree (${nested.slice(0, 5).join(', ')}). healloop won’t touch a worktree like this, so it stopped`
  }))
}

// ---------- 跑命令

const MAX_OUTPUT = 8 * 1024 * 1024

export type CommandResult = ExecResult & { code: number }

// 在容器里跑一条命令，不看沙箱开没开。验证环境时直接用它
export async function runInBox(repo: Repo, cmd: string, o: { cwd: string; timeout: number; mode?: Mode; deps?: string; log?: (l: string) => void }): Promise<CommandResult> {
  const box = await launch({ repo, cwd: o.cwd, mode: o.mode ?? 'check', deps: o.deps, argv: ['/bin/sh', '-c', cmd], log: o.log })
  const { child } = box
  let stdout = ''
  let stderr = ''
  let timedOut = false
  const cap = (s: string) => s.length > MAX_OUTPUT ? s.slice(-MAX_OUTPUT) : s
  child.stdout!.setEncoding('utf8').on('data', (d: string) => { stdout = cap(stdout + d) })
  child.stderr!.setEncoding('utf8').on('data', (d: string) => { stderr = cap(stderr + d) })
  const timer = setTimeout(() => { timedOut = true; box.kill() }, o.timeout)
  const code = await new Promise<number>(resolve => {
    child.on('close', c => resolve(c ?? -1))
    child.on('error', e => { stderr += String(e); resolve(-1) })
  })
  clearTimeout(timer)
  await box.finish(stderr)
  if (timedOut) {
    stderr += `\n${L({ zh: `[超过 ${Math.round(o.timeout / 1000)} 秒，已中止]`, en: `[stopped after ${Math.round(o.timeout / 1000)}s]` })}`
    return { stdout, stderr, code: -1 }
  }
  if (code === 137) {
    const gb = repo.sandbox.memory
    stderr += `\n${L({ zh: `[进程被强制结束，多半是超过了沙箱的内存上限 ${gb} GB，可以在仓库配置里调大]`, en: `[the process was killed, most likely for going over the sandbox’s ${gb} GB memory limit; you can raise it in the repository settings]` })}`
  }
  return { stdout, stderr, code }
}

// 流水线跑命令都走这里：开了沙箱就在容器里跑，没开就和以前一样
export async function runCommand(repo: Repo, cmd: string, o: { cwd: string; timeout: number; log?: (l: string) => void }): Promise<CommandResult> {
  if (!sandboxOn()) return execShell(cmd, { cwd: o.cwd, timeout: o.timeout })
  // 依赖已经清掉了（比如推送失败后重新推送），按现在的代码补装一次
  if (!existsSync(depsDir(o.cwd))) await installDeps(repo, o.cwd, false, o.log)
  return runInBox(repo, cmd, o)
}

// 退出码 127：找不到命令。沙箱里是镜像缺工具，不是服务器缺
export const notFound = (what: string): string => sandboxOn()
  ? what + L({ zh: '在沙箱镜像里找不到，可以在仓库配置里换一个镜像', en: ' wasn’t found in the sandbox image; you can choose another image in the repository settings' })
  : what + L({ zh: '在服务器上找不到', en: ' wasn’t found on the server' })

// ---------- 依赖

const installing = new Map<string, Promise<unknown>>()

const copyTree = async (from: string, to: string) => {
  mkdirSync(to, { recursive: true, mode: 0o700 })
  await exec('cp', ['-a', '--reflink=auto', `${from}/.`, to], { timeout: 20 * 60_000 })
}

// 每个仓库有一份共用的下载缓存，只有 AI 还没碰过的代码（pristine）装依赖时才能写，装完复制一份给这次修复用。
// 之后的步骤只碰得到自己那份，一次修复里的恶意代码影响不到以后的修复
export async function installDeps(repo: Repo, wt: string, pristine: boolean, log?: (line: string) => void): Promise<void> {
  await ready
  layout()
  const mine = depsDir(wt)
  await wipe(mine)
  const cmd = repo.sandbox.setup.trim()
  if (!cmd) { mkdirSync(mine, { recursive: true, mode: 0o700 }); return }
  const prev = installing.get(repo.id) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(async () => {
    const shared = join(dirs.cache(), repo.id)
    mkdirSync(shared, { recursive: true, mode: 0o700 })
    if (!pristine) await copyTree(shared, mine)
    log?.(L({ zh: `[sandbox] 装依赖：${cmd}`, en: `[sandbox] Installing dependencies: ${cmd}` }))
    const timeout = (Number(getSetting('verify_timeout_sec')) || 900) * 1000
    const r = await runInBox(repo, cmd, { cwd: wt, timeout, mode: 'setup', deps: pristine ? shared : mine, log })
    if (r.code !== 0) {
      throw new SandboxError(L({ zh: `装依赖失败（退出码 ${r.code}）：`, en: `Installing dependencies failed (exit code ${r.code}): ` }) + `\n${tail(r.stdout + r.stderr, 1500)}`)
    }
    if (pristine) {
      await copyTree(shared, mine)
      await git.settleSetup(wt, git.cachePath(repo.id))
    }
  })
  installing.set(repo.id, next)
  try {
    await next
  } catch (e) {
    await wipe(mine)
    throw e
  } finally {
    if (installing.get(repo.id) === next) installing.delete(repo.id)
  }
}

// 新拉出来的工作区，在 AI 动手之前装好依赖
export async function prepareWorktree(repo: Repo, wt: string, log: (line: string) => void): Promise<void> {
  if (sandboxOn()) await installDeps(repo, wt, true, log)
}

// 这次修复不再需要的会话和依赖
export async function dropBox(wt: string, sessionId = ''): Promise<void> {
  if (!root || !existsSync(root)) return
  if (wt) await wipe(depsDir(wt))
  if (/^[\w-]+$/.test(sessionId)) await wipe(sessionDir(sessionId))
}

// 告诉 AI 它所在的环境，免得它为了联网、提交代码反复尝试
export const SANDBOX_NOTE = () => L({
  zh: '## 运行环境\n你在一个隔离的沙箱里：不能访问外网和内网服务，只放行了常用软件源；git 数据是只读的；代码目录以外的改动不会保留。调查技能可以正常使用，由外部系统代为执行。遇到网络限制时不要想办法绕过。',
  en: '## Environment\nYou are in an isolated sandbox: it can’t reach the internet or internal services, apart from the common package registries. The git data is read-only, and changes outside the code directory aren’t kept. Investigation skills work as usual; an external system runs them for you. Don’t try to work around the network limits.'
})

export async function dropRepoCache(repoId: string): Promise<void> {
  if (root && /^[\w-]+$/.test(repoId)) await wipe(join(dirs.cache(), repoId))
}

export async function dockerVersion(): Promise<string> {
  try {
    const { stdout } = await exec('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 15_000 })
    return stdout.trim()
  } catch (e) {
    throw dockerError(e)
  }
}

// healloop 自己用的 Node 要挂进容器。发行版打包的 Node 依赖一堆系统里的动态库，换个系统就跑不起来
export function nodePortable(): boolean {
  const v = process.config.variables as unknown as Record<string, unknown>
  return isElf(realpathSync(process.execPath)) && !Object.entries(v).some(([k, x]) => k.startsWith('node_shared') && (x === true || x === 'true'))
}

// 原生的 Linux 可执行文件才能直接挂进容器
export function isElf(path: string): boolean {
  try {
    const fd = openSync(path, 'r')
    const head = Buffer.alloc(4)
    try { readSync(fd, head, 0, 4, 0) } finally { closeSync(fd) }
    return head.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
  } catch {
    return false
  }
}
