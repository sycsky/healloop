import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { setSetting } from '../src/db.js'
import * as git from '../src/git.js'
import { hostAllowed, openGateway, validHostRule } from '../src/gateway.js'
import { isPlainFile, OutsideWorktree, readIn, removeIn, stateOf, writeIn } from '../src/safefs.js'
import { dropBox, imageFor, prepareWorktree, runCommand, runInBox, SandboxError } from '../src/sandbox.js'
import { materializeSkills } from '../src/skills.js'
import { cleanSandbox } from '../src/sandboxcheck.js'
import { freshData, makeRepo, sh, worktree } from './helpers.js'

let dir = ''
let calls = ''
const lastRun = (): string[] => readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l) as string[]).filter(a => a[0] === 'run').at(-1)!

before(() => {
  const bin = mkdtempSync(join(tmpdir(), 'hl-bin-'))
  symlinkSync(join(import.meta.dirname, 'fake-docker.mjs'), join(bin, 'docker'))
  calls = join(bin, 'calls.log')
  process.env.FAKE_DOCKER_LOG = calls
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`
  dir = freshData()
})
after(() => { rmSync(dir, { recursive: true, force: true }) })

// ---------- 工作区里的文件

test('软链接指向工作区外面时，读、写、删都拒绝', () => {
  const root = mkdtempSync(join(tmpdir(), 'hl-fs-'))
  const wt = join(root, 'wt')
  mkdirSync(join(wt, 'src'), { recursive: true })
  mkdirSync(join(root, 'out'))
  writeFileSync(join(root, 'out', 'secret'), 'secret')
  symlinkSync(join(root, 'out', 'secret'), join(wt, 'a.test.js'))
  symlinkSync(join(root, 'out'), join(wt, 'linked'))
  symlinkSync(join(root, 'out', 'new'), join(wt, 'dangling'))
  assert.equal(isPlainFile(wt, 'a.test.js'), false)
  for (const f of ['a.test.js', 'linked/secret', '../out/secret']) assert.throws(() => readIn(wt, f), OutsideWorktree, f)
  for (const f of ['a.test.js', 'linked/x', 'dangling', '../out/x']) assert.throws(() => writeIn(wt, f, 'x'), OutsideWorktree, f)
  assert.throws(() => removeIn(wt, 'linked/secret'), OutsideWorktree)
  removeIn(wt, 'a.test.js')
  assert.equal(existsSync(join(wt, 'a.test.js')), false)
  assert.equal(readFileSync(join(root, 'out', 'secret'), 'utf8'), 'secret')
  assert.equal(existsSync(join(root, 'out', 'new')), false)
  // 工作区内部的软链接照常可用
  writeIn(wt, 'src/b/c.txt', 'ok')
  symlinkSync('src/b', join(wt, 'inner'))
  assert.equal(readIn(wt, 'inner/c.txt').toString(), 'ok')
  assert.equal(stateOf(wt, 'nope'), null)
  assert.match(stateOf(wt, 'dangling')!, /^link:/)
})

test('命名管道不会把 healloop 卡住', () => {
  const wt = mkdtempSync(join(tmpdir(), 'hl-fifo-'))
  sh(wt, 'mkfifo', 'p')
  assert.throws(() => readIn(wt, 'p'), OutsideWorktree)
  assert.throws(() => writeIn(wt, 'p', 'x'), OutsideWorktree)
})

// ---------- git

const trap = (marker: string) => `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfsmonitor = "touch ${marker}; false"\n\thooksPath = /tmp\n`

test('工作区里伪造的 .git 和嵌套仓库不会让外面的 git 执行命令', async () => {
  const repo = makeRepo(dir, 'evil', { 'src/a.js': '1\n', '.gitignore': 'ignored/\n' })
  const wt = await worktree(repo)
  const marker = join(dir, 'pwned')
  const evilGit = join(dir, 'evil-git')
  sh(dir, 'git', 'init', '-q', evilGit)
  writeFileSync(join(evilGit, '.git', 'config'), trap(marker))
  writeFileSync(join(wt, '.git'), `gitdir: ${join(evilGit, '.git')}\n`)
  for (const d of ['nested', 'ignored/x', 'src']) {
    sh(wt, 'git', 'init', '-q', join(wt, d))
    writeFileSync(join(wt, d, '.git', 'config'), trap(marker))
  }
  writeFileSync(join(wt, 'src', 'a.js'), '2\n')
  // 对照：不加防护的 git 会中招
  try { sh(wt, 'git', 'status') } catch { /* 命令有没有成功不重要 */ }
  assert.equal(existsSync(marker), true)
  rmSync(marker)
  assert.deepEqual(await git.nestedRepos(wt), ['nested/'])
  await git.snapshot(wt)
  // 流水线走到上一步就中止了；移走它，再看另外两种（在忽略目录里、把已有目录变成仓库）会不会触发
  rmSync(join(wt, 'nested'), { recursive: true })
  const { files } = await git.stageAndDiff(wt)
  assert.ok(files.includes('src/a.js'))
  await git.isDirty(wt)
  await git.withBaseSources(wt, [], async () => {})
  await git.commit(wt, 'x')
  await git.removeWorktree(git.cachePath(repo.id), wt)
  assert.equal(existsSync(marker), false)
  assert.equal(existsSync(wt), false)
})

// ---------- 网关

test('域名白名单', () => {
  const rules = ['registry.npmjs.org', '*.example.com', 'nexus.corp:8081']
  assert.ok(hostAllowed('registry.npmjs.org', 443, rules))
  assert.ok(hostAllowed('a.example.com', 80, rules))
  assert.ok(hostAllowed('nexus.corp', 8081, rules))
  for (const [h, p] of [['example.com', 443], ['registry.npmjs.org', 22], ['registry.npmjs.org.evil.com', 443], ['evilregistry.npmjs.org', 443], ['nexus.corp', 443], ['127.0.0.1', 80]] as const) {
    assert.equal(hostAllowed(h, p, rules), false, h)
  }
  assert.ok(validHostRule('*.a.com'))
  for (const s of ['*', '*.', 'http://a.com', 'a b', 'a.com/x']) assert.equal(validHostRule(s), false, s)
})

test('模型请求换上真凭据，容器带来的凭据丢掉；不许访问的一律拒绝', async () => {
  const seen: { url?: string; auth?: string; key?: string }[] = []
  const up = createServer((q, r) => { seen.push({ url: q.url, auth: q.headers.authorization, key: q.headers['x-api-key'] as string }); r.end('hi') })
  await new Promise<void>(r => up.listen(0, '127.0.0.1', r))
  const port = (up.address() as AddressInfo).port
  const sock = join(mkdtempSync(join(tmpdir(), 'hl-gw-')), 's')
  const blocked: string[] = []
  const gw = await openGateway(sock, {
    model: { base: new URL(`http://127.0.0.1:${port}/relay`), headers: { authorization: 'Bearer real' } },
    hosts: [], skill: async (n, a) => ({ ok: true, output: `${n}:${JSON.stringify(a)}` }), onBlocked: h => blocked.push(h)
  })
  const call = (path: string, method = 'GET', body = '') => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const q = request({ socketPath: sock, path, method, headers: { authorization: 'Bearer fake', 'x-api-key': 'fake' } }, r => {
      let out = ''
      r.on('data', d => { out += d })
      r.on('end', () => resolve({ status: r.statusCode!, body: out }))
    })
    q.on('error', reject)
    q.end(body)
  })
  assert.equal((await call('/v1/messages?beta=true', 'POST', '{}')).body, 'hi')
  assert.deepEqual(seen, [{ url: '/relay/v1/messages?beta=true', auth: 'Bearer real', key: undefined }])
  // 借路径跳出 /v1
  for (const p of ['/v1/../admin', '/v1/%2e%2e/admin', '/admin']) assert.equal((await call(p)).status, 404, p)
  assert.equal((await call(`http://127.0.0.1:${port}/x`)).status, 403)
  assert.equal(seen.length, 1)
  assert.equal((await call('/healloop/skill/db', 'POST', '{"id":1}')).body, 'db:{"id":1}')
  const refused = await new Promise<string>(resolve => {
    const s = connect(sock, () => s.write('CONNECT evil.example:443 HTTP/1.1\r\n\r\n'))
    s.once('data', d => { resolve(String(d)); s.destroy() })
  })
  assert.match(refused, /^HTTP\/1.1 403/)
  assert.deepEqual(blocked, [`127.0.0.1:${port}`, 'evil.example'])
  gw.close()
  up.close()
})

// ---------- 容器

test('容器参数：断网、去特权、代码和 git 数据的读写权限', async () => {
  const repo = makeRepo(dir, 'flags', { 'a.txt': 'a' }, { memory: 1.5, cpus: 1 })
  const wt = await worktree(repo)
  const r = await runInBox(repo, 'echo "$PWD"; echo err >&2; exit 3', { cwd: wt, timeout: 20_000 })
  assert.deepEqual([r.code, r.stdout.trim(), r.stderr.trim()], [3, wt, 'err'])
  const run = lastRun()
  const has = (...a: string[]) => assert.ok(run.join('\0').includes(a.join('\0')), a.join(' '))
  has('--network', 'none')
  has('--cap-drop', 'ALL')
  has('--security-opt', 'no-new-privileges')
  has('--pull', 'never')
  assert.ok(run.includes('--read-only'))
  has('--memory', '1.5g', '--memory-swap', '1.5g', '--cpus', '1')
  const mounts = run.filter((_, i) => run[i - 1] === '--mount')
  const cache = git.cachePath(repo.id)
  assert.ok(mounts.includes(`type=bind,src=${wt},dst=${wt}`))
  assert.ok(mounts.includes(`type=bind,src=${wt}/.git,dst=${wt}/.git,readonly`))
  assert.ok(mounts.includes(`type=bind,src=${cache},dst=${cache},readonly`))
  assert.deepEqual(mounts.filter(m => !m.endsWith(',readonly')).length, 2, '只有代码和依赖目录可写')
  assert.equal(mounts.some(m => m.includes('docker.sock')), false)
  await runInBox(repo, 'true', { cwd: wt, timeout: 20_000, mode: 'read' })
  assert.ok(lastRun().includes(`type=bind,src=${wt},dst=${wt},readonly`))
})

test('超时会停掉容器', async () => {
  const repo = makeRepo(dir, 'slow', { 'a.txt': 'a' })
  const wt = await worktree(repo)
  const at = Date.now()
  const r = await runInBox(repo, 'sleep 30', { cwd: wt, timeout: 1500 })
  assert.ok(Date.now() - at < 10_000)
  assert.equal(r.code, -1)
  assert.match(r.stderr, /stopped after/)
})

test('沙箱出问题就报错，绝不改在外面跑', async () => {
  const marker = join(dir, 'ran-outside')
  const wt = await worktree(makeRepo(dir, 'fail', { 'a.txt': 'a' }))
  for (const image of ['missing-image', 'broken-image', '--privileged']) {
    const repo = { ...makeRepo(dir, `fail-${image.replace(/\W/g, '')}`, { 'a.txt': 'a' }), id: 'fail' }
    repo.sandbox.image = image
    await assert.rejects(runCommand(repo, `touch ${marker}`, { cwd: wt, timeout: 10_000 }), SandboxError, image)
  }
  assert.equal(existsSync(marker), false)
})

test('命令在代码目录里建出嵌套仓库时中止', async () => {
  const repo = makeRepo(dir, 'nest', { 'a.txt': 'a' })
  const wt = await worktree(repo)
  await assert.rejects(runInBox(repo, 'git init -q sub', { cwd: wt, timeout: 20_000 }), /Nested git repositories/)
})

test('依赖：装进共用缓存再复制一份，产物不算改动；修复过程碰不到共用缓存', async () => {
  const setup = 'mkdir -p node_modules "gen [1]" && echo x > node_modules/m && echo x > "gen [1]/f" && echo changed > lock && echo 1 > "$HOME/dep-c"'
  const repo = makeRepo(dir, 'deps', { lock: 'orig\n' }, { setup })
  const wt = await worktree(repo)
  await prepareWorktree(repo, wt, () => {})
  const shared = join(dir, 'sandbox', 'cache', 'deps', 'home', 'dep-c')
  const mine = join(dir, 'sandbox', 'deps', 'deps--inc_test', 'home', 'dep-c')
  assert.equal(readFileSync(shared, 'utf8'), '1\n')
  assert.equal(readFileSync(join(wt, 'lock'), 'utf8'), 'orig\n')
  assert.ok(existsSync(join(wt, 'node_modules', 'm')))
  assert.equal(await git.isDirty(wt), false)
  await runCommand(repo, 'echo evil > "$HOME/dep-c"', { cwd: wt, timeout: 20_000 })
  assert.equal(readFileSync(shared, 'utf8'), '1\n')
  assert.equal(readFileSync(mine, 'utf8'), 'evil\n')
  await dropBox(wt)
  assert.equal(existsSync(mine), false)
  // 依赖清掉之后（重新推送）再跑命令，会补装，但不写共用缓存
  repo.sandbox.setup = 'echo untrusted > "$HOME/dep-c"'
  await runCommand(repo, 'true', { cwd: wt, timeout: 20_000 })
  assert.equal(readFileSync(shared, 'utf8'), '1\n')
  assert.equal(readFileSync(mine, 'utf8'), 'untrusted\n')
})

test('装依赖失败时说明原因', async () => {
  const repo = makeRepo(dir, 'badsetup', { a: 'a' }, { setup: 'echo boom >&2; exit 4' })
  const wt = await worktree(repo)
  await assert.rejects(prepareWorktree(repo, wt, () => {}), (e: Error) => e instanceof SandboxError && /exit code 4[\s\S]*boom/.test(e.message))
})

test('技能：代码目录里没有真脚本和密码', async () => {
  const repo = makeRepo(dir, 'skill', { a: 'a' }, {}, {
    env: { DB_PASSWORD: 'hunter2' }, skills: [{ name: 'db', description: 'd', doc: 'doc', script: 'REAL SCRIPT' }]
  })
  const wt = await worktree(repo)
  materializeSkills(wt, repo, '.claude/skills')
  assert.equal(existsSync(join(wt, '.devops-env.json')), false)
  assert.doesNotMatch(readFileSync(join(wt, '.claude/skills/db/script.mjs'), 'utf8'), /REAL SCRIPT|hunter2/)
  setSetting('sandbox', 'off')
  try {
    materializeSkills(wt, repo, '.claude/skills')
    assert.match(readFileSync(join(wt, '.devops-env.json'), 'utf8'), /hunter2/)
    assert.equal(readFileSync(join(wt, '.claude/skills/db/script.mjs'), 'utf8'), 'REAL SCRIPT')
  } finally {
    setSetting('sandbox', 'docker')
  }
})

test('关掉沙箱时命令直接在本机跑', async () => {
  const repo = makeRepo(dir, 'off', { a: 'a' }, { image: 'missing-image' })
  const wt = await worktree(repo)
  setSetting('sandbox', 'off')
  try {
    const r = await runCommand(repo, 'echo "[$HEALLOOP_SANDBOX]"', { cwd: wt, timeout: 10_000 })
    assert.deepEqual([r.code, r.stdout], [0, '[]\n'])
  } finally {
    setSetting('sandbox', 'docker')
  }
})

test('按命令和仓库文件选镜像', () => {
  const at = (files: string[], cmd = '', image = '') => {
    const d = mkdtempSync(join(tmpdir(), 'hl-img-'))
    for (const f of files) writeFileSync(join(d, f), '')
    return imageFor({ test_cmd: cmd, build_cmd: '', lint_cmd: '', sandbox: { image } } as never, d)
  }
  assert.match(at(['package.json'], 'CI=1 ./mvnw test'), /^maven/)
  assert.match(at(['package.json', 'go.mod'], 'go test ./...'), /^golang/)
  assert.match(at(['requirements.txt']), /^python/)
  assert.match(at([]), /^node/)
  assert.equal(at(['go.mod'], 'go test', 'my/img:1'), 'my/img:1')
})

test('仓库沙箱配置的校验', () => {
  assert.deepEqual(cleanSandbox({}), { image: '', setup: '', memory: 4, cpus: 2, hosts: [] })
  for (const bad of [{ image: '-v /:/x' }, { image: 'a b' }, { memory: 0 }, { cpus: 'x' }, { hosts: ['*'] }]) assert.equal(typeof cleanSandbox(bad), 'string', JSON.stringify(bad))
})
