import { randomBytes } from 'node:crypto'
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toPort, type CliOptions } from './cli.js'
import { hashPassword, MIN_PASSWORD, verifyPassword } from './password.js'
import { die, say, warn } from './term.js'
import type { AppConfig } from './types.js'

// 源码运行时 package.json 在上一级，构建后（dist/server）在上两级
export const VERSION: string = (() => {
  const file = ['../package.json', '../../package.json']
    .map(p => fileURLToPath(new URL(p, import.meta.url)))
    .find(p => existsSync(p))
  return file ? JSON.parse(readFileSync(file, 'utf8')).version : ''
})()

export const inContainer = (): boolean => existsSync('/.dockerenv') || existsSync('/run/.containerenv')

export function dataDir(): string {
  const fromEnv = process.env.HEALLOOP_HOME || process.env.AGENT_DEVOPS_HOME
  if (fromEnv) return fromEnv
  // 改名前的数据目录若已存在则继续使用
  const legacy = join(homedir(), '.agent-devops')
  return existsSync(legacy) ? legacy : join(homedir(), '.healloop')
}

// 从本机访问用的地址
export function localUrl(cfg: Pick<AppConfig, 'host' | 'port'>): string {
  const host = ['0.0.0.0', '::', ''].includes(cfg.host) ? '127.0.0.1' : cfg.host
  return `http://${host.includes(':') ? `[${host}]` : host}:${cfg.port}`
}

// config.json 的内容。和运行时的 AppConfig 分开：命令行参数和环境变量只影响这一次运行，不写回文件
type Stored = AppConfig & {
  // 0.1.25 及以前存的是明文密码。现在读到就换成哈希，所以手动加上这一项也能改密码
  adminPassword?: string
  // 上次用过的 HEALLOOP_PASSWORD（哈希）。它没变就不再用，免得盖掉后来在网页上改的密码
  envPassword?: string
  // 从旧版升级时，和文件里不一样的环境变量。旧版只在首次启动时读它们，升级后突然生效可能会把端口开到外网
  ignoredEnv?: Record<string, string>
}

let file = ''
let seen = 0
// 旧配置换成新格式的部分，等服务真的起来了再写：新版本起不来时会自动装回旧版本，旧版本还要能读
let pending: Partial<Stored> | null = null

const read = (): Stored => JSON.parse(readFileSync(file, 'utf8'))

function readOrDie(): Stored {
  try {
    return read()
  } catch (e) {
    const why = e instanceof Error ? e.message : e
    die(`读不了 ${file}：${why}`, `Can’t read ${file}: ${why}`)
  }
}

// 先写临时文件再改名，读的人不会读到一半。只有自己能读写
function write(content: Stored): void {
  const target = existsSync(file) ? realpathSync(file) : file
  const owner = statSync(existsSync(target) ? target : dirname(target))
  const text = JSON.stringify(content, null, 2)
  const tmp = `${target}.${process.pid}.tmp`
  try {
    writeFileSync(tmp, text, { mode: 0o600 })
    // 用 root 执行 healloop --password 时，文件仍归原来的用户，否则服务自己读不了
    if (process.getuid?.() === 0) chownSync(tmp, owner.uid, owner.gid)
    renameSync(tmp, target)
  } catch {
    // config.json 单独挂载进容器时不能改名替换
    rmSync(tmp, { force: true })
    writeFileSync(target, text)
  }
  seen = statSync(file).mtimeMs
}

function save(cfg: AppConfig, patch: Partial<Pick<Stored, 'passwordHash' | 'setupToken' | 'secret' | 'envPassword'>>): void {
  const stored = { ...read(), ...pending, ...patch }
  delete stored.adminPassword
  pending = null
  write(stored)
  const { passwordHash, setupToken, secret } = stored
  Object.assign(cfg, { passwordHash, setupToken, secret })
}

const newSecret = () => randomBytes(32).toString('hex')

// 换密码同时换掉签名密钥，之前的登录全部失效。和现在的一样就什么都不动
export function setPassword(cfg: AppConfig, password: string): void {
  if (verifyPassword(password, cfg.passwordHash)) return
  save(cfg, { passwordHash: hashPassword(password), setupToken: '', secret: newSecret() })
}

export const signOutEveryone = (cfg: AppConfig): void => save(cfg, { secret: newSecret() })

// 服务起来以后调用：把换好的配置写下去
export function commitConfig(cfg: AppConfig): void {
  if (pending) save(cfg, {})
}

// 运行中别的进程（healloop --password）或人改了 config.json，把密码相关的几项重新读进来。返回有没有变
export function refreshAuth(cfg: AppConfig): boolean {
  try {
    const { mtimeMs } = statSync(file)
    if (mtimeMs === seen) return false
    const stored = read()
    seen = mtimeMs
    const before = cfg.passwordHash
    if (stored.adminPassword) {
      const password = String(stored.adminPassword)
      if (verifyPassword(password, cfg.passwordHash)) save(cfg, {})
      else setPassword(cfg, password)
    } else if (stored.passwordHash && stored.secret) {
      Object.assign(cfg, { passwordHash: stored.passwordHash, secret: stored.secret, setupToken: '' })
    }
    return cfg.passwordHash !== before
  } catch {
    // 正在编辑、格式还不对：先用原来的
    return false
  }
}

const envOf = (name: string): string =>
  process.env[name] || (name.startsWith('HEALLOOP_') && process.env[name.replace('HEALLOOP_', 'AGENT_DEVOPS_')]) || ''

export function loadConfig(dir: string, cli: CliOptions = {}): AppConfig {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
    try { chmodSync(dir, 0o700) } catch { /* 有的文件系统不支持 */ }
  }
  mkdirSync(join(dir, 'repos'), { recursive: true })
  mkdirSync(join(dir, 'workspaces'), { recursive: true })
  file = join(dir, 'config.json')
  if (!existsSync(file)) {
    write({
      host: '127.0.0.1',
      port: 8787,
      passwordHash: '',
      setupToken: '',
      secret: newSecret(),
      internalToken: randomBytes(24).toString('hex'),
      opencode: { bin: 'opencode', port: 4096, password: randomBytes(16).toString('hex') },
      ignoredEnv: {}
    })
  }
  const stored = readOrDie()
  seen = statSync(file).mtimeMs
  try { chmodSync(file, 0o600) } catch { /* 不是自己的文件，或文件系统不支持 */ }
  const cfg: AppConfig = {
    host: stored.host, port: stored.port, internalToken: stored.internalToken || randomBytes(24).toString('hex'),
    passwordHash: stored.passwordHash || '', setupToken: stored.setupToken || '', secret: stored.secret || newSecret(),
    opencode: { ...stored.opencode }, ...(stored.claude && { claude: stored.claude })
  }

  // 没有这一项说明是旧版本写的配置
  const old = !stored.ignoredEnv
  const ignoredEnv = stored.ignoredEnv ?? {}
  const variables: [name: string, field: string, current: string, set: (v: string) => void][] = [
    ['HEALLOOP_HOST', 'host', cfg.host, v => { cfg.host = v }],
    ['HEALLOOP_PORT', 'port', String(cfg.port), v => { cfg.port = toPort(v, 'HEALLOOP_PORT') }],
    ['OPENCODE_BIN', 'opencode.bin', cfg.opencode.bin, v => { cfg.opencode.bin = v }],
    ['OPENCODE_PORT', 'opencode.port', String(cfg.opencode.port), v => { cfg.opencode.port = toPort(v, 'OPENCODE_PORT') }]
  ]
  for (const [name, field, current, set] of variables) {
    const value = envOf(name)
    if (!value || value === current) continue
    if (old) ignoredEnv[name] = value
    if (ignoredEnv[name] !== value) { set(value); continue }
    const flag = name === 'HEALLOOP_HOST' && cli.host || name === 'HEALLOOP_PORT' && cli.port
    if (!flag) {
      warn(`环境变量 ${name}=${value} 和 config.json 里的 ${field}（${current}）不一样，沿用 config.json 的。要用环境变量的值，把 config.json 里的改成一样的`,
        `${name}=${value} differs from ${field} in config.json (${current}); keeping config.json. To use the environment value, set the same one in config.json`)
    }
  }
  if (cli.host) cfg.host = cli.host
  if (cli.port) cfg.port = cli.port

  const patch: Partial<Stored> = {}
  if (old) patch.ignoredEnv = ignoredEnv
  if (!stored.internalToken) patch.internalToken = cfg.internalToken
  if (!stored.secret) patch.secret = cfg.secret
  if (stored.adminPassword) {
    const password = String(stored.adminPassword)
    if (!verifyPassword(password, cfg.passwordHash)) {
      patch.passwordHash = cfg.passwordHash = hashPassword(password)
      // 新格式里手动加的明文密码：是来改密码的，之前的登录要失效。旧格式升级上来的不用
      if (!old) patch.secret = cfg.secret = newSecret()
    }
    patch.setupToken = cfg.setupToken = ''
  }
  const envPassword = envOf('HEALLOOP_PASSWORD')
  const envChanged = !!envPassword && !(stored.envPassword && verifyPassword(envPassword, stored.envPassword))
  if (envChanged) patch.envPassword = hashPassword(envPassword)
  if (stored.adminPassword || Object.keys(patch).length) pending = patch

  if (envChanged && !(old && cfg.passwordHash)) {
    if (envPassword.length < MIN_PASSWORD) warn(`HEALLOOP_PASSWORD 太短，建议至少 ${MIN_PASSWORD} 位`, `HEALLOOP_PASSWORD is short. Use at least ${MIN_PASSWORD} characters`)
    setPassword(cfg, envPassword)
    say('已使用 HEALLOOP_PASSWORD 里的管理密码', 'Using the admin password from HEALLOOP_PASSWORD')
  } else if (envChanged && !verifyPassword(envPassword, cfg.passwordHash)) {
    warn('HEALLOOP_PASSWORD 和现在的管理密码不一样，沿用现在的。要换密码，运行 healloop --password', 'HEALLOOP_PASSWORD differs from the current admin password; keeping the current one. To change it, run healloop --password')
  }
  return cfg
}

// 还没设密码时，网页上凭这个设。一直到设好为止都不变，先前打印在日志里的链接还能用
export function ensureSetupToken(cfg: AppConfig): void {
  if (!cfg.passwordHash && !cfg.setupToken) save(cfg, { setupToken: randomBytes(18).toString('base64url') })
}
