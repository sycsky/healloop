import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { Lang } from './i18n.js'

// AI 助手的 healloop 工具。工具的定义和执行都在服务端（assistant.ts），这里只转发

function arg(name: string): string {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] ?? '' : ''
}
const api = arg('--api').replace(/\/+$/, '')
const token = arg('--token')
const authorCwd = arg('--cwd').replace(/\\/g, '/')
// Claude Code 每次回复单独起进程，带上对话 id；OpenCode 的工具进程是共用的，没有
const chat = arg('--chat')
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
// 独立子进程，读不到设置：内容语言由启动它的引擎配置传进来（--lang）
const lang: Lang = arg('--lang') === 'en' ? 'en' : 'zh'
const L = <T>(m: { zh: T; en: T }): T => m[lang]

const inAuthorCtx = () => process.cwd().replace(/\\/g, '/').replace(/\/+$/, '') === authorCwd.replace(/\/+$/, '')

async function callApi(path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${api}${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    // 试跑技能最多 30 秒，不用确认时改动直接执行，留足余量
    signal: AbortSignal.timeout(120_000)
  })
  return await res.json()
}

const server = new Server({ name: 'healloop-author', version: '0.2.0' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => {
  if (!inAuthorCtx()) return { tools: [] }
  try {
    return { tools: (await callApi('/api/author/tools')).tools ?? [] }
  } catch {
    return { tools: [] }
  }
})

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (!inAuthorCtx()) return { content: [{ type: 'text', text: L({ zh: '非创作上下文', en: 'Not in the assistant\'s authoring context' }) }], isError: true }
  try {
    const out = await callApi('/api/author/call', { name: req.params.name, arguments: req.params.arguments ?? {}, ...(chat ? { chat } : {}) })
    return { content: [{ type: 'text', text: String(out?.text ?? JSON.stringify(out)) }], isError: !out?.ok }
  } catch (e) {
    return { content: [{ type: 'text', text: L({ zh: `调用 healloop 失败：`, en: 'Calling healloop failed: ' }) + (e instanceof Error ? e.message : String(e)) }], isError: true }
  }
})

await server.connect(new StdioServerTransport())
