import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

function arg(name: string): string {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] ?? '' : ''
}

const api = arg('--api').replace(/\/+$/, '')
const token = arg('--token')
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
// 独立子进程，读不到设置：内容语言由启动方传进来（--lang）
const en = arg('--lang') === 'en'

async function resolve(): Promise<{ repoId: string | null; tools: any[] }> {
  try {
    const res = await fetch(`${api}/api/tools/resolve?cwd=${encodeURIComponent(process.cwd())}`, { headers, signal: AbortSignal.timeout(8000) })
    if (!res.ok) return { repoId: null, tools: [] }
    return await res.json() as any
  } catch {
    return { repoId: null, tools: [] }
  }
}

const server = new Server({ name: 'healloop-tools', version: '0.1.0' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => {
  const r = await resolve()
  return { tools: r.tools ?? [] }
})

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const r = await resolve()
  if (!r.repoId) return { content: [{ type: 'text', text: en ? 'The working directory isn\'t linked to a repository, so no tools are available' : '当前工作目录未关联仓库，无可用工具' }], isError: true }
  const res = await fetch(`${api}/api/tools/call`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ repoId: r.repoId, name: req.params.name, arguments: req.params.arguments ?? {} }),
    signal: AbortSignal.timeout(30_000)
  })
  const j = await res.json() as any
  return { content: [{ type: 'text', text: String(j.output ?? '') }], isError: !j.ok }
})

await server.connect(new StdioServerTransport())