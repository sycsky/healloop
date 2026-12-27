import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { exec, tail } from './util.js'

// 和当前 node 配套的 npm，找不到返回空
export function npmCli(): string | undefined {
  const bin = dirname(process.execPath)
  return [join(bin, 'node_modules/npm/bin/npm-cli.js'), join(bin, '../lib/node_modules/npm/bin/npm-cli.js')].find(p => existsSync(p))
}

export async function npm(args: string[], timeout: number): Promise<string> {
  // 守护进程的 PATH 里未必有 npm，优先用和当前 node 配套的那份
  const cli = npmCli()
  const r = cli
    ? await exec(process.execPath, [cli, ...args], { timeout })
    : await exec('npm', args, { timeout })
  return r.stdout.trim()
}

// 优先挑出报错行，否则只能看到一截堆栈
export function npmError(e: any): string {
  const output = String(e?.stderr || e?.message || e)
  const errors = output.split('\n').filter(l => /^(\w*Error\b|npm (error|ERR!))/.test(l.trim()))
  return errors.length ? errors.slice(0, 6).join('\n').slice(0, 600) : tail(output, 600)
}
