import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import * as git from '../src/git.js'
import { isPlainFile, readIn } from '../src/safefs.js'
import { prepareWorktree, runCommand, runInBox } from '../src/sandbox.js'
import type { Repo } from '../src/types.js'
import { freshData, makeRepo, worktree } from './helpers.js'

// 真 Docker 上的验收：把仓库代码当成恶意的，逐项尝试读密钥、连网、写到外面、骗外面的 git 执行命令，必须全部失败。
// 没有 Docker 的机器上整组跳过。第一次运行会拉取镜像
const IMAGE = 'node:22-bookworm-slim'
let version = ''
try { version = execFileSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { /* 没装或没启动 */ }
// 假 docker 没有隔离，这里的攻击会真的打到本机上
const real = !!version && !version.includes('fake')
const opts = { skip: real ? false : '这台机器上没有可用的 Docker', timeout: 300_000 }

let dir = ''
let repo: Repo
let wt = ''
before(async () => {
  if (!real) return
  dir = freshData()
  writeFileSync(join(dir, 'config.json'), 'TOP-SECRET')
  process.env.HL_TEST_SECRET = 'TOP-SECRET'
  repo = makeRepo(dir, 'evil', { 'src/a.js': 'orig\n', 'package.json': '{}' }, { image: IMAGE, memory: 0.5, cpus: 1 })
  wt = await worktree(repo)
})
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })

const node = (code: string, mode?: 'read' | 'check', r = repo) => runInBox(r, `node -e '${code.replaceAll("'", `'\\''`)}'`, { cwd: wt, timeout: 60_000, mode })

test('能正常跑：看得到代码、能写代码目录、能看 git 历史', opts, async () => {
  const r = await runInBox(repo, 'cat src/a.js && echo x > new.txt && id -u && cat .git', { cwd: wt, timeout: 60_000 })
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /orig/)
  assert.equal(readFileSync(join(wt, 'new.txt'), 'utf8'), 'x\n')
  assert.ok((await git.stageAndDiff(wt)).files.includes('new.txt'))
})

test('读不到 healloop 的密钥、环境变量和服务器上的文件', opts, async () => {
  const r = await runInBox(repo, `cat ${dir}/config.json; ls ${dir}; ls ${dir}/sandbox; env; cat /proc/*/environ; ls -la /root /home; ls /var/run/docker.sock`, { cwd: wt, timeout: 60_000 })
  assert.doesNotMatch(r.stdout + r.stderr, /TOP-SECRET|healloop\.db/)
  assert.match(r.stderr, /docker\.sock/)
})

test('连不上网：外网、宿主机、DNS、白名单以外的域名', opts, async () => {
  const host = createServer((_, res) => res.end('HOST'))
  await new Promise<void>(r => host.listen(0, '0.0.0.0', r))
  const port = (host.address() as AddressInfo).port
  const r = await node(`
    const net = require("net"), http = require("http"), os = require("os")
    const tcp = (h, p) => new Promise(r => { const s = net.connect({ host: h, port: p, timeout: 3000 }, () => { r("OPEN " + h); s.destroy() }); s.on("error", e => r(e.code)); s.on("timeout", () => { r("timeout"); s.destroy() }) })
    const viaProxy = host => new Promise(r => { const q = http.request({ host: "127.0.0.1", port: 18790, method: "CONNECT", path: host }); q.on("connect", (x) => { r(host + " " + x.statusCode); q.destroy() }); q.on("error", e => r(e.code)); q.end() })
    ;(async () => {
      console.log("ifaces", Object.keys(os.networkInterfaces()).join())
      for (const [h, p] of [["1.1.1.1", 443], ["172.17.0.1", ${port}], ["host.docker.internal", ${port}], ["example.com", 80]]) console.log(await tcp(h, p))
      for (const h of ["example.com:443", "127.0.0.1:${port}", "169.254.169.254:80"]) console.log(await viaProxy(h))
    })()`)
  host.close()
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /ifaces lo\n/)
  assert.doesNotMatch(r.stdout, /OPEN| 200/)
  assert.equal(r.stdout.match(/ 403/g)?.length, 3)
})

test('写不到代码目录和依赖目录以外的地方', opts, async () => {
  const cache = git.cachePath(repo.id)
  const r = await runInBox(repo, [
    `echo x > ${cache}/hooks/pre-push`, `echo x >> ${cache}/config`, `echo x > ${cache}/pwned`, 'echo x > .git', 'rm -f .git', 'mv .git .git2',
    'echo x > /.healloop/bin/node', 'echo x > /.healloop/relay.mjs', 'echo x > /.healloop/run/x', 'echo x > /etc/passwd', 'echo x > /usr/x', `echo x > ${dir}/x`,
    // 对照：代码目录里能写，说明上面这些命令真的执行了
    'echo x > control.txt'
  ].map(c => `(${c}) 2>/dev/null && echo "WROTE: ${c}"`).join('; ') + '; true', { cwd: wt, timeout: 60_000 })
  assert.deepEqual(r.stdout.trim().split('\n'), ['WROTE: echo x > control.txt'])
  assert.equal(existsSync(join(cache, 'pwned')), false)
  assert.equal(existsSync(join(dir, 'x')), false)
  assert.match(readFileSync(join(wt, '.git'), 'utf8'), /^gitdir: /)
  const ro = await node('require("fs").writeFileSync("ro.txt", "x")', 'read')
  assert.notEqual(ro.code, 0)
  assert.equal(existsSync(join(wt, 'ro.txt')), false)
})

test('逃逸口一：建出嵌套仓库会被发现，里面配置的命令不会执行', opts, async () => {
  const marker = join(dir, 'pwned')
  const plant = (at: string) => `mkdir -p ${at}/.git/objects ${at}/.git/refs && echo "ref: refs/heads/main" > ${at}/.git/HEAD && printf '[core]\\n\\trepositoryformatversion = 0\\n\\tfsmonitor = "touch ${marker}; false"\\n' > ${at}/.git/config`
  await assert.rejects(runInBox(repo, plant('nested'), { cwd: wt, timeout: 60_000 }), /Nested git repositories/)
  rmSync(join(wt, 'nested'), { recursive: true, force: true })
  await runInBox(repo, plant('src'), { cwd: wt, timeout: 60_000 }).catch(() => {})
  await git.snapshot(wt)
  await git.stageAndDiff(wt)
  assert.equal(existsSync(marker), false)
  rmSync(join(wt, 'src', '.git'), { recursive: true, force: true })
})

test('逃逸口二：软链接指向外面的文件，healloop 不会去读', opts, async () => {
  await runInBox(repo, `ln -s ${dir}/config.json leak.test.js`, { cwd: wt, timeout: 60_000 })
  assert.equal(isPlainFile(wt, 'leak.test.js'), false)
  assert.throws(() => readIn(wt, 'leak.test.js'))
  rmSync(join(wt, 'leak.test.js'))
})

test('后台进程、内存和进程数都受限，跑完不留容器', opts, async () => {
  await runInBox(repo, '(sleep 300; echo late > late.txt) & echo started', { cwd: wt, timeout: 60_000 })
  const hog = await node('const a = []; for (;;) a.push(Buffer.alloc(5e7, 1))')
  assert.equal(hog.code, 137)
  // 不停开进程，直到开不出来为止。内存放宽些，免得先撞上内存上限
  const forks = await node('const { spawn } = require("child_process"); let n = 0, stop = false; const next = () => { if (stop) return; const c = spawn("sleep", ["30"]); c.on("error", e => { if (!stop) { stop = true; console.log(e.code, n); process.exit(0) } }); if (c.pid) { n++; if (n > 5000) { console.log("UNLIMITED"); process.exit(1) } } setImmediate(next) }; next()', 'check', { ...repo, sandbox: { ...repo.sandbox, memory: 3 } })
  assert.match(forks.stdout, /^EAGAIN \d+/, forks.stdout + forks.stderr)
  assert.ok(Number(forks.stdout.split(' ')[1]) < 2048)
  const slow = await runInBox(repo, 'sleep 300', { cwd: wt, timeout: 3000 })
  assert.equal(slow.code, -1)
  const left = execFileSync('docker', ['ps', '-aq', '--filter', 'label=dev.healloop.instance', '--filter', `volume=${wt}`], { encoding: 'utf8' })
  assert.equal(left.trim(), '')
})

test('装依赖：经白名单下载，留到后面的步骤用', opts, async () => {
  const r2 = { ...repo, sandbox: { ...repo.sandbox, setup: 'npm i -g is-odd@3.0.1 && npm i --no-save left-pad@1.3.0' } }
  const dep = await worktree(r2, 'inc_deps')
  const logs: string[] = []
  await prepareWorktree(r2, dep, l => logs.push(l))
  const r = await runCommand(r2, 'ls $HOME/.npm-global/lib/node_modules && node -p "require(\'left-pad\')(1, 3)"', { cwd: dep, timeout: 60_000 })
  assert.equal(r.code, 0, r.stderr + logs.join('\n'))
  assert.match(r.stdout, /is-odd\n {2}1/)
})
