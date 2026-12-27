import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir, inContainer, VERSION } from './config.js'
import { usageTotals } from './db.js'
import { say } from './term.js'

// 匿名使用统计。默认开启，但要等用户在控制台看到告知满一天后才发第一次；每个 UTC 自然日最多一次，失败就等第二天。
// 发出去的每一项都在控制台、README 和手册里向用户列明了：加字段要一起改，并重新告知

const ENDPOINT = 'https://healloop.dev/api/v1/telemetry'
const HOUR = 3600_000
// 看到告知后留给用户关闭的时间
const GRACE = 24 * HOUR
// 还没生成 id 时，预览里用它占位
const NO_ID = '00000000-0000-4000-8000-000000000000'

type SelftestResult = 'passed' | 'failed' | 'never'

interface State {
  // 空：用户还没表态，按开启处理
  choice: '' | 'on' | 'off'
  id: string
  // 控制台第一次显示告知的时间，空就是还没显示过
  noticed: string
  // 上次尝试上报的 UTC 日期
  last: string
  selftest: SelftestResult
}

const EMPTY: State = { choice: '', id: '', noticed: '', last: '', selftest: 'never' }

let cached: State | null = null
const file = () => join(dataDir(), 'telemetry.json')

function state(): State {
  if (cached) return cached
  try {
    cached = existsSync(file()) ? { ...EMPTY, ...JSON.parse(readFileSync(file(), 'utf8')) as Partial<State> } : EMPTY
  } catch {
    // 读不出来就当作已关闭：用户可能关过，不能因为文件坏了又打开
    cached = { ...EMPTY, choice: 'off' }
  }
  return cached
}

// 先改内存再写盘：磁盘写不进去时，关闭也立刻生效
function save(patch: Partial<State>): void {
  cached = { ...state(), ...patch }
  const tmp = `${file()}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(cached, null, 2), { mode: 0o600 })
  renameSync(tmp, file())
}

// https://consoledonottrack.com
function doNotTrack(): boolean {
  const v = (process.env.DO_NOT_TRACK ?? '').trim().toLowerCase()
  return v !== '' && v !== '0' && v !== 'false'
}

function installKind(): 'docker' | 'npx' | 'npm' | 'source' {
  if (inContainer()) return 'docker'
  const here = fileURLToPath(import.meta.url)
  if (/[\\/]_npx[\\/]/.test(here)) return 'npx'
  return /[\\/]node_modules[\\/]/.test(here) ? 'npm' : 'source'
}

const OS: Partial<Record<NodeJS.Platform, string>> = { linux: 'linux', darwin: 'macos', win32: 'windows' }

const range = (n: number): string => n < 1 ? '0' : n < 10 ? '1-9' : n < 100 ? '10-99' : n < 1000 ? '100-999' : '1000+'

function payload() {
  const totals = usageTotals()
  return {
    schema: 1,
    id: state().id || NO_ID,
    version: VERSION,
    os: OS[process.platform] ?? 'other',
    node: process.versions.node.split('.')[0],
    install: installKind(),
    selftest: state().selftest,
    incidents: range(totals.incidents),
    prs: range(totals.prs)
  }
}

// 旧版里点过同意的人没有告知时间，照常发
function allowed(): boolean {
  const { choice, noticed } = state()
  if (doNotTrack() || choice === 'off') return false
  return noticed ? Date.now() - Date.parse(noticed) >= GRACE : choice === 'on'
}

async function report(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10)
  if (!allowed() || !state().id || state().last === today) return
  try {
    // 先记日期再发：记不下来就不发，保证一天最多一次
    save({ last: today })
    const res = await fetch(process.env.HEALLOOP_TELEMETRY_URL || ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': `healloop/${VERSION}` },
      body: JSON.stringify(payload()),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    })
    await res.body?.cancel()
  } catch { /* 发不出去不影响使用 */ }
}

export function initTelemetry(): void {
  if (!doNotTrack() && !state().choice && !state().last) {
    say('匿名使用统计默认开启，你在控制台看到说明满 24 小时后才会第一次发送。不想发，在「设置 → 版本」里关掉，或设置环境变量 DO_NOT_TRACK=1',
      'Anonymous usage statistics are on by default. The first report goes out no sooner than 24 hours after the console shows you the details. To opt out, turn them off in Settings → Version or set DO_NOT_TRACK=1')
  }
  setTimeout(() => void report(), 60_000).unref()
  setInterval(() => void report(), HOUR).unref()
}

export const telemetryInfo = () => ({ choice: state().choice, blocked: doNotTrack(), noticed: state().noticed !== '', sample: payload() })

// 控制台显示了告知，从这时起算一天
export function noteNotice(): void {
  if (doNotTrack() || state().choice || state().noticed) return
  save({ noticed: new Date().toISOString(), id: state().id || randomUUID() })
}

export function setTelemetry(on: boolean): void {
  if (!on) return save({ choice: 'off', id: '' })
  save({ choice: 'on', id: state().id || randomUUID() })
  void report()
}

// 自检结果只在内存里，记下来供上报用
export function noteSelftest(ok: boolean): void {
  try { save({ selftest: ok ? 'passed' : 'failed' }) } catch { /* 记不下来不影响自检 */ }
}
