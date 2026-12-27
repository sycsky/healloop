import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { anyChatRunning } from './chat.js'
import { restartArgs } from './cli.js'
import { dataDir, inContainer, VERSION } from './config.js'
import { listIncidents } from './db.js'
import { stopEngines } from './engine.js'
import { getSelftest } from './selftest.js'
import { say, warn } from './term.js'
import { exec, tail } from './util.js'
import { ACTIVE_STATUSES } from './types.js'

// 在控制台里升级：先判断是怎么安装、怎么启动的，再决定能不能自动升级、装完怎么重启

// exit: 退出后由守护进程拉起；respawn: 自己启动新进程
type Restart = 'exit' | 'respawn'

export interface Runtime {
  mode: string
  restart: Restart | null
  // 不能自动升级时的原因
  reason: string
  // 供手动执行的命令
  command: string
}

const pkgDir = (() => {
  const here = dirname(fileURLToPath(import.meta.url))
  return [join(here, '..'), join(here, '..', '..')].find(d => existsSync(join(d, 'package.json'))) ?? here
})()

// 全局安装时的 npm prefix，不是全局安装返回空
function globalPrefix(): string {
  const modules = dirname(pkgDir)
  if (basename(modules) !== 'node_modules') return ''
  const parent = dirname(modules)
  if (process.platform === 'win32') return existsSync(join(parent, 'package.json')) ? '' : parent
  return basename(parent) === 'lib' ? dirname(parent) : ''
}

const writable = (path: string) => {
  try { accessSync(path, constants.W_OK); return true } catch { return false }
}

async function systemdRestart(): Promise<boolean | null> {
  // INVOCATION_ID 会被子进程继承（比如从服务开出的终端），所以还要确认自己就是服务主进程
  const isMain = process.env.SYSTEMD_EXEC_PID === String(process.pid) || process.ppid === 1
  if (!process.env.INVOCATION_ID || !isMain) return null
  try {
    const unit = readFileSync('/proc/self/cgroup', 'utf8').match(/([^/\n]+\.service)\s*$/m)?.[1]
    if (!unit) return false
    const user = readFileSync('/proc/self/cgroup', 'utf8').includes('user@') ? ['--user'] : []
    const { stdout } = await exec('systemctl', [...user, 'show', unit, '-p', 'Restart', '--value'], { timeout: 10_000 })
    // 退出码非 0，on-failure 和 always 都会拉起
    return ['always', 'on-failure'].includes(stdout.trim())
  } catch {
    return false
  }
}

async function parentName(): Promise<string> {
  if (process.platform !== 'win32') return ''
  try {
    const { stdout } = await exec('tasklist', ['/FI', `PID eq ${process.ppid}`, '/FO', 'CSV', '/NH'], { timeout: 10_000 })
    return stdout.split('","')[0].replace('"', '').toLowerCase()
  } catch {
    return ''
  }
}

export async function detectRuntime(): Promise<Runtime> {
  const prefix = globalPrefix()
  const command = prefix ? 'npm install -g healloop@latest（然后重启 healloop）' : ''
  const no = (mode: string, reason: string, cmd = command): Runtime => ({ mode, restart: null, reason, command: cmd })
  const yes = (mode: string, restart: Restart): Runtime => ({ mode, restart, reason: '', command })

  if (inContainer()) {
    return no('容器', '容器里装的版本在重建后会丢失，请更新镜像', '拉取或重新构建镜像后重建容器')
  }
  if (pkgDir.includes('_npx')) return no('npx 临时运行', '请重新用 npx 启动新版本', 'npx healloop@latest')
  if (!prefix) {
    return existsSync(join(pkgDir, 'src'))
      ? no('源码运行', '请用 git 更新代码后重新构建', 'git pull && npm install && npm run build')
      : no('项目内依赖安装', '请在所属项目里升级', 'npm install healloop@latest')
  }
  if (!writable(dirname(pkgDir)) || !writable(pkgDir)) {
    return no('全局安装（无写权限）', `当前用户没有权限写入 ${dirname(pkgDir)}`, 'sudo npm install -g healloop@latest（然后重启 healloop）')
  }

  if (process.env.pm_id !== undefined) {
    return process.env.autorestart === 'false' ? no('pm2（未开启自动重启）', 'pm2 不会自动拉起退出的进程') : yes('pm2', 'exit')
  }
  const systemd = await systemdRestart()
  if (systemd === true) return yes('systemd 服务', 'exit')
  if (systemd === false) return no('systemd 服务（未开启自动重启）', '请在 unit 文件的 [Service] 中设置 Restart=always，然后 systemctl daemon-reload')
  if (process.env.SUPERVISOR_ENABLED) return yes('supervisor', 'exit')
  if (/^(nssm|winsw)/.test(await parentName())) return yes('Windows 服务', 'exit')
  // launchd 拉起的进程父进程是 1，是否 KeepAlive 无从得知
  if (process.platform === 'darwin' && process.ppid === 1 && !process.stdout.isTTY) {
    return no('后台进程（launchd 或 nohup）', '无法确认退出后是否会被拉起')
  }
  return yes('直接运行', 'respawn')
}

async function npm(args: string[], timeout: number): Promise<string> {
  // 守护进程的 PATH 里未必有 npm，优先用和当前 node 配套的那份
  const cli = npmCli()
  const r = cli
    ? await exec(process.execPath, [cli, ...args], { timeout })
    : await exec('npm', args, { timeout })
  return r.stdout.trim()
}

let latest = { version: '', at: 0 }

// 走 npm view，沿用服务器上配置的镜像源
async function latestVersion(force: boolean): Promise<string> {
  if (force || Date.now() - latest.at > 3600_000) {
    try {
      latest = { version: await npm(['view', 'healloop', 'version', '--prefer-online'], 30_000), at: Date.now() }
    } catch {
      latest = { version: '', at: Date.now() - 3000_000 }
    }
  }
  return latest.version
}

const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0

let state = { running: false, error: '' }
export const upgrading = () => state.running

export async function upgradeInfo(force = false) {
  const [runtime, version] = await Promise.all([detectRuntime(), latestVersion(force)])
  return { current: VERSION, latest: version, available: !!version && newer(version, VERSION), ...runtime, ...state }
}

function busy(): string {
  if (getSelftest()?.running) return '链路自检正在进行'
  if (anyChatRunning()) return 'AI 助手正在回复，请等它完成或先停止'
  const active = ['triaging', ...ACTIVE_STATUSES].some(s => listIncidents(s, 1).length)
  return active ? '有事件正在处理中，请等它完成' : ''
}

const install = (prefix: string, version: string) =>
  npm(['install', '-g', '--prefix', prefix, `healloop@${version}`, '--no-fund', '--no-audit'], 600_000)

// 独立的小进程：等旧进程退出后启动新版本；新版本起不来就装回旧版本再启动
const RELAUNCH = `
const { spawn, spawnSync } = require('node:child_process')
const { openSync } = require('node:fs')
const o = JSON.parse(process.argv[1])
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const start = () => {
  const log = openSync(o.log, 'a', 0o600)
  const child = spawn(process.execPath, o.args, { cwd: o.cwd, detached: true, windowsHide: true, stdio: ['ignore', log, log] })
  child.unref()
  return child
}
const wait = setInterval(() => {
  if (alive(o.pid)) return
  clearInterval(wait)
  let exited = false
  start().on('exit', () => { exited = true })
  setTimeout(() => {
    if (exited) { spawnSync(process.execPath, o.rollback, { stdio: 'ignore' }); start() }
    process.exit(0)
  }, 15000)
}, 300)
`

function npmCli(): string | undefined {
  const bin = dirname(process.execPath)
  return [join(bin, 'node_modules/npm/bin/npm-cli.js'), join(bin, '../lib/node_modules/npm/bin/npm-cli.js')].find(p => existsSync(p))
}

function restart(kind: Restart, prefix: string, previous: string): void {
  stopEngines()
  if (kind === 'respawn') {
    const options = {
      pid: process.pid, cwd: process.cwd(), args: [...process.execArgv, process.argv[1], ...restartArgs(process.argv.slice(2))],
      log: join(dataDir(), 'healloop.log'),
      rollback: [npmCli() ?? 'npm', 'install', '-g', '--prefix', prefix, `healloop@${previous}`]
    }
    spawn(process.execPath, ['-e', RELAUNCH, JSON.stringify(options)], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
    process.exit(0)
  }
  process.exit(1)
}

export async function startUpgrade(): Promise<{ ok: boolean; error?: string }> {
  if (state.running) return { ok: false, error: '升级正在进行中' }
  const info = await upgradeInfo(true)
  if (!info.restart) return { ok: false, error: info.reason }
  if (!info.available) return { ok: false, error: info.latest ? '已经是最新版本' : '查询不到最新版本，请检查服务器能否访问 npm' }
  if (!/^\d+\.\d+\.\d+$/.test(info.latest)) return { ok: false, error: `版本号异常: ${info.latest}` }
  const blocked = busy()
  if (blocked) return { ok: false, error: blocked }

  // 置位后流水线不再领取新事件
  state = { running: true, error: '' }
  const prefix = globalPrefix()
  const target = info.latest
  const kind = info.restart
  void (async () => {
    try {
      await install(prefix, target)
      // 退出前先确认新版本能加载，避免装了个起不来的版本
      const { stdout } = await exec(process.execPath, [join(pkgDir, 'dist/server/index.js'), '--version'], { timeout: 30_000 })
      if (stdout.trim() !== target) throw new Error(`新版本自检输出异常: ${tail(stdout, 200)}`)
      say(`已安装 ${target}，正在重启`, `Installed ${target}, restarting`)
      restart(kind, prefix, VERSION)
    } catch (e: any) {
      // 优先挑出报错行，否则只能看到一截堆栈
      const output = String(e?.stderr || e?.message || e)
      const errors = output.split('\n').filter(l => /^(\w*Error\b|npm (error|ERR!))/.test(l.trim()))
      const message = errors.length ? errors.slice(0, 6).join('\n').slice(0, 600) : tail(output, 600)
      await install(prefix, VERSION).catch(() => {})
      warn(`升级到 ${target} 失败: ${message}`, `Upgrade to ${target} failed: ${message}`)
      state = { running: false, error: `升级到 ${target} 失败，仍运行 ${VERSION}：${message}` }
    }
  })()
  return { ok: true }
}
