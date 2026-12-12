/**
 * Hello World 的 DSH 宿主插件：把框架的 HostPort 五端口接到 DSH 上，让**真模型**在**真会话**里调 UI 工具。
 *
 * 与 `examples/hello-world/run.mjs` 的差别只有一处：那里是测试宿主，模型那一跳由 `/dev/tool` 按钮代替；
 * 这里宿主是 DSH，工具由模型自己决定调。框架、登记、适配器一字未改。
 *
 * 三处形状差必须由本文件兜住：
 *
 * 1. 框架在 `mount()` 时**一次性**调 `tools.restrict` / `prompt.register`；DSH 的工具白名单与带会话的
 *    prompt 段只能在 agent 作用域里挂 —— 这里先记下，等 `agent/created` 再按会话挂。
 * 2. 框架工具的失败返回多一个 `code` 键，而 DSH 的 `output.schema` 是封闭对象 —— 声明里把它算进去。
 * 3. 框架的 `http.route` 要拿到原始 req/res（它自己读请求体、自己写 SSE 帧），DSH 的 prefix 路由正好给原始的。
 *
 * 绑定不落盘：示例用内存 KV，进程退出即丢；真实宿主把 `store.open` 换成 storage-domain。
 */
import { readFile } from 'node:fs/promises'
import { createAgenticHost } from '../../../src/index.mjs'
import { createHelloWorld } from '../adapter.mjs'
import { SURFACES } from '../registry.mjs'

export const name = 'hello-world-agentic-ui'
/** 缺一个都不激活：没有 Web 组合就没有 HTTP 面，也就没有这个插件。 */
export const inject = ['tools', 'systemPrompt', 'webServer', 'connection']

/** 框架工具的返回形状：成功带 data，失败带 message 与 code。 */
const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string' },
    data: { type: 'object', additionalProperties: true },
    message: { type: 'string' },
    code: { type: 'string' },
  },
  required: ['status'],
}

const render = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]

const UI_DIR = new URL('../ui-dsh/', import.meta.url)
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

/**
 * @param {Record<string, any>} ctx
 */
export function apply(ctx) {
  const logger = typeof ctx.logger === 'function' ? ctx.logger('hello-world') : console
  /** 框架在 mount 时给的东西；DSH 要按 agent 作用域挂，先存着。 */
  const state = { allow: [], sections: [] }
  const domain = createHelloWorld()

  const host = createAgenticHost({
    registry: SURFACES,
    adapter: domain.adapter,
    host: createDshHostPort(ctx, logger, state),
    workspace: process.env.HELLO_WORLD_WORKSPACE ?? '/tmp/hello-world-workspace',
    logger,
    onEvent: (event) => {
      const { kind, at, ...rest } = event
      logger?.info?.(`[agentic] ${String(kind)} ${JSON.stringify(rest)}`)
    },
  })

  ctx.effect(() => {
    let disposed = false
    /** @type {null | (() => Promise<void>)} */
    let dispose = null
    host.ready.then(
      () => {
        if (!disposed) dispose = host.mount()
      },
      (error) => logger?.warn?.(`hello-world: 框架未就绪：${String(error?.message ?? error)}`),
    )
    return () => {
      disposed = true
      void dispose?.()
    }
  }, 'hello-world: agentic host')

  // 壳：与 /agentic 同源，浏览器已带 DSH 的登录 cookie，所以能过同一道栅栏。
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: '/hello-ui', handler: (req, res) => shellHandler(ctx, req, res) }),
    'hello-world: shell',
  )

  // 工具白名单与 prompt 段按会话挂：框架给的是全局的，DSH 的 agent 作用域才带会话身份。
  ctx.on('agent/created', ({ agent }) => {
    if (!agent?.ctx?.tools) return
    agent.ctx.effect(() => agent.ctx.tools.restrict({ allow: state.allow }), 'hello-world.restrict')

    const sessionId = agent.session?.id ?? agent.id
    if (agent.ctx.systemPrompt === undefined || sessionId === undefined) return
    for (const section of state.sections) {
      agent.ctx.effect(
        () =>
          agent.ctx.systemPrompt.section({
            name: section.name,
            order: section.order,
            interpolate: false,
            text: () => section.text({ sessionId: String(sessionId) }),
          }),
        `hello-world.prompt.${section.name}`,
      )
    }
  })
}

/**
 * 框架的 HostPort 五端口 → DSH 服务。
 * @param {Record<string, any>} ctx
 * @param {{ warn?: (message: string) => void, info?: (message: string) => void }} logger
 * @param {{ allow: string[], sections: { name: string, order: number, text: (context: { sessionId: string | null }) => string }[] }} state
 */
function createDshHostPort(ctx, logger, state) {
  return {
    session: {
      /** 只有壳调 `/select` / `/bind` 时才会走到：真会话由人在 DSH 里开，框架不替人开。 */
      async create({ title, workspace }) {
        const controller = optionalService(ctx, 'sessionController')
        if (controller === undefined || typeof controller.create !== 'function') {
          throw new Error('没有 sessionController 服务：这个组合里框架不能自己建会话')
        }
        const created = await controller.create({ cwd: workspace })
        const sessionId = created?.sessionId
        if (typeof sessionId !== 'string' || sessionId === '') throw new Error('创建会话没有返回 sessionId')
        if (typeof controller.rename === 'function') {
          try {
            await controller.rename({ sessionId, title })
          } catch (error) {
            logger?.warn?.(`hello-world: 会话 ${sessionId} 命名失败（不影响绑定）：${String(error?.message ?? error)}`)
          }
        }
        return sessionId
      },
      /** 模型调工具时的当前会话：从 exec.agent 取，不从进程状态猜。 */
      currentOf(exec) {
        return exec?.agent?.session?.id ?? exec?.agent?.id ?? null
      },
    },

    tools: {
      register(spec) {
        return ctx.effect(
          () =>
            ctx.tools.register({
              name: spec.name,
              description: spec.description,
              parameters: spec.parameters,
              output: { schema: RESULT_SCHEMA, render },
              execute: async (args, exec) => normalizeResult(await spec.execute(args, exec)),
            }),
          `hello-world.tool.${spec.name}`,
        )
      },
      restrict(names) {
        state.allow = [...names]
      },
    },

    prompt: {
      register(section) {
        state.sections.push(section)
      },
    },

    http: {
      route(prefix, handler) {
        return ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: prefix, handler }), `hello-world: route ${prefix}`)
      },
      fence(req, res) {
        return rejectUntrusted(ctx, req, res)
      },
    },

    store: {
      async open({ name }) {
        logger?.info?.(`hello-world: 绑定用内存 KV（${name}），进程退出即丢`)
        return memoryKv()
      },
    },
  }
}

/**
 * 壳的静态页：先过同一道栅栏，再按白名单外的路径 404，不落进 DSH 的 SPA fallback。
 * @param {Record<string, any>} ctx
 */
async function shellHandler(ctx, req, res) {
  if (rejectUntrusted(ctx, req, res)) return
  const url = new URL(String(req.url ?? '/'), 'http://localhost')
  let rest = url.pathname.replace(/^\/hello-ui\/?/, '')
  if (rest === '' || rest.endsWith('/')) rest += 'index.html'
  const file = new URL(rest, UI_DIR)
  // 目录穿越：解析后的路径必须还在 ui-dsh/ 里
  if (!file.pathname.startsWith(UI_DIR.pathname)) {
    sendJson(res, 404, { ok: false, code: 'not-found', message: `没有 ${url.pathname}` })
    return
  }
  try {
    const buffer = await readFile(file)
    const ext = file.pathname.slice(file.pathname.lastIndexOf('.'))
    res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(buffer)
  } catch {
    sendJson(res, 404, { ok: false, code: 'not-found', message: `没有 ${url.pathname}` })
  }
}

/**
 * 用 composition 的 connection 栅栏拒掉不可信请求（Host/Origin + 浏览器会话认证）。
 * @returns {boolean} 已拒绝（调用方不要再写响应）
 */
function rejectUntrusted(ctx, req, res) {
  const connection = optionalService(ctx, 'connection')
  if (connection === undefined || typeof connection.requestRejection !== 'function') {
    sendJson(res, 503, { ok: false, code: 'no-fence', message: '没有 connection 服务：拒绝在无栅栏的组合里开放 /agentic' })
    return true
  }
  const rejection = connection.requestRejection(req)
  if (rejection === undefined) return false
  sendJson(res, typeof rejection === 'number' ? rejection : 403, {
    ok: false,
    code: 'untrusted-request',
    message: '请求没有通过 Host/Origin 或浏览器认证检查',
  })
  return true
}

/**
 * 取一个可能没有声明的服务：cordis 的 ctx 是代理，未 inject 的属性访问会抛错，`ctx.get` 缺席时返回 undefined。
 */
function optionalService(ctx, name) {
  return typeof ctx?.get === 'function' ? ctx.get(name) : ctx?.[name]
}

/** 框架返回 → DSH 的封闭 output.schema：data 不是对象就不带，其余键按类型留。 */
function normalizeResult(result) {
  const value = result !== null && typeof result === 'object' ? result : { status: 'error', message: String(result) }
  /** @type {Record<string, unknown>} */
  const out = { status: String(value.status ?? 'error') }
  if (value.data !== null && typeof value.data === 'object' && !Array.isArray(value.data)) out.data = value.data
  if (typeof value.message === 'string' && value.message !== '') out.message = value.message
  if (typeof value.code === 'string' && value.code !== '') out.code = value.code
  return out
}

/** 内存 KV：框架要的只有 get / put / entries / size / close。 */
function memoryKv() {
  const map = new Map()
  return {
    get: (key) => map.get(key),
    put: async (key, value) => {
      map.set(key, value)
    },
    entries: () => [...map.entries()],
    get size() {
      return map.size
    },
    close: async () => {
      map.clear()
    },
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}
