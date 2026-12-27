import { accessSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { dataDir } from './config.js'
import { npm } from './npm.js'
import { exec } from './util.js'
import type { EngineName } from './types.js'

// 服务器上没有编码引擎时，由 healloop 装一份：放在数据目录的 engines 里，不需要管理员权限，也不影响系统里的其他版本

// bin 两个包在所有平台上都叫这个名字；script 只是把对应平台的程序放到 bin
const PACKAGES: Record<EngineName, { pkg: string; script: string; bin: string }> = {
  claude: { pkg: '@anthropic-ai/claude-code', script: 'install.cjs', bin: 'bin/claude.exe' },
  opencode: { pkg: 'opencode-ai', script: 'postinstall.mjs', bin: 'bin/opencode.exe' }
}

const home = (name: EngineName) => join(dataDir(), 'engines', name)
const packageDir = (name: EngineName, root = home(name)) => join(root, 'node_modules', PACKAGES[name].pkg)

function runnable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    if (process.platform !== 'win32') accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

// 官方安装脚本把程序放在这两个目录，只改了终端的配置；以服务方式运行时 PATH 里往往没有
const extraDirs = () => [join(homedir(), '.local', 'bin'), join(homedir(), '.opencode', 'bin')]

function find(bin: string): string {
  if (/[\\/]/.test(bin)) return runnable(bin) ? bin : ''
  const names = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''].map(ext => bin + ext) : [bin]
  for (const dir of [...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...extraDirs()]) {
    const name = names.find(n => runnable(join(dir, n)))
    if (name) return join(dir, name)
  }
  return ''
}

// 服务器上装了就用装好的，没有才用 healloop 装的。都没有时 bin 为空
export function locate(name: EngineName, configured: string): { bin: string; managed: boolean } {
  const found = find(configured)
  if (found) return { bin: found, managed: false }
  const own = join(packageDir(name), PACKAGES[name].bin)
  return runnable(own) ? { bin: own, managed: true } : { bin: '', managed: false }
}

// healloop 装的那份的版本号
export function managedVersion(name: EngineName): string {
  try {
    return String((JSON.parse(readFileSync(join(packageDir(name), 'package.json'), 'utf8')) as { version?: string }).version ?? '')
  } catch {
    return ''
  }
}

// 安装或更新到最新版。先装到旁边，确认能运行再换上，中途失败原来的照常能用。
// beforeSwap：换之前停掉正在运行的旧程序，Windows 上不停换不了
export async function installPackage(name: EngineName, beforeSwap: () => void = () => {}, runNpm = npm): Promise<void> {
  const { pkg, script, bin } = PACKAGES[name]
  const target = home(name)
  const next = `${target}.new`
  const old = `${target}.old`
  const remove = (dir: string) => rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  // 上次换到一半被打断：旧的还在就先还原
  if (!existsSync(target) && existsSync(old)) renameSync(old, target)
  remove(next)
  remove(old)
  mkdirSync(next, { recursive: true })
  try {
    // 用户的 npm 配置可能设了全局安装或不装可选依赖，而程序本体就在可选依赖里
    await runNpm(['install', `${pkg}@latest`, '--prefix', next, '--global=false', '--include=optional', '--ignore-scripts', '--no-fund', '--no-audit'], 900_000)
    // 有的 npm 默认不跑安装脚本，所以自己跑
    const dir = packageDir(name, next)
    await exec(process.execPath, [join(dir, script)], { cwd: dir, timeout: 180_000 })
    await exec(join(dir, bin), ['--version'], { cwd: next, timeout: 60_000 })
    beforeSwap()
    if (existsSync(target)) renameSync(target, old)
    renameSync(next, target)
  } catch (e) {
    if (!existsSync(target) && existsSync(old)) renameSync(old, target)
    remove(next)
    throw e
  }
  // 删不掉不要紧，下次安装前会再删
  try { remove(old) } catch { /* 旧程序还占用着 */ }
}
