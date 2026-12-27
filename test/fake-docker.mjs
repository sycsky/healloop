#!/usr/bin/env node
// 测试用的假 docker：没有任何隔离，只把容器里的路径换成宿主机上的路径，直接在本机启动。
// 用来在没装 Docker 的机器上核对参数、走通流程；隔离效果由 sandbox.docker.test.ts 在真 Docker 上验证
import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const args = process.argv.slice(2)
if (process.env.FAKE_DOCKER_LOG) appendFileSync(process.env.FAKE_DOCKER_LOG, JSON.stringify(args) + '\n')
const pidFile = name => join(tmpdir(), `fake-docker-${name}.pid`)
const [cmd] = args

if (cmd === 'version') console.log('99.0-fake')
else if (cmd === 'info') console.log('["name=seccomp,profile=builtin"]')
else if (cmd === 'image') {
  if (args.at(-1).includes('missing')) { console.error('Error: No such image: ' + args.at(-1)); process.exit(1) }
  console.log('sha256:fake')
} else if (cmd === 'pull') { console.error('Error response from daemon: manifest unknown'); process.exit(1) }
else if (cmd === 'kill') { try { process.kill(-Number(readFileSync(pidFile(args[1]), 'utf8')), 'SIGKILL') } catch { process.exit(1) } }
else if (cmd === 'run') run()

function run() {
  const mounts = []
  const env = {}
  let i = 1
  let name = ''
  let workdir = '/'
  let entry = ''
  const flags = new Set(['--rm', '--init', '-i', '--read-only'])
  for (; args[i].startsWith('-'); i++) {
    if (flags.has(args[i])) continue
    const v = args[++i]
    if (args[i - 1] === '--mount') mounts.push(Object.fromEntries(v.split(',').map(p => p.split('='))))
    else if (args[i - 1] === '-e') env[v.slice(0, v.indexOf('='))] = v.slice(v.indexOf('=') + 1)
    else if (args[i - 1] === '--name') name = v
    else if (args[i - 1] === '--workdir') workdir = v
    else if (args[i - 1] === '--entrypoint') entry = v
  }
  const image = args[i]
  if (image.includes('broken')) { console.error('docker: Error response from daemon: no such file or directory'); process.exit(127) }
  const root = mkdtempSync(join(tmpdir(), 'fake-docker-'))
  // 没有网络隔离，几个「容器」会抢同一个端口，各换一个
  const port = process.env.FAKE_DOCKER_KEEP_PORT ? '18790' : String(20000 + Math.floor(Math.random() * 40000))
  const map = s => s.replaceAll('/.healloop', root).replaceAll('18790', port)
  for (const m of mounts) {
    if (!m.dst.startsWith('/.healloop')) continue
    mkdirSync(dirname(map(m.dst)), { recursive: true })
    if (m.dst.endsWith('relay.mjs')) writeFileSync(map(m.dst), map(readFileSync(m.src, 'utf8')))
    else symlinkSync(m.src, map(m.dst))
  }
  const child = spawn(map(entry), args.slice(i + 1).map(map), {
    cwd: workdir, detached: true, stdio: 'inherit',
    env: { PATH: process.env.PATH, ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, map(v)])) }
  })
  writeFileSync(pidFile(name), String(child.pid))
  child.on('exit', (code, signal) => {
    rmSync(root, { recursive: true, force: true })
    rmSync(pidFile(name), { force: true })
    process.exit(signal ? 137 : code)
  })
}
