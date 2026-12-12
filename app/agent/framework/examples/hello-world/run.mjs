// @ts-check
/**
 * Hello World 的最小运行入口：真 http、真 SSE，后端是假的 —— 这就是全部。
 *
 * 它演示的那条链只有三跳：
 *
 *   1. 会话：`POST /agentic/select` 把一条任务变成会话（框架的会话必须有任务身份）；
 *   2. 工具：助手调 `greet_ui_hello_world`（示例里由 `/dev/tool` 代替模型按下）；
 *   3. 事件：框架发 `navigate`，壳收到后把面画出来并回 `ack`。
 *
 *   node examples/hello-world/run.mjs            # 起在 127.0.0.1:7802
 *   node examples/hello-world/run.mjs --port 7900
 *
 * `/dev/*` 不在框架契约里，只是把「模型侧调工具」也变成可 curl 的；正式宿主不提供。
 * 它和 examples/hello-domain 可以同时跑：两个域各自一个进程，框架一行没改。
 */
import { readFile } from 'node:fs/promises'
import { createAgenticHost } from '../../src/index.mjs'
import { createTestHostPort } from '../../src/testing/host.mjs'
import { createHelloWorld, TASK_ID } from './adapter.mjs'
import { SURFACES } from './registry.mjs'

const options = { port: 7802, workspace: '/tmp/hello-world-workspace' }
const argv = process.argv.slice(2)
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index]
  if (arg === '--port') {
    index += 1
    options.port = Number(argv[index])
    if (!Number.isInteger(options.port) || options.port <= 0 || options.port > 65535) {
      console.error('--port 需要 1-65535 的整数')
      process.exit(2)
    }
  } else if (arg === '--workspace') {
    index += 1
    options.workspace = String(argv[index] ?? '')
  } else if (arg === '--help' || arg === '-h') {
    console.log('用法：node examples/hello-world/run.mjs [--port 7802] [--workspace /tmp/hello-world-workspace]')
    process.exit(0)
  } else {
    console.error(`未知参数：${arg}（--help 看用法）`)
    process.exit(2)
  }
}

const domain = createHelloWorld()
const port = createTestHostPort()

const host = createAgenticHost({
  registry: SURFACES,
  adapter: domain.adapter,
  host: port,
  workspace: options.workspace,
  onEvent: (event) => {
    const { kind, at, ...rest } = event
    console.log(`[event] ${String(kind)} ${JSON.stringify(rest)}`)
  },
})

await host.ready
const dispose = host.mount()

// ───────────── dev 端点：让「模型调工具」也能用 curl 驱动 ─────────────

port.http.route('/dev', async (req, res) => {
  try {
    const url = new URL(String(req.url ?? '/'), 'http://localhost')
    const rest = url.pathname.replace(/^\/dev\/?/, '')
    const method = String(req.method ?? 'GET').toUpperCase()
    if (method === 'GET' && rest === 'tools') {
      send(res, 200, { ok: true, tools: [...port.inspect.tools.keys()] })
      return
    }
    if (method === 'POST' && rest === 'tool') {
      const body = await readJson(req)
      const name = typeof body.name === 'string' ? body.name : ''
      if (name === '') throw new Error('缺少 name')
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null
      send(res, 200, { ok: true, result: await port.callTool(name, body.args ?? {}, sessionId) })
      return
    }
    send(res, 404, { ok: false, code: 'unknown-route', message: `dev 端点没有 ${url.pathname}` })
  } catch (error) {
    send(res, 400, { ok: false, code: 'dev-error', message: String(/** @type {any} */ (error)?.message ?? error) })
  }
})

const { url, close } = await port.listen(options.port)

// ───────────── 壳：一个静态页，由同一个 dev server 托管 ─────────────

const UI_DIR = new URL('./ui/', import.meta.url)
const MIME = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
})

port.http.route('/ui', async (req, res) => {
  const requestUrl = new URL(String(req.url ?? '/'), 'http://localhost')
  let rest = requestUrl.pathname.replace(/^\/ui\/?/, '')
  if (rest === '' || rest.endsWith('/')) rest += 'index.html'
  const file = new URL(rest, UI_DIR)
  // 目录穿越：解析后的路径必须还在 ui/ 里
  if (!file.pathname.startsWith(UI_DIR.pathname)) {
    send(res, 404, { ok: false, code: 'not-found', message: `没有 ${requestUrl.pathname}` })
    return
  }
  try {
    const buffer = await readFile(file)
    const ext = file.pathname.slice(file.pathname.lastIndexOf('.'))
    res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(buffer)
  } catch {
    send(res, 404, { ok: false, code: 'not-found', message: `没有 ${requestUrl.pathname}` })
  }
})

const toolName = host.toolSpecs().find((spec) => spec.name.endsWith('_ui_hello_world'))?.name ?? '(未派生)'

console.log(`
hello-world 已在 ${url} 运行（协议 v1，前缀 /agentic）
  命名空间   ${domain.adapter.namespace}
  工具       ${host.toolSpecs().map((spec) => spec.name).join(', ')}
  任务       ${TASK_ID}（假任务，只为让会话有身份）
  dev 端点   GET  /dev/tools
             POST /dev/tool  { name, args?, sessionId? }   ← 模拟模型调工具（仅示例）
  壳         ${url}/ui/                                  ← 打开它，点一个按钮

手工走一遍（另开终端）：
  curl -s ${url}/agentic/status | python3 -m json.tool
  curl -s -N ${url}/agentic/events        # 另开一个窗口，看 navigate 事件
  curl -s -X POST ${url}/agentic/select -H 'content-type: application/json' -d '{"taskId":"${TASK_ID}"}'
  curl -s -X POST ${url}/dev/tool -H 'content-type: application/json' -d '{"name":"${toolName}","sessionId":"<上一步的 sessionId>"}'

Ctrl-C 退出（内存数据不落盘）。
`)

let closed = false
async function shutdown() {
  if (closed) return
  closed = true
  await dispose()
  await close()
  process.exit(0)
}
process.on('SIGINT', () => {
  void shutdown()
})
process.on('SIGTERM', () => {
  void shutdown()
})

/**
 * @param {any} res
 * @param {number} status
 * @param {unknown} payload
 */
function send(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

/**
 * @param {any} req
 * @returns {Promise<Record<string, any>>}
 */
async function readJson(req) {
  /** @type {Buffer[]} */
  const chunks = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  const parsed = JSON.parse(text)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('请求体必须是 JSON 对象')
  }
  return parsed
}
