import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Hono } from 'hono'
import {
  auditForIncident, costToday, deleteRepo, deleteSource, getIncident, getRepo, getSetting, insertRepo,
  insertSource, listIncidents, runsForIncident, sandboxOn, updateIncident
} from './db.js'
import { dataDir } from './config.js'
import { currentEngine, engineLabel, testEngine } from './engine.js'
import { gitVersion } from './git.js'
import type { Verdict } from './review.js'
import { manualFix } from './orchestrator.js'
import { writeIn } from './safefs.js'
import { noteSelftest } from './telemetry.js'
import { dropBox, runInBox } from './sandbox.js'
import { exec, hmacHex, now, tail, uid } from './util.js'
import { ACTIVE_STATUSES, SANDBOX_DEFAULTS, SELFTEST_REPO_ID } from './types.js'
import type { Incident, IncidentStatus } from './types.js'

// 链路自检：生成带 bug 的演示项目和本地远端仓库，发一条模拟报错，走真实的修复流水线

const SOURCE_ID = 'src_selftest'
// 服务名和报错都按真实生产日志来写，避免决策模型因为看出是演示而选择忽略
const SERVICE = 'order-service'

const DEMO_FILES: Record<string, string> = {
  'package.json': `{
  "name": "order-service",
  "private": true,
  "type": "module",
  "scripts": { "test": "node --test" }
}
`,
  'src/cart.js': `// 订单结算：coupon 是可选字段，coupon.discount 为立减金额
export function orderSummary(order) {
  const count = order.items.reduce((n, item) => n + item.qty, 0)
  const subtotal = order.items.reduce((sum, item) => sum + item.price * item.qty, 0)
  return { count, total: subtotal - order.coupon.discount }
}
`,
  'test/cart.test.js': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderSummary } from '../src/cart.js'

const items = [{ price: 30, qty: 2 }, { price: 15, qty: 1 }]

test('使用优惠券', () => {
  assert.deepEqual(orderSummary({ items, coupon: { discount: 5 } }), { count: 3, total: 70 })
})

test('没有优惠券', () => {
  assert.deepEqual(orderSummary({ items }), { count: 3, total: 75 })
})
`
}

// 验收用例不进演示仓库，修复引擎看不到
const ACCEPTANCE = `import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { orderSummary } = await import(pathToFileURL(join(process.argv[2], 'src', 'cart.js')).href)
const items = [{ price: 8, qty: 5 }]
assert.deepEqual(orderSummary({ items }), { count: 5, total: 40 })
assert.deepEqual(orderSummary({ items, coupon: null }), { count: 5, total: 40 })
assert.deepEqual(orderSummary({ items, coupon: { discount: 12 } }), { count: 5, total: 28 })
assert.deepEqual(orderSummary({ items: [] }), { count: 0, total: 0 })
`

const ERROR_LOG = {
  service: SERVICE,
  level: 'error',
  message: "TypeError: Cannot read properties of undefined (reading 'discount')",
  stack: [
    "TypeError: Cannot read properties of undefined (reading 'discount')",
    '    at orderSummary (src/cart.js:5:44)',
    '    at POST /api/orders/checkout'
  ].join('\n'),
  request: { path: '/api/orders/checkout', body: { items: [{ price: 30, qty: 2 }] } }
}

export type StepState = 'pending' | 'running' | 'ok' | 'warn' | 'fail'

export interface SelftestStep {
  key: string
  label: string
  state: StepState
  detail: string
  ms: number
}

export interface Selftest {
  running: boolean
  ok: boolean | null
  incidentId: string
  startedAt: string
  steps: SelftestStep[]
}

const STEPS: [string, string][] = [
  ['env', '环境检查'],
  ['ingest', '接收日志'],
  ['decide', '决策模型'],
  ['prepare', '拉取代码'],
  ['fix', 'AI 修复'],
  ['verify', '测试验证'],
  ['aireview', 'AI 审查'],
  ['push', '提交并推送'],
  ['review', '独立复核']
]

let current: Selftest | null = null
const startTimes = new Map<string, number>()

export const getSelftest = (): Selftest | null => current

function step(key: string, state: StepState, detail = ''): void {
  const s = current!.steps.find(x => x.key === key)!
  if (state === 'running') startTimes.set(key, Date.now())
  else if (startTimes.has(key)) s.ms = Date.now() - startTimes.get(key)!
  s.state = state
  s.detail = detail
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const message = (e: unknown) => e instanceof Error ? e.message : String(e)

async function git(args: string[], cwd?: string): Promise<void> {
  await exec('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=healloop', '-c', 'user.email=healloop@localhost', '-c', 'commit.gpgsign=false', ...args], { cwd })
}

const demoRoot = () => join(dataDir(), 'selftest')
const originPath = () => join(demoRoot(), 'origin.git')

// 清掉上一次的现场，让每次自检都从同样的状态开始
function reset(): void {
  const dir = dataDir()
  for (const path of [demoRoot(), join(dir, 'repos', `${SELFTEST_REPO_ID}.git`), join(dir, 'workspaces', SELFTEST_REPO_ID)]) {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  // 旧的自检事件现场已清掉，标记为结束
  for (const inc of listIncidents(null, -1)) {
    if (inc.repo_id === SELFTEST_REPO_ID) updateIncident(inc.id, { status: 'resolved' })
  }
  deleteSource(SOURCE_ID)
  deleteRepo(SELFTEST_REPO_ID)
}

async function createDemo(): Promise<void> {
  const seed = join(demoRoot(), 'seed')
  for (const [file, content] of Object.entries(DEMO_FILES)) {
    mkdirSync(dirname(join(seed, file)), { recursive: true })
    writeFileSync(join(seed, file), content)
  }
  await git(['init', '-q'], seed)
  await git(['symbolic-ref', 'HEAD', 'refs/heads/main'], seed)
  await git(['add', '-A'], seed)
  await git(['commit', '-q', '-m', 'init'], seed)
  await git(['clone', '-q', '--bare', seed, originPath()])

  insertRepo({
    id: SELFTEST_REPO_ID, name: '自检演示项目', url: originPath(), forge: '', token: '', default_branch: 'main',
    services: [SERVICE], test_cmd: 'node --test', lint_cmd: '', build_cmd: '',
    policy: 'pr', deny_paths: ['test/**'], tools: [], skills: [], rules: [], env: {}, sandbox: SANDBOX_DEFAULTS,
    max_daily_fixes: 1_000_000, enabled: 1, consecutive_fails: 0, last_failed_at: null, created_at: now()
  })
}

// 走一遍真实的 webhook 路由（含签名校验），用完即删日志源，不留下可调用的地址
async function sendErrorLog(app: Hono): Promise<string> {
  const token = randomBytes(16).toString('hex')
  const secret = randomBytes(16).toString('hex')
  insertSource({ id: SOURCE_ID, name: '链路自检', kind: 'generic', token, secret, mapping: {}, repo_id: SELFTEST_REPO_ID, enabled: 1, created_at: now() })
  try {
    const body = JSON.stringify({ ...ERROR_LOG, traceId: uid('trace') })
    const res = await app.request(`/api/webhook/${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-signature': `sha256=${hmacHex(secret, body)}` },
      body
    })
    if (!res.ok) throw new Error(`webhook 返回 HTTP ${res.status}: ${tail(await res.text(), 200)}`)
    return (await res.json() as { results: { incidentId: string }[] }).results[0].incidentId
  } finally {
    deleteSource(SOURCE_ID)
  }
}

function incidentOrThrow(id: string): Incident {
  const inc = getIncident(id)
  if (!inc) throw new Error('自检事件已被删除')
  if (getSetting('kill_switch') === '1') throw new Error('停机开关已开启，流水线暂停')
  return inc
}

async function waitFor(id: string, done: (inc: Incident) => boolean): Promise<Incident> {
  for (;;) {
    const inc = incidentOrThrow(id)
    if (done(inc)) return inc
    await sleep(500)
  }
}

function auditNote(id: string, kind: string): string {
  const row = auditForIncident(id).filter(a => a.kind === kind).pop()
  if (!row) return ''
  const d = JSON.parse(row.detail) as { reason?: string; note?: string }
  return d.reason ?? d.note ?? ''
}

// 决策环节有问题时记录下来，但仍然手动触发修复，一次测出所有故障点
async function checkDecision(id: string): Promise<void> {
  step('decide', 'running')
  const inc = await waitFor(id, i => i.status !== 'received' && i.status !== 'triaging')
  const d = inc.decision
  if (!['escalated', 'skipped', 'notified'].includes(inc.status)) {
    step('decide', 'ok', d ? `判定修复（置信度 ${d.confidence}）` : '')
    return
  }
  const reason = auditNote(id, `triage_${inc.status}`)
  if (d) step('decide', 'warn', `模型可用，但没有判定为自动修复：${reason}。自检继续手动触发修复`)
  else step('decide', 'fail', `${reason}。自检跳过决策继续测试`)
  if (!manualFix(id)) throw new Error('无法手动触发修复')
}

// 流水线状态到自检步骤的映射。返修时状态会倒退回 fixing，步骤只前进不后退
const PIPELINE: { key: string; status: IncidentStatus }[] = [
  { key: 'prepare', status: 'preparing' },
  { key: 'fix', status: 'fixing' },
  { key: 'verify', status: 'verifying' },
  { key: 'aireview', status: 'reviewing' },
  { key: 'push', status: 'committing' }
]

async function followPipeline(id: string): Promise<boolean> {
  let at = 0
  step(PIPELINE[0].key, 'running')
  const advance = (to: number) => {
    for (; at < to; at++) {
      step(PIPELINE[at].key, 'ok')
      step(PIPELINE[at + 1].key, 'running')
    }
  }
  const finished = (i: Incident) => !['queued', ...ACTIVE_STATUSES].includes(i.status)
  const inc = await waitFor(id, i => {
    const idx = PIPELINE.findIndex(p => p.status === i.status)
    if (idx > at) advance(idx)
    return finished(i)
  })
  const run = runsForIncident(id)[0]
  const fixDetail = () => {
    const s = current!.steps.find(x => x.key === 'fix')!
    if (run && s.state === 'ok') s.detail = `本次运行合计 ${run.tokens} tokens，$${run.cost.toFixed(4)}`
  }
  if (inc.status !== 'pushed') {
    step(PIPELINE[at].key, 'fail', tail(run?.error || auditNote(id, `status_${inc.status}`), 800))
    fixDetail()
    return false
  }
  advance(PIPELINE.length - 1)
  step('push', 'ok', `分支 ${inc.branch} 已推到本地演示远端`)
  const verdict = run?.review ? JSON.parse(run.review) as Verdict : null
  // 审查调用不起来是配置问题；审查提了意见说明链路是通的
  if (!verdict) step('aireview', 'ok', '已在设置中关闭')
  else step('aireview', verdict.pass ? 'ok' : verdict.errored ? 'fail' : 'warn', verdict.summary)
  fixDetail()
  return true
}

async function review(branch: string): Promise<void> {
  step('review', 'running')
  const checkout = join(demoRoot(), 'review')
  const script = join(demoRoot(), 'acceptance.mjs')
  await git(['clone', '-q', '--branch', branch, originPath(), checkout])
  let failure = ''
  if (sandboxOn()) {
    // 验收用例会执行 AI 写的代码，同样要在沙箱里跑
    writeIn(checkout, 'acceptance.mjs', ACCEPTANCE)
    const r = await runInBox(getRepo(SELFTEST_REPO_ID)!, 'node acceptance.mjs .', { cwd: checkout, timeout: 60_000 }).finally(() => dropBox(checkout))
    if (r.code !== 0) failure = r.stderr || r.stdout
  } else {
    writeFileSync(script, ACCEPTANCE)
    await exec(process.execPath, [script, checkout], { timeout: 30_000 }).catch(e => { failure = e.stderr || message(e) })
  }
  if (failure) {
    step('review', 'fail', `推送上来的代码没有通过验收用例:\n${tail(failure, 800)}`)
    return
  }
  step('review', 'ok', '从远端取回分支，验收用例全部通过')
}

async function checkEnvironment(): Promise<void> {
  step('env', 'running')
  const version = await gitVersion()
  if (!version) throw new Error('未检测到 git')
  const budget = Number(getSetting('daily_cost_budget'))
  if (budget > 0 && costToday() >= budget) throw new Error(`今日成本已达预算上限 $${budget}`)
  const label = engineLabel(currentEngine())
  const r = await testEngine()
  // 引擎试调用失败也继续往下跑，决策模型和 git 环节仍然值得测
  if (r.ok) step('env', 'ok', `${version}；${label} 调用正常（${r.model ?? '默认模型'}）`)
  else step('env', 'fail', `${label} 调用失败: ${r.error}`)
}

async function run(app: Hono): Promise<void> {
  try {
    // 停机开关开启时流水线不会领取事件，直接结束
    if (getSetting('kill_switch') === '1') throw new Error('停机开关已开启，请先在设置页关闭')
    await checkEnvironment()

    step('ingest', 'running')
    reset()
    await createDemo()
    const id = await sendErrorLog(app)
    current!.incidentId = id
    step('ingest', 'ok', '演示项目已生成，模拟报错已送达')

    await checkDecision(id)
    if (await followPipeline(id)) await review(getIncident(id)!.branch)
  } catch (e) {
    const s = current!.steps.find(x => x.state === 'running') ?? current!.steps.find(x => x.state === 'pending')
    if (s) step(s.key, 'fail', message(e))
  } finally {
    current!.running = false
    current!.ok = current!.steps.every(s => s.state === 'ok' || s.state === 'warn')
    noteSelftest(current!.ok)
  }
}

export function startSelftest(app: Hono): boolean {
  if (current?.running) return false
  // 上一次自检的修复还没结束（例如服务端异常退出了跟踪），不能清它的现场
  if (listIncidents(null, -1).some(i => i.repo_id === SELFTEST_REPO_ID && ['triaging', 'queued', ...ACTIVE_STATUSES].includes(i.status))) return false
  startTimes.clear()
  current = {
    running: true, ok: null, incidentId: '', startedAt: now(),
    steps: STEPS.map(([key, label]) => ({ key, label, state: 'pending', detail: '', ms: 0 }))
  }
  void run(app)
  return true
}
