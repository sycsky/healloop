#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { Agent, setGlobalDispatcher } from 'undici'
import { HELP, parseCli, passwordFrom } from './cli.js'
import { commitConfig, dataDir, ensureSetupToken, inContainer, loadConfig, localUrl, setPassword, VERSION } from './config.js'
import { INSTANCE_ID } from './auth.js'
import { initDb } from './db.js'
import { initGit } from './git.js'
import { initSandbox, stopSandbox } from './sandbox.js'
import { initEngines, stopEngines } from './engine.js'
import { startOrchestrator } from './orchestrator.js'
import { createApp } from './api.js'
import { initNotify } from './notify.js'
import { initIssueSync } from './issues.js'
import { initTickets } from './tickets.js'
import { initTelemetry } from './telemetry.js'
import { recoverChats } from './chat.js'
import { die, say, T } from './term.js'
import type { AppConfig } from './types.js'

const cli = parseCli(process.argv.slice(2))
// 升级时用它确认新版本能正常加载，必须在任何副作用之前返回
if (cli.version) {
  console.log(VERSION)
  process.exit(0)
}
if (cli.help) {
  console.log(HELP())
  process.exit(0)
}

setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0, connectTimeout: 30_000 }))

const dir = dataDir()
// 记下正在运行的 healloop 在哪个地址，再启动一个时用来认出它
const runFile = join(dir, 'run.json')

const newPassword = cli.password === undefined ? '' : await passwordFrom(cli.password)
// 服务会一直运行，命令行里的密码别让同一台机器上的其他用户用 ps 看到
if (typeof cli.password === 'string') process.title = 'healloop'

const cfg = open()
await stopIfRunning(cfg)
await checkPort(cfg)
ensureSetupToken(cfg)

initDb(dir)
initGit(dir)
initSandbox(dir)
initEngines(cfg, dir, localUrl(cfg))
const app = createApp(cfg)
initNotify(cfg)
initIssueSync()
initTickets()
recoverChats()
const server = serve({ fetch: app.fetch, hostname: cfg.host, port: cfg.port }, () => {
  commitConfig(cfg)
  writeFileSync(runFile, JSON.stringify({ url: localUrl(cfg), instance: INSTANCE_ID }))
  greet(cfg)
  startOrchestrator()
  initTelemetry()
})
server.on('error', (e: NodeJS.ErrnoException) => { stopEngines(); portError(cfg, e) })

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { stopEngines(); stopSandbox(); process.exit(0) })
}

function open(): AppConfig {
  try {
    const c = loadConfig(dir, cli)
    if (newPassword) setPassword(c, newPassword)
    return c
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException
    if (code !== 'EACCES' && code !== 'EPERM' && code !== 'EROFS') throw e
    die(`没有权限读写数据目录 ${dir}。请换成运行 healloop 的那个用户，或用 HEALLOOP_HOME 指定别的目录`,
      `No permission to read and write the data directory ${dir}. Run this as the user that runs healloop, or set HEALLOOP_HOME to another directory`)
  }
}

// 同一个数据目录只能有一个 healloop 在跑，两个一起会互相打断对方正在做的修复
async function stopIfRunning(c: AppConfig): Promise<void> {
  if (!existsSync(runFile)) return
  let url = ''
  try {
    const last = JSON.parse(readFileSync(runFile, 'utf8')) as { url: string; instance: string }
    const res = await fetch(`${last.url}/api/auth`, { signal: AbortSignal.timeout(3000) })
    const now = await res.json() as { instance?: string }
    if (now.instance !== last.instance) return
    url = last.url
  } catch {
    return
  }
  if (newPassword) {
    say(`新的管理密码已生效，之前的登录都已退出。healloop 正在运行: ${url}`, `The new admin password is in effect and earlier sessions are signed out. healloop is running at ${url}`)
    process.exit(0)
  }
  if (!c.passwordHash) greetSetup(c, url)
  die(`healloop 已经在运行: ${url}（数据目录 ${dir}）`, `healloop is already running at ${url} (data directory ${dir})`)
}

function portError(c: AppConfig, e: NodeJS.ErrnoException): never {
  const at = `${c.host}:${c.port}`
  if (newPassword) say(`新的管理密码已保存到 ${dir}`, `The new admin password is saved in ${dir}`)
  if (e.code === 'EADDRINUSE') {
    die(`端口 ${c.port} 被别的程序占用了，healloop 没有启动。换一个端口: healloop --port ${c.port + 1}。如果占用它的是旧版 healloop，先停掉旧的再启动`,
      `Port ${c.port} is already in use, so healloop did not start. Try another port: healloop --port ${c.port + 1}. If an older healloop is using it, stop that one first`)
  }
  if (e.code === 'EACCES') die(`没有权限监听 ${at}。1024 以下的端口要管理员权限，请换一个大一点的`, `No permission to listen on ${at}. Ports below 1024 need administrator rights; pick a higher one`)
  if (e.code === 'EADDRNOTAVAIL' || e.code === 'ENOTFOUND') {
    die(`这台机器上没有 ${c.host} 这个地址。只在本机访问用 127.0.0.1，让其他机器也能访问用 0.0.0.0`, `This machine has no address ${c.host}. Use 127.0.0.1 for this machine only, or 0.0.0.0 to accept connections from other machines`)
  }
  die(`监听 ${at} 失败: ${e.message}`, `Failed to listen on ${at}: ${e.message}`)
}

// 在打开数据库之前先试端口：起不来的那个不能动数据
async function checkPort(c: AppConfig): Promise<void> {
  const error = await new Promise<NodeJS.ErrnoException | null>(resolve => {
    const probe = createServer()
    probe.once('error', resolve)
    probe.listen(c.port, c.host, () => probe.close(() => resolve(null)))
  })
  if (error) portError(c, error)
}

function isOpen(c: AppConfig): boolean {
  return c.host === '0.0.0.0' || c.host === '::'
}

function greetSetup(c: AppConfig, url: string): void {
  const link = `${url}/#/setup?token=${c.setupToken}`
  // 容器里监听 0.0.0.0 是常态，外面能不能访问要看端口怎么映射
  const open = isOpen(c) && !inContainer()
  console.log(T(`
  还没有设置管理密码。用浏览器打开这个链接来设置，设好后链接就失效，别发给别人：

    ${link}
`, `
  No admin password yet. Open this link in your browser to set one. It stops
  working once the password is set; don't share it:

    ${link}
`))
  if (inContainer()) {
    console.log(T(`  端口映射成了别的，就把链接里的 ${c.port} 换成映射后的端口。\n`, `  If you mapped the port to a different one, change ${c.port} in the link to match.\n`))
  }
  if (!isOpen(c) && !/^(127\.|localhost$|::1$)/.test(c.host)) return
  console.log(T(`  healloop 在另一台机器上？先在自己的电脑上运行下面这条，保持它开着，再打开链接：

    ssh -L ${c.port}:127.0.0.1:${c.port} 用户名@服务器地址
${open ? `
  或者把链接里的 127.0.0.1 换成那台机器的地址。没有 HTTPS 时密码是明文传输的，只在可信的内网这样用。
` : ''}`, `  Is healloop on another machine? Run this on your own computer first, keep it
  open, then open the link:

    ssh -L ${c.port}:127.0.0.1:${c.port} user@server
${open ? `
  Or replace 127.0.0.1 in the link with that machine's address. Without HTTPS the
  password travels in plain text, so only do that on a network you trust.
` : ''}`))
}

function greet(c: AppConfig): void {
  const open = isOpen(c) && !inContainer()
  say(`已启动: ${localUrl(c)}${open ? '（其他机器也能访问）' : ''}`, `Running at ${localUrl(c)}${open ? ' (other machines can connect too)' : ''}`)
  say(`数据目录: ${dir}`, `Data directory: ${dir}`)
  if (newPassword) say('新的管理密码已生效', 'The new admin password is in effect')
  if (!c.passwordHash) greetSetup(c, localUrl(c))
}
