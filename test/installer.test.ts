import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, test } from 'node:test'
import './helpers.js'
import { installPackage, locate, managedVersion } from '../src/installer.js'

// 用假的 npm 往 --prefix 里放一个小包，不联网
let home = ''
let path = ''

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'hl-inst-'))
  path = join(home, 'path')
  mkdirSync(path)
  process.env.HEALLOOP_HOME = join(home, 'data')
  process.env.HOME = home
  process.env.PATH = path
})

const program = (file: string, text: string) => {
  writeFileSync(file, `#!/bin/sh\necho ${text}\n`)
  chmodSync(file, 0o755)
}

const PKG = {
  claude: { dir: '@anthropic-ai/claude-code', script: 'install.cjs', code: 'const fs = require("fs")', bin: 'bin/claude.exe' },
  opencode: { dir: 'opencode-ai', script: 'postinstall.mjs', code: 'import fs from "fs"', bin: 'bin/opencode.exe' }
}

function fakeNpm(name: keyof typeof PKG, version: string, body = `#!/bin/sh\necho ${version}\n`) {
  const calls: string[][] = []
  const run = async (args: string[]) => {
    calls.push(args)
    const { dir, script, code, bin } = PKG[name]
    const root = join(args[args.indexOf('--prefix') + 1], 'node_modules', dir)
    mkdirSync(join(root, 'bin'), { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version }))
    writeFileSync(join(root, script), `${code}\nfs.writeFileSync(${JSON.stringify(bin)}, ${JSON.stringify(body)}, { mode: 0o755 })\n`)
    return ''
  }
  return { run, calls }
}
const leftovers = () => readdirSync(join(home, 'data', 'engines')).filter(f => /\.(new|old)$/.test(f))

for (const name of ['claude', 'opencode'] as const) {
  test(`${name}：没有就装一份，再装一次就是更新`, async () => {
    assert.deepEqual(locate(name, name), { bin: '', managed: false })
    const npm = fakeNpm(name, '1.0.0')
    await installPackage(name, undefined, npm.run)
    const own = join(home, 'data', 'engines', name, 'node_modules', PKG[name].dir, PKG[name].bin)
    assert.deepEqual(locate(name, name), { bin: own, managed: true })
    assert.equal(managedVersion(name), '1.0.0')
    assert.ok(npm.calls[0].includes('--ignore-scripts') && npm.calls[0].includes('--global=false'))

    let swapped = 0
    await installPackage(name, () => { swapped++; assert.equal(managedVersion(name), '1.0.0', '换之前旧的还在') }, fakeNpm(name, '2.0.0').run)
    assert.equal(swapped, 1)
    assert.equal(managedVersion(name), '2.0.0')
    assert.deepEqual(leftovers(), [])
  })
}

test('服务器上已经有的优先：PATH、官方安装脚本的目录、指定的路径', async () => {
  await installPackage('claude', undefined, fakeNpm('claude', '1.0.0').run)
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  const official = join(home, '.local', 'bin', 'claude')
  program(official, 'official')
  assert.deepEqual(locate('claude', 'claude'), { bin: official, managed: false })
  program(join(path, 'claude'), 'system')
  assert.deepEqual(locate('claude', 'claude'), { bin: join(path, 'claude'), managed: false })
  assert.deepEqual(locate('claude', official), { bin: official, managed: false })
})

test('没有执行权限的、同名的目录都不算装了', () => {
  writeFileSync(join(path, 'claude'), '')
  chmodSync(join(path, 'claude'), 0o644)
  mkdirSync(join(path, 'opencode'))
  assert.equal(locate('claude', 'claude').bin, '')
  assert.equal(locate('opencode', 'opencode').bin, '')
})

test('更新失败时原来的照常能用', async () => {
  await installPackage('claude', undefined, fakeNpm('claude', '1.0.0').run)
  const { bin } = locate('claude', 'claude')
  // 下载失败、装出来的跑不起来、临要换时又有活在干
  await assert.rejects(installPackage('claude', undefined, async () => { throw new Error('npm error network') }), /network/)
  await assert.rejects(installPackage('claude', undefined, fakeNpm('claude', '2.0.0', '#!/bin/sh\nexit 1\n').run))
  await assert.rejects(installPackage('claude', () => { throw new Error('有事件正在处理中') }, fakeNpm('claude', '2.0.0').run), /正在处理/)
  assert.equal(managedVersion('claude'), '1.0.0')
  assert.match(readFileSync(bin, 'utf8'), /1\.0\.0/)
  assert.deepEqual(leftovers(), [])
})

test('上次换到一半断了：先还原旧的再装', async () => {
  await installPackage('claude', undefined, fakeNpm('claude', '1.0.0').run)
  const dir = join(home, 'data', 'engines', 'claude')
  renameSync(dir, `${dir}.old`)
  await assert.rejects(installPackage('claude', undefined, async () => { throw new Error('npm error network') }))
  assert.ok(existsSync(dir))
  assert.equal(managedVersion('claude'), '1.0.0')
})
