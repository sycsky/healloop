// 放进沙箱容器里运行的两个小脚本。它们不是 healloop 进程的一部分，所以写成文本，启动时落到数据目录再只读挂进去。
// 只用 Node 自带模块，语法保守：仓库镜像里的 Node 可能很旧

export const RELAY_PORT = 18790

// Maven 不看代理环境变量，只认 settings.xml
const MAVEN_SETTINGS = `<settings><proxies>${['http', 'https'].map(s =>
  `<proxy><id>healloop-${s}</id><active>true</active><protocol>${s}</protocol><host>127.0.0.1</host><port>${RELAY_PORT}</port><nonProxyHosts>localhost|127.0.0.1</nonProxyHosts></proxy>`).join('')}</proxies></settings>`

// 容器的第一个进程：在容器里的 127.0.0.1 上开一个端口，原样转到 healloop 的 Unix socket，再启动真正的命令
export const RELAY = `import net from 'node:net'
import http from 'node:http'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { constants } from 'node:os'

const SOCK = '/.healloop/run/s'
const [cmd, ...args] = process.argv.slice(2)

const server = net.createServer(c => {
  const u = net.connect(SOCK)
  c.on('error', () => u.destroy())
  u.on('error', () => c.destroy())
  c.on('close', () => u.destroy())
  u.on('close', () => c.destroy())
  c.pipe(u)
  u.pipe(c)
})
const fail = e => { console.error('healloop sandbox: ' + (e && e.message || e)); process.exit(125) }
server.on('error', fail)
server.listen(${RELAY_PORT}, '127.0.0.1', () => {
  const req = http.get({ socketPath: SOCK, path: '/healloop/started' }, res => { res.resume(); res.on('end', run) })
  req.on('error', fail)
})

function run() {
  const home = process.env.HOME
  // 用户目录在容器里可以随便改，所以由容器里的程序来写，healloop 不在外面碰它
  try {
    fs.mkdirSync(home + '/.m2', { recursive: true })
    fs.writeFileSync(home + '/.m2/settings.xml', \`${MAVEN_SETTINGS}\`, { flag: 'wx' })
  } catch (e) { /* 已经有了 */ }
  // 镜像自带的命令优先，其次是装在用户目录里的，最后才是挂进来的 node
  const path = [process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    home + '/.local/bin', home + '/.npm-global/bin', home + '/go/bin', home + '/.cargo/bin', '/.healloop/bin'].join(':')
  const env = Object.assign({}, process.env, { PATH: path })
  const child = spawn(cmd, args, { stdio: 'inherit', env })
  child.on('error', e => { console.error(String(e && e.message || e)); process.exit(e && e.code === 'ENOENT' ? 127 : 126) })
  child.on('exit', (code, signal) => process.exit(signal ? 128 + (constants.signals[signal] || 0) : code))
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => child.kill(s))
}
`

// 沙箱里的技能脚本换成这个：参数转给 healloop，由它在外面跑真正的脚本，数据库密码之类的配置不进容器
export const skillStub = (name: string): string => `import http from 'node:http'

const body = process.argv[2] || '{}'
const req = http.request({
  host: '127.0.0.1', port: ${RELAY_PORT}, method: 'POST', path: '/healloop/skill/${encodeURIComponent(name)}',
  headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
}, res => {
  let out = ''
  res.setEncoding('utf8')
  res.on('data', d => { out += d })
  res.on('end', () => {
    if (res.statusCode === 200) console.log(out)
    else { console.error(out); process.exitCode = 1 }
  })
})
req.on('error', e => { console.error(e.message); process.exitCode = 1 })
req.end(body)
`
