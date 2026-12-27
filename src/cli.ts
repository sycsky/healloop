import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { MIN_PASSWORD } from './password.js'
import { die, T, warn } from './term.js'

export interface CliOptions {
  host?: string
  port?: number
  // true：只写了 --password，要提示输入
  password?: string | true
  help?: boolean
  version?: boolean
}

export const HELP = () => T(`用法: healloop [选项]

  --host <地址>        监听地址，默认 127.0.0.1（只有本机能访问）
  -p, --port <端口>    监听端口，默认 8787
  --password [密码]    设置新的管理密码，第一次启动和忘了密码时都能用。
                       healloop 正在运行也可以执行，马上生效。
                       只写 --password 会提示你输入，密码不会留在命令历史里
  -v, --version        显示版本
  -h, --help           显示这段说明

环境变量:
  HEALLOOP_HOME        数据目录，默认 ~/.healloop
  HEALLOOP_HOST        同 --host
  HEALLOOP_PORT        同 --port
  HEALLOOP_PASSWORD    管理密码，适合写在容器和服务的配置里

手册: https://github.com/sycsky/healloop/blob/main/docs/guide.md`, `Usage: healloop [options]

  --host <address>     Address to listen on. Default: 127.0.0.1 (this machine only)
  -p, --port <port>    Port to listen on. Default: 8787
  --password [value]   Set a new admin password. Works on first start and when
                       you've forgotten it, and takes effect right away even if
                       healloop is already running. Leave the value out to be
                       prompted, which keeps it out of your shell history
  -v, --version        Print the version
  -h, --help           Print this help

Environment variables:
  HEALLOOP_HOME        Data directory. Default: ~/.healloop
  HEALLOOP_HOST        Same as --host
  HEALLOOP_PORT        Same as --port
  HEALLOOP_PASSWORD    Admin password, for container and service configuration

Manual: https://github.com/sycsky/healloop/blob/main/docs/guide.en.md`)

export function toPort(value: string, from: string): number {
  const port = Number(value)
  if (!/^\d+$/.test(value.trim()) || port < 1 || port > 65535) {
    die(`${from} 要填 1 到 65535 之间的端口号，现在是「${value}」`, `${from} must be a port number from 1 to 65535, got "${value}"`)
  }
  return port
}

export function parseCli(argv: string[]): CliOptions {
  const o: CliOptions = {}
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].startsWith('--') && argv[i].includes('=')
      ? [argv[i].slice(0, argv[i].indexOf('=')), argv[i].slice(argv[i].indexOf('=') + 1)]
      : [argv[i], undefined]
    // 选项后面的值；下一个又是选项就当没写。密码以 - 开头时要用 --password=… 的写法
    const value = (): string | undefined => inline ?? (argv[i + 1] !== undefined && !argv[i + 1].startsWith('-') ? argv[++i] : undefined)
    const need = (): string => value() || die(`${name} 后面要写值`, `${name} needs a value`)
    if (name === '--help' || name === '-h') o.help = true
    else if (name === '--version' || name === '-v') o.version = true
    else if (name === '--host') o.host = need()
    else if (name === '--port' || name === '-p') o.port = toPort(need(), name)
    else if (name === '--password') o.password = value() || true
    // 只提醒不退出：以前这些参数都被忽略，写在服务配置里的不能因为升级就起不来
    else warn(`不认识的参数 ${name}，已忽略。运行 healloop --help 看有哪些参数`, `Ignoring unknown option ${name}. Run healloop --help for the list`)
  }
  return o
}

// 自己重启时用的参数：--password 只管这一次，带着它重启会把后来在网页上改的密码又改回去
export function restartArgs(argv: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--password=')) continue
    if (argv[i] === '--password') {
      if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) i++
      continue
    }
    out.push(argv[i])
  }
  return out
}

// 在终端里问密码，不回显。先接管终端再打印提示，中间没有会显示出来的空档
async function promptPassword(): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: new Writable({ write: (_c, _e, done) => done() }), terminal: true })
  rl.on('SIGINT', () => { rl.close(); process.stdout.write('\n'); process.exit(130) })
  const ask = (question: string) => new Promise<string>(resolve => {
    rl.question('', answer => { process.stdout.write('\n'); resolve(answer) })
    process.stdout.write(question)
  })
  try {
    for (;;) {
      const first = await ask(T('新密码（输入时不显示）: ', 'New password (hidden as you type): '))
      if (first.length < MIN_PASSWORD) { console.log(T(`密码至少 ${MIN_PASSWORD} 位，再来一次`, `At least ${MIN_PASSWORD} characters. Try again`)); continue }
      if (await ask(T('再输一次: ', 'Again: ')) === first) return first
      console.log(T('两次输入的不一样，再来一次', 'The two didn’t match. Try again'))
    }
  } finally {
    rl.close()
  }
}

// --password 的值；没写值就在终端里问
export async function passwordFrom(option: string | true): Promise<string> {
  if (option !== true) {
    if (option.length < MIN_PASSWORD) die(`密码至少 ${MIN_PASSWORD} 位`, `The password needs at least ${MIN_PASSWORD} characters`)
    return option
  }
  if (!process.stdin.isTTY) {
    die('这里没法输入密码，请写成 healloop --password 新密码', 'Can’t prompt for a password here. Use healloop --password <new password>')
  }
  return promptPassword()
}
