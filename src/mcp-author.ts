import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

function arg(name: string): string {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] ?? '' : ''
}
const api = arg('--api').replace(/\/+$/, '')
const token = arg('--token')
const authorCwd = arg('--cwd').replace(/\\/g, '/')
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }

const inAuthorCtx = () => process.cwd().replace(/\\/g, '/').replace(/\/+$/, '') === authorCwd.replace(/\/+$/, '')

const TOOLS = [
  { name: 'list_repos', description: '列出所有仓库（id、名称、已有工具、环境变量名）', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_env_keys', description: '查看某仓库已配置的环境变量名', inputSchema: { type: 'object', properties: { repoId: { type: 'string' } }, required: ['repoId'] } },
  { name: 'set_env', description: '给仓库设置一个环境变量（工具参数如 URL/key）', inputSchema: { type: 'object', properties: { repoId: { type: 'string' }, key: { type: 'string' }, value: { type: 'string' } }, required: ['repoId', 'key', 'value'] } },
  { name: 'register_skill', description: '注册一个技能（skill = 说明文档 doc + 脚本 script）。脚本为 Node ESM：从 .devops-env.json 读仓库环境变量、process.argv[2] 读 JSON 参数、结果打印 stdout', inputSchema: { type: 'object', properties: { repoId: { type: 'string' }, name: { type: 'string' }, description: { type: 'string', description: '一句话说明，用于技能发现' }, doc: { type: 'string', description: 'Markdown 文档：用途/用法/参数/所需环境变量/示例' }, script: { type: 'string' } }, required: ['repoId', 'name', 'description', 'doc', 'script'] } },
  { name: 'test_skill', description: '用参数试跑某仓库的技能脚本，验证是否可用', inputSchema: { type: 'object', properties: { repoId: { type: 'string' }, name: { type: 'string' }, arguments: { type: 'object' } }, required: ['repoId', 'name'] } }
]

async function callApi(path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${api}${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000)
  })
  return await res.json()
}

const server = new Server({ name: 'agent-devops-author', version: '0.1.0' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: inAuthorCtx() ? TOOLS : [] }))

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (!inAuthorCtx()) return { content: [{ type: 'text', text: '非创作上下文' }], isError: true }
  const a = (req.params.arguments ?? {}) as any
  const n = req.params.name
  let out: any
  if (n === 'list_repos') out = await callApi('/api/author/repos')
  else if (n === 'get_env_keys') out = await callApi(`/api/author/env?repoId=${encodeURIComponent(a.repoId)}`)
  else if (n === 'set_env') out = await callApi('/api/author/env', { repoId: a.repoId, key: a.key, value: a.value })
  else if (n === 'register_skill') out = await callApi('/api/author/register', a)
  else if (n === 'test_skill') out = await callApi('/api/author/test', { repoId: a.repoId, name: a.name, arguments: a.arguments ?? {} })
  else out = { error: `未知工具 ${n}` }
  return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], isError: !!out?.error }
})

await server.connect(new StdioServerTransport())