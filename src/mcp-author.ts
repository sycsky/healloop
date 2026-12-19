import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { Lang } from './i18n.js'

function arg(name: string): string {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] ?? '' : ''
}
const api = arg('--api').replace(/\/+$/, '')
const token = arg('--token')
const authorCwd = arg('--cwd').replace(/\\/g, '/')
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
// 独立子进程，读不到设置：内容语言由启动它的引擎配置传进来（--lang）
const lang: Lang = arg('--lang') === 'en' ? 'en' : 'zh'
const L = <T>(m: { zh: T; en: T }): T => m[lang]

const inAuthorCtx = () => process.cwd().replace(/\\/g, '/').replace(/\/+$/, '') === authorCwd.replace(/\/+$/, '')

const TOOLS = [
  { name: 'list_repos', description: L({ zh: '列出所有仓库（id、名称、已有工具、环境变量名）', en: 'List all repositories (id, name, existing tools, environment variable names)' }), inputSchema: { type: 'object', properties: {} } },
  { name: 'get_env_keys', description: L({ zh: '查看某仓库已配置的环境变量名', en: 'List the environment variable names configured on a repository' }), inputSchema: { type: 'object', properties: { repoId: { type: 'string' } }, required: ['repoId'] } },
  { name: 'set_env', description: L({ zh: '给仓库设置一个环境变量（工具参数如 URL/key）', en: 'Set an environment variable on a repository (tool parameters such as a URL or key)' }), inputSchema: { type: 'object', properties: { repoId: { type: 'string' }, key: { type: 'string' }, value: { type: 'string' } }, required: ['repoId', 'key', 'value'] } },
  { name: 'register_skill', description: L({ zh: '注册一个技能（skill = 说明文档 doc + 脚本 script）。脚本为 Node ESM：从 .devops-env.json 读仓库环境变量、process.argv[2] 读 JSON 参数、结果打印 stdout', en: 'Register a skill (skill = a doc + a script). The script is Node ESM: it reads the repository\'s environment variables from .devops-env.json, reads JSON arguments from process.argv[2], and prints the result to stdout' }), inputSchema: { type: 'object', properties: { repoId: { type: 'string' }, name: { type: 'string' }, description: { type: 'string', description: L({ zh: '一句话说明，用于技能发现', en: 'One-sentence summary, used to discover the skill' }) }, doc: { type: 'string', description: L({ zh: 'Markdown 文档：用途/用法/参数/所需环境变量/示例', en: 'Markdown doc: purpose, usage, parameters, required environment variables, example' }) }, script: { type: 'string' } }, required: ['repoId', 'name', 'description', 'doc', 'script'] } },
  { name: 'test_skill', description: L({ zh: '用参数试跑某仓库的技能脚本，验证是否可用', en: 'Run a repository\'s skill script with arguments to check that it works' }), inputSchema: { type: 'object', properties: { repoId: { type: 'string' }, name: { type: 'string' }, arguments: { type: 'object' } }, required: ['repoId', 'name'] } }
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

const server = new Server({ name: 'healloop-author', version: '0.1.0' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: inAuthorCtx() ? TOOLS : [] }))

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (!inAuthorCtx()) return { content: [{ type: 'text', text: L({ zh: '非创作上下文', en: 'Not in the assistant\'s authoring context' }) }], isError: true }
  const a = (req.params.arguments ?? {}) as any
  const n = req.params.name
  let out: any
  if (n === 'list_repos') out = await callApi('/api/author/repos')
  else if (n === 'get_env_keys') out = await callApi(`/api/author/env?repoId=${encodeURIComponent(a.repoId)}`)
  else if (n === 'set_env') out = await callApi('/api/author/env', { repoId: a.repoId, key: a.key, value: a.value })
  else if (n === 'register_skill') out = await callApi('/api/author/register', a)
  else if (n === 'test_skill') out = await callApi('/api/author/test', { repoId: a.repoId, name: a.name, arguments: a.arguments ?? {} })
  else out = { error: L({ zh: `未知工具 ${n}`, en: `Unknown tool ${n}` }) }
  return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], isError: !!out?.error }
})

await server.connect(new StdioServerTransport())