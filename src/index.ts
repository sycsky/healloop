#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { serve } from '@hono/node-server'
import { Agent, setGlobalDispatcher } from 'undici'
import { dataDir, loadConfig } from './config.js'
import { initDb } from './db.js'
import { initGit } from './git.js'
import { initEngines, stopEngines } from './engine.js'
import { startOrchestrator } from './orchestrator.js'
import { createApp } from './api.js'
import { initNotify } from './notify.js'

setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0, connectTimeout: 30_000 }))

const dir = dataDir()
const cfg = loadConfig(dir)
initDb(dir)
initGit(dir)
initEngines(cfg, dir, `http://127.0.0.1:${cfg.port}`)
const app = createApp(cfg)
initNotify(cfg)
serve({ fetch: app.fetch, hostname: cfg.host, port: cfg.port }, info => {
  console.log(`[healloop] 已启动: http://${info.address}:${info.port}`)
  console.log(`[healloop] 数据目录: ${dir}`)
  startOrchestrator()
})

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { stopEngines(); process.exit(0) })
}