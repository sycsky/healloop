import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AppConfig } from './types.js'

// 源码运行时 package.json 在上一级，构建后（dist/server）在上两级
export const VERSION: string = (() => {
  const file = ['../package.json', '../../package.json']
    .map(p => fileURLToPath(new URL(p, import.meta.url)))
    .find(p => existsSync(p))
  return file ? JSON.parse(readFileSync(file, 'utf8')).version : ''
})()

export function dataDir(): string {
  const fromEnv = process.env.HEALLOOP_HOME || process.env.AGENT_DEVOPS_HOME
  if (fromEnv) return fromEnv
  // 改名前的数据目录若已存在则继续使用
  const legacy = join(homedir(), '.agent-devops')
  return existsSync(legacy) ? legacy : join(homedir(), '.healloop')
}

export function loadConfig(dir: string): AppConfig {
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(dir, 'repos'), { recursive: true })
  mkdirSync(join(dir, 'workspaces'), { recursive: true })
  const file = join(dir, 'config.json')
  if (existsSync(file)) {
    const cfg = JSON.parse(readFileSync(file, 'utf8')) as AppConfig
    if (!cfg.internalToken) {
      cfg.internalToken = randomBytes(24).toString('hex')
      writeFileSync(file, JSON.stringify(cfg, null, 2))
    }
    return cfg
  }
  const cfg: AppConfig = {
    host: process.env.HEALLOOP_HOST || process.env.AGENT_DEVOPS_HOST || '127.0.0.1',
    port: Number(process.env.HEALLOOP_PORT || process.env.AGENT_DEVOPS_PORT || 8787),
    // 容器里方便预先指定，只在首次生成配置时读取
    adminPassword: process.env.HEALLOOP_PASSWORD || randomBytes(6).toString('base64url'),
    secret: randomBytes(32).toString('hex'),
    internalToken: randomBytes(24).toString('hex'),
    opencode: {
      bin: process.env.OPENCODE_BIN || 'opencode',
      port: Number(process.env.OPENCODE_PORT || 4096),
      password: randomBytes(16).toString('hex')
    }
  }
  writeFileSync(file, JSON.stringify(cfg, null, 2))
  console.log(`[healloop] 首次启动，已生成配置: ${file}`)
  console.log(`[healloop] 管理密码: ${cfg.adminPassword} （也可在 config.json 中修改）`)
  return cfg
}