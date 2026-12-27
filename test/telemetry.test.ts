import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { freshData } from './helpers.js'

type Telemetry = typeof import('../src/telemetry.js')

const DAY = 24 * 3600_000
const realFetch = globalThis.fetch
let dir = ''
let sent: Record<string, unknown>[] = []
let n = 0

beforeEach(() => {
  delete process.env.DO_NOT_TRACK
  dir = freshData()
  process.env.HEALLOOP_HOME = dir
  sent = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)) as Record<string, unknown>)
    return new Response(null, { status: 204 })
  }) as typeof fetch
  freeze(Date.parse('2027-01-05T08:00:00Z'))
})
afterEach(() => {
  mock.timers.reset()
  globalThis.fetch = realFetch
})

const freeze = (now: number) => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now })
const file = () => join(dir, 'telemetry.json')
const saved = () => JSON.parse(readFileSync(file(), 'utf8')) as Record<string, string>
// 相当于重启：旧进程的定时器清掉，模块里缓存的状态重新从文件读
const start = async (): Promise<Telemetry> => {
  const now = Date.now()
  mock.timers.reset()
  freeze(now)
  const m = await import(`../src/telemetry.js?${++n}`) as Telemetry
  m.initTelemetry()
  return m
}

test('默认开启，但控制台没显示过告知就一直不发', async () => {
  const m = await start()
  mock.timers.tick(3 * DAY)
  assert.equal(sent.length, 0)
  assert.equal(m.telemetryInfo().noticed, false)
})

test('显示告知满 24 小时后才发，每天一次，重启也接着算', async () => {
  const m = await start()
  m.noteNotice()
  const { id } = m.telemetryInfo().sample
  mock.timers.tick(DAY - 60_000)
  assert.equal(sent.length, 0)
  mock.timers.tick(2 * 3600_000)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, id)
  mock.timers.tick(3600_000)
  assert.equal(sent.length, 1)
  await start()
  mock.timers.tick(DAY)
  assert.equal(sent.length, 2)
})

test('点「知道了」不会提前发', async () => {
  const m = await start()
  m.noteNotice()
  m.setTelemetry(true)
  mock.timers.tick(DAY - 60_000)
  assert.equal(sent.length, 0)
  mock.timers.tick(2 * 3600_000)
  assert.equal(sent.length, 1)
})

test('等待期内关掉就不发，id 一起删除，重启后还是关闭', async () => {
  const m = await start()
  m.noteNotice()
  m.setTelemetry(false)
  assert.equal(saved().id, '')
  const again = await start()
  again.noteNotice()
  mock.timers.tick(3 * DAY)
  assert.equal(sent.length, 0)
  assert.equal(again.telemetryInfo().choice, 'off')
})

test('旧版点过「不同意」的升级后保持关闭', async () => {
  writeFileSync(file(), JSON.stringify({ choice: 'off', id: '', last: '', selftest: 'passed' }))
  const m = await start()
  m.noteNotice()
  mock.timers.tick(3 * DAY)
  assert.equal(sent.length, 0)
})

test('旧版点过「同意」的升级后照常发', async () => {
  writeFileSync(file(), JSON.stringify({ choice: 'on', id: '3f0c9a52-7b1e-4c55-9d0a-6a2f1f7c8e41', last: '2027-01-04', selftest: 'never' }))
  await start()
  mock.timers.tick(60_000)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, '3f0c9a52-7b1e-4c55-9d0a-6a2f1f7c8e41')
})

test('选择文件读不出来时当作关闭', async () => {
  writeFileSync(file(), '{ broken')
  const m = await start()
  m.noteNotice()
  mock.timers.tick(3 * DAY)
  assert.equal(sent.length, 0)
  assert.equal(m.telemetryInfo().choice, 'off')
})

test('DO_NOT_TRACK 强制关闭，也不开始计时', async () => {
  process.env.DO_NOT_TRACK = '1'
  const m = await start()
  m.noteNotice()
  mock.timers.tick(3 * DAY)
  assert.equal(sent.length, 0)
  assert.equal(existsSync(file()), false)
})
