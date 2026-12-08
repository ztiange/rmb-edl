/**
 * 工作台的 host 面：`/rmb/workspace/*` 的具名 prefix 路由。
 *
 * 为什么是 webserver 具名路由而不是 Typert Remote：见 contract.mjs 顶部说明与
 * workspace-plan.md §9。计分点是「令牌不出 host、浏览器只拿事实、绑定只有 host 写」，
 * 这三条与传输方式无关；换成 Remote 时只需替换本文件与客户端 `api.ts`。
 *
 * 每个请求先过 composition 的 connection 栅栏（`requestRejection`）：
 * 它的 Host/Origin 检查挡 DNS rebinding 与跨站调用，浏览器会话认证挡未登录的调用方。
 * 过了栅栏才轮到业务读——不自己发明一套访问控制。
 */
import {
  PREFIX,
  WorkspaceError,
  taskIdOf,
  sessionIdOf,
  correlationId,
} from './contract.mjs'
import {
  backendConfigOf,
  loadApplication,
  loadApplications,
  loadIdentity,
  loadTaskDetail,
  loadTasks,
  workspaceErrorOf,
} from './backend.mjs'
import { openBindingStore } from './binding.mjs'
import { createBindingCoordinator } from './ensure.mjs'
import { actionsOf, contextOf, createTaskContextStore, renderTaskSection } from './context.mjs'
import { cleanFields, cleanMaterial, creatableFormSpecs, formSpecs, requireFormSpec } from './forms.mjs'
import {
  ADVANCE_FILING,
  cleanFilingLines,
  cleanReason,
  filingIdOf,
  invoiceIdOf,
  requireFilingType,
} from './filing.mjs'
import { arrangementIdOf, requireArrangementType, statementIdsOf } from './matching.mjs'
import { createAgentClient } from '../api.mjs'
import { createConfirmationVault } from './confirmations.mjs'
import { createWriteChannel } from './writes.mjs'

/** 请求体上限：工作台的请求体只有 taskId／sessionId，64 KiB 已经非常宽松。 */
const MAX_BODY_BYTES = 64 * 1024
/** 申请列表分页：默认 20、上限 200，与助手通道一致；不提供总数，只看 hasMore。 */
const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 200

/** `/applications/*` 写的就是这个对象类型；字段白名单在 forms.mjs。 */
const EXPENSE_APPLICATION = 'expenseApplication'
/** 首版登记的实体引用类型；未登记的类型不接受，避免把别的对象伪装成申请。 */
const REFERENCE_TYPES = new Set([EXPENSE_APPLICATION])
/** 一条提问最多引用几笔：再多就不像「这一年里的几笔」了，也让消息失去可核对性。 */
const MAX_REFERENCES = 10
/** 问题本身的长度上限（字符）：引用正文由 host 生成，问题原文只占其中一段。 */
const MAX_QUESTION_CHARS = 4000

/**
 * 建工作台 host：存储与会话协调器只建一次，路由处理函数共享。
 * @param {{ ctx: Record<string, any>, env?: Record<string, string | undefined>, logger?: { warn: (message: string) => void, info?: (message: string) => void } }} options
 */
export function createWorkspaceHost({ ctx, env = process.env, logger }) {
  const config = backendConfigOf(env)
  /**
   * 本 host 自己的助手通道客户端：地址与令牌都取自这份配置。
   *
   * 不让它回落到进程里别处的环境变量——绑定按 `namespace` 分键，若读地址的来源和
   * 算 namespace 的来源不是同一份，同一个 host 就会「按 A 的后端绑会话、按 B 的后端写业务」。
   * @returns {ReturnType<typeof createAgentClient>}
   */
  const agentClient = () => createAgentClient({ base: config.base, token: config.token ?? '' })
  /** 页面通道地址：人类确认的落点。只认配置，不在代码里猜路由。 */
  const webBase = (env.RMB_WEB_BASE ?? 'http://127.0.0.1:8081').trim().replace(/\/+$/, '')
  /** @type {import('./binding.mjs').BindingStore|null} */
  let store = null
  /** @type {ReturnType<typeof createBindingCoordinator>|null} */
  let coordinator = null
  /** @type {WorkspaceError|null} */
  let startupError = null
  const startedAt = new Date().toISOString()
  /** 会话 → 任务上下文（身份来自绑定，事实来自上次读取）。 */
  const taskContext = createTaskContextStore()
  /** 变化通知的订阅者（SSE 响应对象）。单用户本机，不做按账号分桶。 */
  const subscribers = new Set()
  /** 会话 → 待采用的草稿提案。助手只能往里放，采用与否由人点。 */
  const proposals = new Map()
  /** commandId → 导航命令的执行状态（dispatched → applied／inactive／unavailable／conflict）。 */
  const navigationCommands = new Map()
  /**
   * 确认凭据仓：后端 proposalId 只留 Host 内存，浏览器与模型只见到一次性句柄。
   */
  const confirmations = createConfirmationVault()
  /**
   * 业务写通道：全部走助手通道（app/agent）。
   *
   * 工作台是这个 agent-driven 应用自己的界面，身份就是实例的助手令牌，
   * 不借用页面通道（app/web）的登录态——那是另一个应用。
   */
  const writes = createWriteChannel({ client: agentClient, requestId: correlationId, confirmations, logger })

  /**
   * 反查绑定要用的身份范围。
   *
   * 绑定按 `namespace\0accountId\0taskId` 分键，所以任何按会话反查都必须带范围；
   * 没有可信账号（既没配 `RMB_AGENT_ACCOUNT`、这次请求也没过身份校验）就返回 null，
   * 调用方按「查不到绑定」处理——宁可拒绝，也不要跨账号认领别人的绑定。
   * @param {string|null} [accountId] 本次请求已校验过的身份；省略时用启动配置
   * @returns {{ accountId: string, namespace: string }|null}
   */
  function scopeOf(accountId) {
    const id = typeof accountId === 'string' && accountId !== '' ? accountId : config.configuredAccount
    return typeof id === 'string' && id !== '' ? { accountId: id, namespace: config.namespace } : null
  }

  /**
   * 推一条变化通知给所有订阅者；连接已断的顺手摘掉。
   *
   * `origin: 'workbench'` 表示这次写是员工在工作台里点的：浏览器已经从返回值拿到新事实，
   * 不该再按通知重读一遍（那会冲掉它本地还没保存的草稿）。缺省视为助手／工具写的。
   * @param {{kind: string, taskId?: number, action?: string, objectType?: string|null, objectId?: number|null, sessionId?: string, proposalId?: string, fields?: Record<string, string>, outcome?: string, target?: string, form?: Record<string, string>|null, viewKey?: string|null, params?: Record<string, number>|null, commandId?: string, origin?: string, at?: string}} event
   */
  function publish(event) {
    const payload = { ...event, at: event.at ?? new Date().toISOString() }
    const line = `data: ${JSON.stringify(payload)}\n\n`
    for (const response of subscribers) {
      try {
        response.write(line)
      } catch {
        subscribers.delete(response)
      }
    }
  }

  const ready = (async () => {
    try {
      store = await openBindingStore({ storageDomain: ctx.storageDomain, logger })
      coordinator = createBindingCoordinator({
        store,
        createSession: (context) => createTaskSession(ctx, context, logger),
        logger,
      })
    } catch (error) {
      startupError = workspaceErrorOf(error)
      logger?.warn?.(`rmb-workspace: 工作台 host 未就绪：${startupError.message}`)
    }
  })()

  /**
   * 一次业务请求的共同外壳：栅栏 → 就绪检查 → 处理器 → JSON。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {(context: { identity: Awaited<ReturnType<typeof loadIdentity>> }) => Promise<{ status?: number, body: unknown }>} handle
   */
  async function guarded(req, res, handle) {
    if (rejectUntrusted(ctx, req, res)) return
    try {
      await ready
      if (startupError !== null) throw startupError
      if (coordinator === null) throw new WorkspaceError(500, 'not-ready', '工作台 host 尚未就绪')
      const identity = await loadIdentity({ env, client: agentClient() })
      const result = await handle({ identity })
      sendJson(res, result.status ?? 200, result.body)
    } catch (error) {
      const failure = workspaceErrorOf(error)
      if (failure.status >= 500) {
        logger?.warn?.(`rmb-workspace: ${req.method} ${req.url} → ${failure.status} ${failure.code}: ${failure.message}`)
      }
      sendJson(res, failure.status, { ok: false, code: failure.code, message: failure.message, data: failure.data })
    }
  }

  /**
   * 路由入口：任何异常都必须变成 JSON（handler 抛错会被 webserver 记成 400 空响应，
   * 浏览器侧就看不出是「前缀路径写错了」还是「后端不可达」）。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  async function handler(req, res) {
    try {
      await dispatch(req, res)
    } catch (error) {
      const failure = workspaceErrorOf(error)
      if (failure.status >= 500) {
        logger?.warn?.(`rmb-workspace: ${req.method} ${req.url} → ${failure.status} ${failure.code}: ${failure.message}`)
      }
      sendJson(res, failure.status, { ok: false, code: failure.code, message: failure.message, data: failure.data })
    }
  }

  /**
   * 按「前缀之后的第一段」分派，未知路径一律 404（不落进 SPA fallback）。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  async function dispatch(req, res) {
    const url = new URL(String(req.url), 'http://localhost')
    const rest = url.pathname.slice(PREFIX.length).replace(/^\/+/, '')
    const [head, tail] = rest.split('/')
    const method = String(req.method ?? 'GET').toUpperCase()

    if (head === 'status' && (tail ?? '') === '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      return statusRoute(req, res)
    }
    if (head === 'forms' && (tail ?? '') === '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      return formsRoute(req, res)
    }
    if (head === 'tasks' && (tail ?? '') === '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      return guarded(req, res, async () => ({ body: { ok: true, ...(await loadTasks({ client: agentClient() })) } }))
    }
    if (head === 'tasks' && tail !== undefined && tail !== '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      const taskId = taskIdOf(tail)
      return guarded(req, res, async () => {
        const detail = await loadTaskDetail({ taskId, client: agentClient() })
        return { body: { ok: true, detail } }
      })
    }
    if (head === 'select' && (tail ?? '') === '') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return selectRoute(req, res)
    }
    if (head === 'applications') {
      const [resource, idPart, sub] = [tail, rest.split('/')[2], rest.split('/')[3]]
      // 只读浏览（P1）：列表与单笔详情；两者都不建会话、不写业务。
      if (method === 'GET' && (resource ?? '') === '') return applicationsListRoute(req, res)
      if (method === 'GET' && /^\d+$/.test(resource ?? '')) {
        return applicationDetailRoute(req, res, Number(resource))
      }
      if (method === 'GET' && resource === 'options') return optionsRoute(req, res)
      if (method === 'POST' && (resource ?? '') === '' && (sub ?? '') === '') return createApplicationRoute(req, res)
      const applicationId = Number(resource)
      if (Number.isSafeInteger(applicationId) && applicationId > 0) {
        if (method === 'PUT' && (idPart ?? '') === '') return updateApplicationRoute(req, res, applicationId, 'update')
        if (method === 'POST' && idPart === 'revise') return updateApplicationRoute(req, res, applicationId, 'revise')
        if (method === 'POST' && idPart === 'abandon') return abandonApplicationRoute(req, res, applicationId)
      }
    }
    if (head === 'drafts' && (tail ?? '') === 'send') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return sendDraftRoute(req, res)
    }
    if (head === 'references' && (tail ?? '') === 'compose') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return composeReferenceRoute(req, res)
    }
    if (head === 'filings') {
      // /filings/<报销单 id>/editor | lines | abandon | evidences/<票据 id>[/select]
      const segments = rest.split('/')
      if (segments.length >= 2 && /^\d+$/.test(segments[1])) {
        const orderId = filingIdOf(segments[1])
        const resource = segments[2]
        if (resource === 'editor' && segments.length === 3) {
          if (method !== 'GET') return methodNotAllowed(res, 'GET')
          return filingEditorRoute(req, res, orderId)
        }
        if (resource === 'lines' && segments.length === 3) {
          if (method !== 'PUT') return methodNotAllowed(res, 'PUT')
          return filingLinesRoute(req, res, orderId)
        }
        if (resource === 'abandon' && segments.length === 3) {
          if (method !== 'POST') return methodNotAllowed(res, 'POST')
          return filingAbandonRoute(req, res, orderId)
        }
        if (resource === 'evidences' && segments.length >= 4 && /^\d+$/.test(segments[3])) {
          const invoiceId = invoiceIdOf(segments[3])
          if (segments.length === 4) {
            if (method !== 'DELETE') return methodNotAllowed(res, 'DELETE')
            return filingEvidenceRoute(req, res, orderId, invoiceId, 'remove')
          }
          if (segments.length === 5 && segments[4] === 'select') {
            if (method !== 'POST') return methodNotAllowed(res, 'POST')
            return filingEvidenceRoute(req, res, orderId, invoiceId, 'select')
          }
        }
      }
    }
    if (head === 'arrangements') {
      // /arrangements/<资金安排 id>/match
      const segments = rest.split('/')
      if (segments.length === 3 && /^\d+$/.test(segments[1]) && segments[2] === 'match') {
        if (method !== 'GET') return methodNotAllowed(res, 'GET')
        return arrangementMatchRoute(req, res, arrangementIdOf(segments[1]))
      }
    }
    if (head === 'proposals' && (tail ?? '') === 'settle') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return settleProposalRoute(req, res)
    }
    if (head === 'navigate' && (tail ?? '') === 'ack') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return navigationAckRoute(req, res)
    }
    if (head === 'confirm' && (tail ?? '') === '') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return confirmRoute(req, res)
    }
    if (head === 'bind' && (tail ?? '') === '') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return bindRoute(req, res)
    }
    if (head === 'events' && (tail ?? '') === '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      if (rejectUntrusted(ctx, req, res)) return
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      })
      res.write(': connected\n\n')
      subscribers.add(res)
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n')
        } catch {
          clearInterval(heartbeat)
          subscribers.delete(res)
        }
      }, 25000)
      // 心跳不该拖住进程退出（测试与脚本里尤其明显）
      if (typeof heartbeat.unref === 'function') heartbeat.unref()
      req.on('close', () => {
        clearInterval(heartbeat)
        subscribers.delete(res)
      })
      return
    }
    if (head === 'bindings' && (tail ?? '') === '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      return guarded(req, res, async ({ identity }) => ({
        body: {
          ok: true,
          items: (store?.all() ?? [])
            .map(([, record]) => record)
            .filter((record) => record.accountId === identity.accountId && record.serverNamespace === config.namespace)
            .map(summaryOf),
        },
      }))
    }
    sendJson(res, 404, {
      ok: false,
      code: 'unknown-route',
      message:
        `未知工作台路径：${url.pathname}` +
        '（支持 status／forms／tasks／tasks/<id>／select／applications（GET 列表/详情、POST 新建）／drafts/send' +
        '／references/compose／filings/<id>/…' +
        '／arrangements/<id>/match／proposals／confirm／bind／bindings／events）',
    })
  }

  /**
   * `GET /status`：不要求令牌可用，好让客户端把「没配令牌」「令牌过期」和
   * 「后端不通」分开显示，而不是一个笼统的加载失败。
   */
  async function statusRoute(req, res) {
    if (rejectUntrusted(ctx, req, res)) return
    await ready
    /** @type {Record<string, unknown>} */
    const body = {
      ok: false,
      backend: config.base,
      serverNamespace: config.namespace,
      token: { configured: config.token !== null, expiresAt: null, expired: null, invalid: false },
      accountId: null,
      employeeName: null,
      scopes: [],
      confirmation: null,
      confirmEntry: webBase,
      boundTasks: 0,
      startedAt,
      error: null,
    }
    if (startupError !== null) {
      body.error = { code: startupError.code, message: startupError.message }
      sendJson(res, 200, body)
      return
    }
    if (config.configuredAccount !== null) body.configuredAccount = config.configuredAccount
    if (config.token === null) {
      body.error = { code: 'agent-token', message: 'host 未配置 RMB_AGENT_TOKEN（见插件 README §3）' }
      sendJson(res, 200, body)
      return
    }
    try {
      const identity = await loadIdentity({ env, client: agentClient() })
      const expiresAt = identity.tokenExpiresAt
      const expired = expiresAt === null ? null : Date.parse(expiresAt) <= Date.now()
      body.ok = true
      body.accountId = identity.accountId
      body.employeeName = identity.employeeName
      body.scopes = identity.scopes
      body.confirmation = identity.confirmation
      body.token = { configured: true, expiresAt, expired, invalid: false }
      body.asOf = identity.asOf
      body.boundTasks = (store?.all() ?? []).filter(
        (row) => row[1].accountId === identity.accountId && row[1].serverNamespace === config.namespace,
      ).length
    } catch (error) {
      const failure = workspaceErrorOf(error)
      body.error = { code: failure.code, message: failure.message }
      // 过期与撤销都会让 /me 返回 401：标成 invalid，界面据此提示重签而不是只说「后端未就绪」
      if (failure.code === 'agent-token' && config.token !== null) {
        body.token = { configured: true, expiresAt: null, expired: null, invalid: true }
      }
    }
    sendJson(res, 200, body)
  }

  /**
   * `POST /select {taskId}`：读详情 + 收敛绑定，一次提交（详情、会话、绑定同一任务）。
   *
   * 顺序是有意的：先读详情（拿权威任务壳与指纹），读不到就不建会话。
   * 这样「任务不存在／已结束」不会留下孤立会话。
   */
  async function selectRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const taskId = taskIdOf(body.taskId)
      const detail = await loadTaskDetail({ taskId, client: agentClient() })
      const ensured = await coordinator.ensure({
        namespace: config.namespace,
        accountId: identity.accountId,
        task: detail.task,
      })
      taskContext.remember(String(ensured.binding.defaultSessionId), contextOf(detail))
      return {
        body: {
          ok: true,
          asOf: detail.asOf,
          detail,
          confirm: confirmEntryOf(detail),
          binding: ensured.binding,
          reused: ensured.reused,
          created: ensured.created,
          superseded: ensured.superseded,
          requestId: correlationId('workspace-select'),
        },
      }
    })
  }

  /**
   * `POST /bind {taskId, sessionId}`：把用户新建的会话挂到当前任务下。
   * 不改默认会话，也不允许把已属别的任务的会话重绑过来（V07）。
   */
  async function bindRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const taskId = taskIdOf(body.taskId)
      const sessionId = sessionIdOf(body.sessionId)
      const detail = await loadTaskDetail({ taskId, client: agentClient() })
      const attached = await coordinator.attach({
        namespace: config.namespace,
        accountId: identity.accountId,
        task: detail.task,
        sessionId,
      })
      return { body: { ok: true, binding: attached.binding, added: attached.added } }
    })
  }

  /**
   * `POST /confirm {taskId, sessionId, action, comment, confirmationId?}`：工作台内完成一次落锤。
   *
   * 走**助手通道**（app/agent），不碰页面通道——工作台是 agent-driven 这个应用自己的界面，
   * 身份就是实例的助手令牌。落锤按助手通道自己的确认档位：
   * - 首次调用可能返回 428 + 服务端生成的确认摘要 → 摘要摘掉 proposalId、换成 Host 句柄
   *   交给界面，员工点头后带 confirmationId 重试；
   * - 只在 `in-chat`/`direct` 档位下能落地；`page` 档位会被 409 confirm-page-required 拒绝，
   *   那时界面只能给「去页面通道」的出口——这是后端的边界，不是工作台能绕的。
   *
   * `sessionId` 必填：落锤前先核对「这条会话绑定的就是 taskId」，不匹配一律 409。
   * 确认前再重新读一次详情：核对服务端此刻给的 actions 与对象，界面上的旧快照不参与判断。
   */
  async function confirmRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const taskId = taskIdOf(body.taskId)
      const action = typeof body.action === 'string' ? body.action.trim() : ''
      if (action === '') throw new WorkspaceError(400, 'bad-action', '缺少动作')
      const confirmationId =
        typeof body.confirmationId === 'string' ? body.confirmationId.trim() : undefined
      // 人工匹配的流水组形状归 host 管；净额与可用性仍由后端判
      const statementIds = action === 'matchManual' ? statementIdsOf(body.statementIds) : undefined

      // 落锤必须落在「这条会话绑定的那条任务」上：界面上的 taskId 只是请求参数，
      // 不经核对就等于让浏览器替员工挑对象（别的任务、别的账号的任务都能落锤）。
      const sessionId = sessionIdOf(body.sessionId)
      const scope = scopeOf(identity.accountId)
      const binding = scope === null ? undefined : coordinator.lookupSession(sessionId, scope)
      if (binding === undefined) {
        throw new WorkspaceError(409, 'session-not-bound', '这条会话没有绑定任务：先在左侧选中任务，再落锤')
      }
      if (binding.taskId !== taskId) {
        throw new WorkspaceError(
          409,
          'task-not-bound',
          `这条会话绑定的是任务 ${binding.taskId}，不能在任务 ${taskId} 上落锤`,
        )
      }

      const detail = await loadTaskDetail({ taskId, client: agentClient() })
      if (detail.blockedReason) throw new WorkspaceError(409, 'task-blocked', detail.blockedReason)
      const offered = actionsOf(detail.detail).find((item) => item.action === action)
      if (offered === undefined) {
        throw new WorkspaceError(
          409,
          'action-not-offered',
          `服务端此刻没有给这条任务「${action}」这个动作：可能已被办理或状态已变`,
        )
      }
      if (detail.objectId === null) throw new WorkspaceError(409, 'no-object', '这条任务没有可办理的业务对象')

      const done = await writes.confirm({
        action,
        objectId: detail.objectId,
        sessionId,
        comment: typeof body.comment === 'string' ? body.comment : undefined,
        confirmationId,
        statementIds,
      })
      if (done.ok === false) {
        // 还没落锤：把摘掉 proposalId 的摘要交给界面，等员工确认后带 confirmationId 重试
        return { body: { ok: true, needConfirmation: true, confirmation: done.confirmation } }
      }
      publish({
        kind: 'task-changed',
        taskId,
        action: done.action,
        objectType: detail.objectType,
        objectId: done.objectId,
      })
      return { body: { ok: true, action: done.action, objectId: done.objectId } }
    })
  }

  /** 表单前置信息（费用归属候选、额度上限、收款账号）：走助手通道的只读端点。 */
  async function optionsRoute(req, res) {
    return guarded(req, res, async () => ({ body: { ok: true, options: await writes.options() } }))
  }

  /**
   * 申请列表的分页参数：默认 20、上限 200；非法值直接拒绝，不静默夹断。
   * 实际生效的 page／size 以助手通道回显为准（它也会夹一次）。
   * @param {import('node:http').IncomingMessage} req
   * @returns {{ page: number, size: number }}
   */
  function pageQueryOf(req) {
    const params = new URL(String(req.url), 'http://localhost').searchParams
    const pageRaw = params.get('page')
    const sizeRaw = params.get('size')
    const page = pageRaw === null || pageRaw === '' ? 0 : Number(pageRaw)
    const size = sizeRaw === null || sizeRaw === '' ? DEFAULT_PAGE_SIZE : Number(sizeRaw)
    if (!Number.isSafeInteger(page) || page < 0) {
      throw new WorkspaceError(400, 'bad-page', 'page 必须是从 0 开始的整数')
    }
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_PAGE_SIZE) {
      throw new WorkspaceError(400, 'bad-page-size', `size 必须是 1–${MAX_PAGE_SIZE} 的整数`)
    }
    return { page, size }
  }

  /**
   * `GET /applications?page=&size=`：本人申请的一页（只读，零业务写入）。
   *
   * 浏览器只拿事实：可读范围由助手通道按令牌身份裁决，host 不自己推导；
   * 这里不建会话、不生成导航目标——「打开页面」是另一条命令（见 navigate）。
   */
  async function applicationsListRoute(req, res) {
    return guarded(req, res, async () => {
      const { page, size } = pageQueryOf(req)
      const list = await loadApplications({ page, size, client: agentClient() })
      return { body: { ok: true, ...list } }
    })
  }

  /** `GET /applications/<id>`：单笔详情（只读；他人的单据由后端按不存在处理）。 */
  async function applicationDetailRoute(req, res, applicationId) {
    if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
      throw new WorkspaceError(400, 'bad-application-id', '申请 id 必须是正整数')
    }
    return guarded(req, res, async () => {
      const detail = await loadApplication({ applicationId, client: agentClient() })
      return { body: { ok: true, ...detail } }
    })
  }

  /**
   * `GET /forms`：按对象类型的可编辑表单规格。
   *
   * 字段白名单只有 host 这一份（`forms.mjs`）；客户端 bundler 不能与 host 共享运行时模块，
   * 所以规格走网络，客户端只负责渲染——它不自己发明字段，host 也不接受白名单外的键。
   */
  async function formsRoute(req, res) {
    return guarded(req, res, async () => ({ body: { ok: true, forms: formSpecs() } }))
  }

  /**
   * `POST /drafts/send {sessionId, objectId, fields}`：把用户**选定**的表单字段交给助手
   * （§3.4「草稿交给助手」）。
   *
   * 契约与校验都在 host：
   * - 目标对象按会话绑定核对——`objectId` 必须就是这条会话绑定任务的办理对象；
   *   新建表单（`objectId` 为空）按可新建的类型解析；没绑任务的会话不能发某个任务的对象。
   * - 字段按目标表单的白名单清洗，一个字段都没选（或选中的都为空）就拒。
   * - 正文由 host 生成并带**未保存标识**：客户端只把这段正文原样送进会话，
   *   不能自己拼措辞，也不顺手上传整个表单。
   */
  async function sendDraftRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const objectIdRaw = Number(body.objectId)
      const objectId = Number.isSafeInteger(objectIdRaw) && objectIdRaw > 0 ? objectIdRaw : null

      const scope = scopeOf(identity.accountId)
      const binding = scope === null ? undefined : coordinator.lookupSession(sessionId, scope)
      if (binding === undefined && objectId !== null) {
        throw new WorkspaceError(409, 'session-not-bound', '这条会话没有绑定任务：不能把某个任务的表单内容发进去')
      }

      let objectType = creatableType()
      let taskId = null
      if (binding !== undefined) {
        taskId = binding.taskId
        if (objectId !== null) {
          let context = taskContext.of(sessionId)
          if (context === undefined || context.objectId === null) {
            const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
            context = contextOf(detail)
            taskContext.remember(sessionId, context)
          }
          if (context.objectId !== objectId) {
            throw new WorkspaceError(
              409,
              'object-not-bound',
              `对象 #${objectId} 不属于这条会话绑定的任务（任务 ${binding.taskId} 的办理对象是 ` +
                `${context.objectType} #${context.objectId}）`,
            )
          }
          objectType = requireFormSpec(context.objectType).objectType
        }
      }

      const spec = requireFormSpec(objectType)
      const fields = cleanFields(objectType, body.fields)
      if (Object.keys(fields).length === 0) {
        const labels = spec.fields.map((field) => field.label).join('、')
        throw new WorkspaceError(400, 'empty-handoff', `至少要选一个有值的字段发给助手（可选：${labels}）`)
      }
      return {
        body: {
          ok: true,
          handoff: {
            handoffId: correlationId('handoff'),
            sessionId,
            taskId,
            objectType,
            objectId,
            fields,
            unsaved: true,
            text: handoffText({ spec, taskId, objectId, fields }),
          },
        },
      }
    })
  }

  /**
   * 「草稿交给助手」的正文：写清任务／对象、员工选了哪些字段，以及**这些值尚未保存**。
   *
   * 措辞归 host，客户端只负责把这段正文送进会话。助手据此知道这不是已生效的业务事实，
   * 也不会把员工没发的字段当成他的意思。
   * @param {{ spec: import('./forms.mjs').FormSpec, taskId: number|null, objectId: number|null, fields: Record<string, string> }} input
   * @returns {string}
   */
  function handoffText({ spec, taskId, objectId, fields }) {
    const lines = spec.fields
      .filter((field) => fields[field.key] !== undefined)
      .map((field) => `- ${field.label}：${fields[field.key]}`)
    const target =
      objectId === null
        ? `新建的${spec.title}（还没保存，系统里没有这条单据）`
        : `${spec.title} #${objectId}${taskId === null ? '' : `（任务 ${taskId}）`}`
    return [
      '【员工从工作台表单发来的草稿 · 未保存】',
      `对象：${target}`,
      '以下字段是员工在表单里填的本地草稿值，**尚未保存到系统**，不是已生效的业务事实：',
      ...lines,
      '员工只发了上面这几项，其余字段他没有发；不要把没发的字段当成他的意思。',
      '要改这份草稿就用 rmb_propose_form 提建议或用 rmb_open 打开表单；不要自行保存或提交。',
    ].join('\n')
  }

  /**
   * `POST /references/compose {sessionId, question, references}`：把用户选定的申请引用
   * 交给 host 核验并生成提问正文（只读，零业务写）。
   *
   * 核验口径与浏览读取一致：按当前身份逐条重读；任务会话还要求引用就是绑定任务的办理对象，
   * 其余一律记为不可读。不可读项不返回标签、不进入正文；部分可读时正文明确说缺了几项。
   * 一条都读不到就拒绝，避免生成一条「看起来引用了两笔、实际什么都没有」的消息。
   */
  async function composeReferenceRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const question = String(body.question ?? '').trim()
      if (question === '') throw new WorkspaceError(400, 'empty-question', '先写下要问的问题')
      if (question.length > MAX_QUESTION_CHARS) {
        throw new WorkspaceError(400, 'question-too-long', `问题最多 ${MAX_QUESTION_CHARS} 个字符`)
      }
      if (!Array.isArray(body.references) || body.references.length === 0) {
        throw new WorkspaceError(400, 'no-references', '至少要选一笔申请再提问')
      }
      if (body.references.length > MAX_REFERENCES) {
        throw new WorkspaceError(400, 'too-many-references', `一条提问最多引用 ${MAX_REFERENCES} 笔申请`)
      }
      const references = body.references.map((raw) => {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new WorkspaceError(400, 'bad-reference', '引用必须是对象')
        }
        const objectType = String(raw.objectType ?? '').trim()
        if (!REFERENCE_TYPES.has(objectType)) {
          throw new WorkspaceError(400, 'bad-reference-type', `没有登记的引用类型：${objectType || '(空)'}`)
        }
        const objectId = Number(raw.objectId)
        if (!Number.isSafeInteger(objectId) || objectId <= 0) {
          throw new WorkspaceError(400, 'bad-reference-id', '引用需要正整数对象 id')
        }
        return { objectType, objectId }
      })

      // 绑定了任务的会话只接受该任务的办理对象；页面会话按本人可读范围读取。
      const bound = await boundContextOf(identity.accountId, sessionId)
      const readable = []
      const dropped = []
      for (let index = 0; index < references.length; index += 1) {
        const reference = references[index]
        if (bound !== null && (bound.objectType !== EXPENSE_APPLICATION || bound.objectId !== reference.objectId)) {
          dropped.push(index)
          continue
        }
        try {
          const detail = await loadApplication({ applicationId: reference.objectId, client: agentClient() })
          readable.push({
            objectType: reference.objectType,
            objectId: reference.objectId,
            label: referenceLabelOf(detail.application),
            asOf: detail.asOf,
          })
        } catch (error) {
          const failure = workspaceErrorOf(error)
          // 不存在／无权限都统一成不可读；令牌失效、后端不可达这类整体故障照常上抛
          if (failure.status === 404 || failure.status === 403) {
            dropped.push(index)
            continue
          }
          throw failure
        }
      }
      if (readable.length === 0) {
        throw new WorkspaceError(
          409,
          'references-unreadable',
          '所选申请当前都不可读（可能已删除、无权限，或不属于这条会话绑定的任务）',
        )
      }
      return {
        body: {
          ok: true,
          handoff: {
            sessionId,
            question,
            references: readable,
            dropped,
            text: referenceQuestionText({ question, readable, droppedCount: dropped.length }),
          },
        },
      }
    })
  }

  /**
   * 这条会话是否绑定了任务；绑定了就返回绑定任务的对象上下文。
   *
   * 读不到绑定任务的事实就上抛：范围核对不了时不能把它当成页面会话放行。
   * @param {string} accountId 本次请求已校验的身份
   * @param {string} sessionId
   * @returns {Promise<ReturnType<typeof contextOf>|null>}
   */
  async function boundContextOf(accountId, sessionId) {
    const scope = scopeOf(accountId)
    if (scope === null || coordinator === null) return null
    const binding = coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) return null
    let context = taskContext.of(sessionId)
    if (context === undefined || context.objectId === null) {
      const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
      context = contextOf(detail)
      taskContext.remember(sessionId, context)
    }
    return context
  }

  /**
   * 引用在消息里的可核对标签：只写后端事实（事由、金额、状态码），不用浏览器传来的文字。
   * @param {Record<string, unknown>} application
   * @returns {string}
   */
  function referenceLabelOf(application) {
    const purpose =
      typeof application?.purpose === 'string' && application.purpose.trim() !== ''
        ? application.purpose.trim()
        : '未填事由'
    const parts = [purpose]
    if (typeof application?.amount === 'string' && application.amount.trim() !== '') {
      const currency =
        typeof application.currency === 'string' && application.currency.trim() !== '' ? application.currency : 'CNY'
      parts.push(`金额 ${application.amount.trim()} ${currency}`)
    }
    if (typeof application?.status === 'string' && application.status.trim() !== '') {
      parts.push(`状态 ${application.status.trim()}`)
    }
    return parts.join(' · ')
  }

  /**
   * 引用提问的正文：写清对象、引用时的读取时间，以及「现在」必须按 id 重读。
   *
   * 不可读项只报数量，不报标签或存在性；部分可读时明确禁止把缺项当成可读项比较。
   * @param {{ question: string, readable: Array<{objectType: string, objectId: number, label: string, asOf: string}>, droppedCount: number }} input
   * @returns {string}
   */
  function referenceQuestionText({ question, readable, droppedCount }) {
    const lines = [
      '【员工从工作台选取的申请，就这些对象提问】',
      '下列对象由员工在同一条消息里选定。引用只说明所指，不授予任何权限；回答「现在」时请按 id 用 rmb_application 重新读取，不要只凭这条消息里的快照下结论。',
      ...readable.map(
        (item) => `- 备用金申请 #${item.objectId} · ${item.label}（引用时读取于 ${item.asOf}）`,
      ),
    ]
    if (droppedCount > 0) {
      lines.push(`另有 ${droppedCount} 项所选申请当前不可读：不能把它当成可读项参与比较，也不要猜测它的内容。`)
    }
    lines.push(`员工的问题：${question}`)
    return lines.join('\n')
  }

  /**
   * 报销填报编辑器的对象归属核对（读与写共用）。
   *
   * 与落锤、`drafts/send` 同一口径：只有「这条会话绑定任务的办理对象」能读写。
   * 事实快照不在内存里时按绑定去后端补读一次（进程重启、换会话后仍成立），补读失败才拒。
   * @param {{ accountId: string }} identity
   * @param {string} sessionId
   * @param {number} orderId
   * @returns {Promise<number>} 这条会话绑定的 taskId
   */
  async function requireFilingTarget(identity, sessionId, orderId) {
    const scope = scopeOf(identity.accountId)
    const binding = scope === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) {
      throw new WorkspaceError(
        409,
        'session-not-bound',
        '这条会话没有绑定任务：先在左侧选中报销填报任务，再操作单据',
      )
    }
    let context = taskContext.of(sessionId)
    if (context === undefined || context.objectId === null) {
      const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
      context = contextOf(detail)
      taskContext.remember(sessionId, context)
    }
    requireFilingType(context.objectType)
    if (context.objectId !== orderId) {
      throw new WorkspaceError(
        409,
        'object-not-bound',
        `报销单 #${orderId} 不属于这条会话绑定的任务（任务 ${binding.taskId} 的办理对象是 ` +
          `${context.objectType} #${context.objectId}）`,
      )
    }
    return binding.taskId
  }

  /**
   * `GET /filings/<id>/editor?sessionId=…`：填报编辑器要的一份快照。
   *
   * 单据事实必读；候选消费与候选票据来自**另外两个端点**（助手通道按 `reimbursement.fileDirect`
   * 授权）。读不到时如实返回 `{ ok: false, message }`：编辑器据此只开放本单已选票据的配对，
   * 不假装有候选可选，也不换一条通道去凑。
   */
  async function filingEditorRoute(req, res, orderId) {
    return guarded(req, res, async ({ identity }) => {
      const sessionId = sessionIdOf(new URL(String(req.url), 'http://localhost').searchParams.get('sessionId'))
      const taskId = await requireFilingTarget(identity, sessionId, orderId)
      const [detail, entries, invoices] = await Promise.all([
        writes.filing(orderId),
        pool(() => writes.entries()),
        pool(() => writes.invoices()),
      ])
      const filing = filingOf(detail)
      return {
        body: {
          ok: true,
          editor: {
            taskId,
            orderId,
            sessionId,
            asOf: typeof detail?.asOf === 'string' ? detail.asOf : null,
            filing,
            entries: entriesOf(entries, orderId),
            invoices: invoicesOf(invoices, filing),
          },
        },
      }
    })
  }

  /**
   * `PUT /filings/<id>/lines {sessionId, lines}`：整单替换明细与行级配对。
   *
   * 形状（每行：消费 id + 配对票据 id 列表 + 十进制金额）在 host 归一化；业务拒绝
   * （票据须先选入本单、同一消费/票据不得重复、票面勾稽）由后端给，host 不复述一遍。
   */
  async function filingLinesRoute(req, res, orderId) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const taskId = await requireFilingTarget(identity, sessionId, orderId)
      const saved = await writes.saveFilingLines(orderId, cleanFilingLines(body.lines))
      publish({
        kind: 'task-changed',
        taskId,
        action: 'saveAdvanceFiling',
        objectType: ADVANCE_FILING,
        objectId: orderId,
        origin: 'workbench',
      })
      return { body: { ok: true, filing: filingOf(saved) } }
    })
  }

  /**
   * `POST|DELETE /filings/<id>/evidences/<invoiceId>[/select]?sessionId=…`：选入或移出票据。
   *
   * `sessionId` 走查询串：移出是 DELETE，不带请求体（也不该为了带会话 id 硬塞一个 body）。
   * 两个方向都不改明细行——配对随「保存整单」一起写。
   */
  async function filingEvidenceRoute(req, res, orderId, invoiceId, mode) {
    return guarded(req, res, async ({ identity }) => {
      const sessionId = sessionIdOf(new URL(String(req.url), 'http://localhost').searchParams.get('sessionId'))
      const taskId = await requireFilingTarget(identity, sessionId, orderId)
      const done =
        mode === 'select'
          ? await writes.selectFilingEvidence(orderId, invoiceId)
          : await writes.removeFilingEvidence(orderId, invoiceId)
      publish({
        kind: 'task-changed',
        taskId,
        action: mode === 'select' ? 'selectAdvanceFilingEvidence' : 'removeAdvanceFilingEvidence',
        objectType: ADVANCE_FILING,
        objectId: orderId,
        origin: 'workbench',
      })
      return { body: { ok: true, filing: filingOf(done) } }
    })
  }

  /** `POST /filings/<id>/abandon {sessionId, reason}`：作废报销草稿，释放全部征召占用。 */
  async function filingAbandonRoute(req, res, orderId) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const taskId = await requireFilingTarget(identity, sessionId, orderId)
      const done = await writes.abandonFiling(orderId, cleanReason(body.reason))
      publish({
        kind: 'task-changed',
        taskId,
        action: 'abandonAdvanceFiling',
        objectType: ADVANCE_FILING,
        objectId: orderId,
        origin: 'workbench',
      })
      return { body: { ok: true, filing: filingOf(done) } }
    })
  }

  /**
   * 流水匹配编辑器的对象归属核对。
   *
   * 与填报编辑器同一口径：只有「这条会话绑定任务的办理对象」能读候选。资金安排可能同时挂在
   * 两类任务上（待声明、待匹配），但两条任务的对象都是同一个安排——所以只比 objectId，
   * 不比任务类型。
   * @param {{ accountId: string }} identity
   * @param {string} sessionId
   * @param {number} arrangementId
   * @returns {Promise<number>} 这条会话绑定的 taskId
   */
  async function requireArrangementTarget(identity, sessionId, arrangementId) {
    const scope = scopeOf(identity.accountId)
    const binding = scope === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) {
      throw new WorkspaceError(
        409,
        'session-not-bound',
        '这条会话没有绑定任务：先在左侧选中流水核对任务，再操作资金安排',
      )
    }
    let context = taskContext.of(sessionId)
    if (context === undefined || context.objectId === null) {
      const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
      context = contextOf(detail)
      taskContext.remember(sessionId, context)
    }
    requireArrangementType(context.objectType)
    if (context.objectId !== arrangementId) {
      throw new WorkspaceError(
        409,
        'object-not-bound',
        `资金安排 #${arrangementId} 不属于这条会话绑定的任务（任务 ${binding.taskId} 的办理对象是 ` +
          `${context.objectType} #${context.objectId}）`,
      )
    }
    return binding.taskId
  }

  /**
   * `GET /arrangements/<id>/match?sessionId=…`：流水匹配编辑器要的一份快照。
   *
   * 安排事实必读；候选流水读不到（安排还没声明、无权限、后端不通）时如实返回
   * `{ ok: false, message }`——界面据此只保留「自动匹配」，不假装候选为空。
   */
  async function arrangementMatchRoute(req, res, arrangementId) {
    return guarded(req, res, async ({ identity }) => {
      const sessionId = sessionIdOf(new URL(String(req.url), 'http://localhost').searchParams.get('sessionId'))
      const taskId = await requireArrangementTarget(identity, sessionId, arrangementId)
      const [detail, candidates] = await Promise.all([
        writes.arrangement(arrangementId),
        pool(() => writes.candidates(arrangementId)),
      ])
      return {
        body: {
          ok: true,
          editor: {
            taskId,
            arrangementId,
            sessionId,
            asOf: typeof detail?.asOf === 'string' ? detail.asOf : null,
            arrangement: arrangementOf(detail),
            candidates: candidatesOf(candidates),
          },
        },
      }
    })
  }

  /** 新建备用金申请（步骤 1–2）：落成草稿，任务清单里出现 advanceDraft。 */
  async function createApplicationRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const created = await writes.createApplication(cleanMaterial(EXPENSE_APPLICATION, body))
      publish({ kind: 'task-changed' })
      return { body: { ok: true, application: created } }
    })
  }

  /** 改草稿 / 驳回后修订（update / revise）。 */
  async function updateApplicationRoute(req, res, applicationId, mode) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const material = cleanMaterial(EXPENSE_APPLICATION, body)
      const saved = await writes.updateApplication(applicationId, material, mode)
      publish({ kind: 'task-changed' })
      return { body: { ok: true, application: saved } }
    })
  }

  /** 作废草稿（V2）：留痕不可再提交，另起新申请。 */
  async function abandonApplicationRoute(req, res, applicationId) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
      if (reason === '') throw new WorkspaceError(400, 'bad-reason', '作废要写原因')
      const done = await writes.abandonApplication(applicationId, reason)
      publish({ kind: 'task-changed' })
      return { body: { ok: true, application: done } }
    })
  }

  /**
   * `POST /proposals/settle {sessionId, proposalId, outcome}`：人采用或丢弃了提案。
   *
   * 采用**不写业务**：只是把卡片收起来，填表由浏览器本地完成。
   * 通知 host 是为了让提案槽释放、并给模型一个「已被采用」的事实。
   */
  async function settleProposalRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
      const proposalId = typeof body.proposalId === 'string' ? body.proposalId.trim() : ''
      const outcome = body.outcome === 'accepted' ? 'accepted' : 'dismissed'
      if (sessionId === '' || proposalId === '') throw new WorkspaceError(400, 'bad-proposal', '缺会话或提案 id')
      settleProposal(sessionId, proposalId, outcome)
      return { body: { ok: true } }
    })
  }

  /**
   * 人类确认入口。
   *
   * 首轮走 Web 跳转：只给已核实配置里的入口地址，不拼深链接（目标页面目前不支持按 taskId 直接选）。
   * 落点是待办中心，用户在那里选中同一条任务后办理；跳转本身不是成功证据，回来要重新取事实。
   * @param {import('./contract.mjs').WireTaskDetail} detail
   */
  function confirmEntryOf(detail) {
    const needsConfirm = actionsOf(detail.detail).some((action) => action?.requiresConfirmation === true)
    if (!needsConfirm) return null
    return {
      url: `${webBase}/`,
      taskId: detail.task.taskId,
      taskName: detail.task.taskName,
      hint: `在页面通道的待办里选中「${detail.task.taskName}」（taskId ${detail.task.taskId}）完成确认；返回后工作台会重新读取事实。`,
    }
  }

  /**
   * 允许模型请求的工作台去处（P4.3 定位内容）。
   *
   * 白名单只收工作台自己认识的几个位置：开新建表单、开某条草稿的修改表单、选中某条任务。
   * 模型给不了 URL、选择器或脚本——它只能点名「去哪」，怎么渲染由客户端决定。
   */
  const NAVIGATION_TARGETS = new Set([
    'new-application',
    'edit-application',
    'open-task',
    // 只读浏览：打开本人申请列表的一页，或直接打开一笔申请详情。
    'applications',
    'application',
  ])

  /**
   * 工作台里可新建的表单类型（目前只有一种）；一个都没有就拒绝。
   * @returns {string}
   */
  function creatableType() {
    const creatable = creatableFormSpecs()
    if (creatable.length === 0) throw new WorkspaceError(409, 'no-editable-form', '工作台现在没有可新建的表单')
    return creatable[0].objectType
  }

  /**
   * 这条会话该用哪张表单：绑了任务就按那条任务的对象类型，否则按可新建的类型。
   *
   * 目标类型由 host 定，模型只能给字段值——提案与预填都不能替某个类型发明字段。
   * @param {string} sessionId
   * @returns {Promise<string>} 对象类型
   */
  async function formTypeOfSession(sessionId) {
    const scope = scopeOf()
    const binding = scope === null || coordinator === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding !== undefined) return objectTypeOfTask(binding.taskId, sessionId)
    return creatableType()
  }

  /**
   * 某条任务的对象类型；事实快照不在内存里时按 taskId 补读一次（进程重启后仍成立）。
   * @param {number} taskId
   * @param {string} sessionId 读到的事实顺手记回这条会话的上下文
   * @returns {Promise<string>}
   */
  async function objectTypeOfTask(taskId, sessionId) {
    const context = taskContext.of(sessionId)
    if (context !== undefined && context.objectType !== null) return requireFormSpec(context.objectType).objectType
    const detail = await loadTaskDetail({ taskId, client: agentClient() })
    taskContext.remember(sessionId, contextOf(detail))
    return requireFormSpec(detail.objectType).objectType
  }

  /**
   * 「打开修改」的目标类型：指定了 taskId 就按那条任务，否则按会话绑定的任务。
   * @param {string} sessionId
   * @param {number|null} taskId
   * @returns {Promise<string>}
   */
  async function editableTypeOf(sessionId, taskId) {
    if (taskId !== null) {
      const detail = await loadTaskDetail({ taskId, client: agentClient() })
      return requireFormSpec(detail.objectType).objectType
    }
    const scope = scopeOf()
    const binding = scope === null || coordinator === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) {
      throw new WorkspaceError(
        409,
        'session-not-bound',
        '这条会话没有绑定任务：先让员工在左侧选中要改的草稿任务，再打开修改表单',
      )
    }
    return objectTypeOfTask(binding.taskId, sessionId)
  }

  /**
   * 会话发起一次工作台导航。
   *
   * 表单去处要先把目标对象类型定下来（`new-application` 用可新建的类型，`edit-application`
   * 用指定或绑定任务的对象类型），预填字段再按那张表单的白名单清洗；没有可编辑表单就拒绝。
   * 只读浏览去处只带登记过的 viewKey 与校验后的参数：页面在重新读取后自行回报 applied。
   * @param {string} sessionId 发起导航的会话
   * @param {{ target?: string, taskId?: number, form?: Record<string, string>, page?: number, size?: number, applicationId?: number }} request
   * @returns {Promise<{ target: string, taskId: number|null, objectType: string|null, form: Record<string, string>|null, viewKey: string|null, params: Record<string, number>|null, commandId: string }>}
   */
  async function navigate(sessionId, request = {}) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '导航必须来自一条会话')
    const target = String(request.target ?? '').trim()
    if (!NAVIGATION_TARGETS.has(target)) {
      throw new WorkspaceError(400, 'bad-target', `不认识的工作台去处：${target || '(空)'}`)
    }
    const commandId = correlationId('nav')
    rememberNavigation(commandId, id)
    const taskIdRaw = Number(request.taskId)
    const taskId = Number.isSafeInteger(taskIdRaw) && taskIdRaw > 0 ? taskIdRaw : null
    if (target === 'open-task' && taskId === null) {
      throw new WorkspaceError(400, 'bad-task-id', '打开任务需要 taskId')
    }
    if (target === 'open-task') {
      const params = null
      publish({ kind: 'navigate', sessionId: id, target, taskId, objectType: null, form: null, viewKey: null, params, commandId })
      return { target, taskId, objectType: null, form: null, viewKey: null, params, commandId }
    }
    if (target === 'applications' || target === 'application') {
      // 只读浏览：登记视图与参数，具体读数据由页面按当前身份重做（读失败如实回报）。
      let viewKey
      let params
      if (target === 'applications') {
        const { page, size } = navigationPageOf(request)
        viewKey = 'application.list'
        params = { page, size }
      } else {
        const applicationId = Number(request.applicationId)
        if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
          throw new WorkspaceError(400, 'bad-application-id', '打开申请详情需要正整数 applicationId')
        }
        viewKey = 'application.detail'
        params = { applicationId }
      }
      publish({ kind: 'navigate', sessionId: id, target, taskId: null, objectType: null, form: null, viewKey, params, commandId })
      return { target, taskId: null, objectType: null, form: null, viewKey, params, commandId }
    }
    const objectType = target === 'new-application' ? creatableType() : await editableTypeOf(id, taskId)
    const fields = cleanFields(objectType, request.form)
    const form = Object.keys(fields).length === 0 ? null : fields
    publish({ kind: 'navigate', sessionId: id, target, taskId, objectType, form, viewKey: null, params: null, commandId })
    return { target, taskId, objectType, form, viewKey: null, params: null, commandId }
  }

  /**
   * 导航请求里的分页参数：与 GET /applications 同一口径（默认 20、上限 200）。
   * @param {{ page?: number, size?: number }} request
   * @returns {{ page: number, size: number }}
   */
  function navigationPageOf(request) {
    const page = request.page === undefined ? 0 : Number(request.page)
    const size = request.size === undefined ? DEFAULT_PAGE_SIZE : Number(request.size)
    if (!Number.isSafeInteger(page) || page < 0) {
      throw new WorkspaceError(400, 'bad-page', 'page 必须是从 0 开始的整数')
    }
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_PAGE_SIZE) {
      throw new WorkspaceError(400, 'bad-page-size', `size 必须是 1–${MAX_PAGE_SIZE} 的整数`)
    }
    return { page, size }
  }

  /**
   * 记下一条已派发的导航命令；只保留最近 200 条，供 UI 回应与排查。
   * @param {string} commandId
   * @param {string} sessionId
   */
  function rememberNavigation(commandId, sessionId) {
    navigationCommands.set(commandId, {
      sessionId,
      status: 'dispatched',
      at: new Date().toISOString(),
    })
    while (navigationCommands.size > 200) {
      const oldest = navigationCommands.keys().next().value
      if (oldest === undefined) break
      navigationCommands.delete(oldest)
    }
  }

  /**
   * `POST /navigate/ack {commandId, sessionId, status, viewKey?, params?}`：UI 回报导航的实际结局。
   *
   * `dispatched` 只表示命令发出去了；只有 `applied` 才是页面已经呈现了目标。
   * 切走记 `inactive`，加载失败记 `unavailable`，目标冲突记 `conflict`——三者不混。
   */
  async function navigationAckRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const commandId = String(body.commandId ?? '').trim()
      const sessionId = sessionIdOf(body.sessionId)
      const status = String(body.status ?? '').trim()
      if (commandId === '') throw new WorkspaceError(400, 'bad-command-id', '缺少导航 commandId')
      if (!['applied', 'inactive', 'unavailable', 'conflict'].includes(status)) {
        throw new WorkspaceError(400, 'bad-navigation-status', '导航结局只能是 applied／inactive／unavailable／conflict')
      }
      const command = navigationCommands.get(commandId)
      if (command === undefined) throw new WorkspaceError(404, 'unknown-command', '没有这条导航命令（可能 Host 已重启）')
      if (command.sessionId !== sessionId) {
        throw new WorkspaceError(409, 'session-mismatch', '导航命令不属于这条会话')
      }
      // 回执带上页面实际呈现的视图与参数：只写回执、不改绑定，也不据此重放导航
      const viewKeyRaw = body.viewKey
      const viewKey =
        viewKeyRaw === null || viewKeyRaw === undefined || viewKeyRaw === ''
          ? null
          : String(viewKeyRaw).trim()
      if (viewKey !== null && !['application.list', 'application.detail'].includes(viewKey)) {
        throw new WorkspaceError(400, 'bad-view-key', `没有登记过的视图：${viewKey}`)
      }
      let params = null
      if (body.params !== null && body.params !== undefined) {
        if (typeof body.params !== 'object' || Array.isArray(body.params)) {
          throw new WorkspaceError(400, 'bad-view-params', '导航参数必须是对象')
        }
        params = {}
        for (const [key, value] of Object.entries(body.params)) {
          const number = Number(value)
          if (!Number.isSafeInteger(number) || number < 0) {
            throw new WorkspaceError(400, 'bad-view-params', `导航参数 ${key} 必须是非负整数`)
          }
          params[key] = number
        }
      }
      navigationCommands.set(commandId, { ...command, status, viewKey, params, at: new Date().toISOString() })
      return { body: { ok: true, commandId, status, viewKey, params } }
    })
  }

  /**
   * 助手提一份「填表建议」（P4.3 草稿提案）。
   *
   * 只收**目标表单白名单**里的字段，其余一律丢弃——提案不能改别的表单状态。
   * 提案只推给浏览器展示，**不写业务、不提交**；采用与否由人点，采用后也只改本地表单。
   * @param {string} sessionId 提案所属会话（来自 agent.session.id）
   * @param {Record<string, string>} fields
   * @returns {Promise<{ proposalId: string, objectType: string, fields: Record<string, string> }>}
   */
  async function proposeDraft(sessionId, fields) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '提案必须属于一条会话')
    const objectType = await formTypeOfSession(id)
    const clean = cleanFields(objectType, fields)
    if (Object.keys(clean).length === 0) {
      const labels = requireFormSpec(objectType).fields.map((field) => field.label).join('、')
      throw new WorkspaceError(400, 'empty-proposal', `提案至少要给出${labels}中的一项`)
    }
    const proposalId = correlationId('proposal')
    proposals.set(id, { proposalId, objectType, fields: clean, at: new Date().toISOString() })
    publish({ kind: 'draft-proposal', sessionId: id, proposalId, objectType, fields: clean })
    return { proposalId, objectType, fields: clean }
  }

  /**
   * 人采用/丢弃提案：采用只是一次确认，不写业务。
   * @param {string} sessionId
   * @param {string} proposalId
   * @param {'accepted'|'dismissed'} outcome
   */
  function settleProposal(sessionId, proposalId, outcome) {
    const id = String(sessionId ?? '')
    const current = proposals.get(id)
    if (current !== undefined && current.proposalId === proposalId) proposals.delete(id)
    publish({ kind: 'draft-proposal-settled', sessionId: id, proposalId, outcome })
  }

  /**
   * 会话 → 注入给模型的 prompt 段。
   *
   * 同步返回：provider 是同步契约，事实快照在 select 时已经读好；
   * 没有绑定的会话一律返回空串（菜单页会话不带上一条任务的上下文）。
   */
  function taskSectionOf(sessionId) {
    const id = String(sessionId ?? '')
    if (id === '' || coordinator === null) return ''
    const scope = scopeOf()
    if (scope === null) return ''
    const binding = coordinator.lookupSession(id, scope)
    if (binding === undefined) return ''
    return renderTaskSection(binding, taskContext.of(id))
  }

  /**
   * 写操作的归属校验：该对象是不是当前会话绑定任务的目标。
   *
   * fail closed：没有会话 id、host 未就绪、身份范围不可信、会话没绑任务、读不到绑定任务的事实，
   * 一律拒绝。原先这些情况都放行，等于「校验不到就不校验」——模型换一个对象 id 就能落锤到别的任务上。
   * 事实快照缺失时按绑定去后端补读一次（进程重启、换会话后都还成立），补读失败才拒。
   * @param {string} sessionId
   * @param {{ objectId?: number }} [target]
   * @returns {Promise<{ ok: true } | { ok: false, reason: string, taskId: number|null }>}
   */
  async function targetAllowed(sessionId, target = {}) {
    const { objectId } = target
    const id = String(sessionId ?? '')
    if (id === '') {
      return { ok: false, taskId: null, reason: '这个动作必须发生在绑定了任务的工作台会话里，当前拿不到会话 id。' }
    }
    if (coordinator === null) {
      return { ok: false, taskId: null, reason: '工作台 host 尚未就绪，核对不了这次落锤属于哪条任务。' }
    }
    const scope = scopeOf()
    if (scope === null) {
      return { ok: false, taskId: null, reason: '工作台还没确认当前身份，核对不了这次落锤属于哪条任务。' }
    }
    const binding = coordinator.lookupSession(id, scope)
    if (binding === undefined) {
      return { ok: false, taskId: null, reason: '这条会话没有绑定任务：先让员工在左侧选中任务，再落锤。' }
    }
    let context = taskContext.of(id)
    if (context === undefined || context.objectId === null) {
      try {
        const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
        context = contextOf(detail)
        taskContext.remember(id, context)
      } catch (error) {
        return {
          ok: false,
          taskId: binding.taskId,
          reason: `读不到绑定任务 ${binding.taskId} 的事实，核对不了对象：${workspaceErrorOf(error).message}`,
        }
      }
    }
    if (typeof objectId !== 'number' || !Number.isSafeInteger(objectId)) {
      return { ok: false, taskId: binding.taskId, reason: '这个动作需要一个业务对象 id，但没有给' }
    }
    if (objectId !== context.objectId) {
      return {
        ok: false,
        taskId: binding.taskId,
        reason:
          `对象 #${objectId} 不属于当前会话绑定的任务（taskId ${binding.taskId} 的办理对象是 ` +
          `${context.objectType} #${context.objectId}）。不要在别的任务上落锤。`,
      }
    }
    return { ok: true }
  }

  /**
   * 工具写成功后的结构化变化通知。
   *
   * 事件里带 taskId：浏览器据此刷新清单与详情，而不是看模型有没有说「完成」。
   * taskId 只在「改的就是绑定任务的办理对象」时才带——工具侧的对象类型名（approval）与
   * 后端详情里的（advanceApproval）不同源，不能按名字比，所以只比 objectId；
   * 对不上就不带 taskId，浏览器只刷新清单，不会拿别的任务的 id 去重读当前详情。
   * @param {{ sessionId?: string, action?: string, objectType?: string|null, objectId?: number|null }} change
   */
  function publishWrite(change) {
    const sessionId = String(change?.sessionId ?? '')
    if (sessionId === '' || coordinator === null) return
    const scope = scopeOf()
    if (scope === null) return
    const binding = coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) return
    const context = taskContext.of(sessionId)
    const objectId = typeof change.objectId === 'number' ? change.objectId : null
    const onBoundObject = context !== undefined && context.objectId !== null && objectId === context.objectId
    publish({
      kind: 'task-changed',
      ...(onBoundObject ? { taskId: binding.taskId } : {}),
      action: change.action ?? null,
      objectType: change.objectType ?? null,
      objectId,
    })
  }

  return {
    handler,
    ready,
    taskSectionOf,
    targetAllowed,
    publishWrite,
    proposeDraft,
    settleProposal,
    navigate,
    contextSize: () => taskContext.size,
    dispose: async () => {
      if (store !== null) await store.close()
    },
    /** 诊断用：当前绑定条数（不暴露给浏览器）。 */
    size: () => store?.size ?? 0,
  }
}

/**
 * 用 composition 的 connection 栅栏拒掉不可信请求。
 * @returns {boolean} 已拒绝（调用方不要再写响应）
 */
function rejectUntrusted(ctx, req, res) {
  const connection = Reflect.get(ctx, 'connection')
  if (connection === undefined || typeof connection.requestRejection !== 'function') {
    sendJson(res, 503, { ok: false, code: 'no-fence', message: '没有 connection 服务：拒绝在无栅栏的组合里开放工作台路由' })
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
 * 建一个任务会话，并用任务名命名。
 *
 * 会话由 host 创建（`sessionController.create`）而不是浏览器：ensure 才能在一次
 * 串行临界区里完成「查绑定 → 建会话 → 写绑定」，并发选择同一任务只建一个会话。
 * 命名失败不回滚会话——名字是给人认的，绑定才是事实。
 * @param {Record<string, any>} ctx
 * @param {{ title: string, taskId: number }} context
 * @param {{ warn: (message: string) => void }|undefined} logger
 * @returns {Promise<string>}
 */
async function createTaskSession(ctx, context, logger) {
  const controller = Reflect.get(ctx, 'sessionController')
  if (controller === undefined || typeof controller.create !== 'function') {
    throw new WorkspaceError(503, 'no-session-controller', '没有 sessionController 服务：无法创建任务会话')
  }
  let created
  try {
    created = await controller.create({})
  } catch (error) {
    throw new WorkspaceError(502, 'session-create-failed', `创建会话失败：${String(error?.message ?? error)}`)
  }
  const sessionId = created?.sessionId
  if (typeof sessionId !== 'string' || sessionId === '') {
    throw new WorkspaceError(502, 'session-create-failed', '创建会话没有返回 sessionId')
  }
  if (typeof controller.rename === 'function') {
    try {
      await controller.rename({ sessionId, title: context.title })
    } catch (error) {
      logger?.warn?.(
        `rmb-workspace: 会话 ${sessionId} 命名失败（不影响绑定）：${String(error?.message ?? error)}`,
      )
    }
  }
  return sessionId
}

/** 绑定摘要：给客户端历史列表用，不暴露内部键与账号。 */
function summaryOf(record) {
  return {
    taskId: record.taskId,
    label: record.label,
    defaultSessionId: record.defaultSessionId,
    sessions: record.sessions.map((session) => ({
      sessionId: session.sessionId,
      origin: session.origin,
      createdAt: session.createdAt,
    })),
    updatedAt: record.updatedAt,
  }
}

/** 后端 `Facts.FilingDetail` → `filing`；缺了就当契约破坏，不把空对象交给界面。 */
function filingOf(detail) {
  const filing = detail?.filing
  if (filing === null || typeof filing !== 'object' || typeof filing.id !== 'number') {
    throw new WorkspaceError(502, 'backend-contract', '报销单事实响应里没有 filing')
  }
  return filing
}

/** 后端 `Facts.ArrangementDetail` → `arrangement`；缺了同样是契约破坏。 */
function arrangementOf(detail) {
  const arrangement = detail?.arrangement
  if (arrangement === null || typeof arrangement !== 'object' || typeof arrangement.id !== 'number') {
    throw new WorkspaceError(502, 'backend-contract', '资金安排事实响应里没有 arrangement')
  }
  return arrangement
}

/**
 * 候选流水：只保留界面认识的字段，不让后端新增的内部键漏进浏览器。
 * 读不到候选时原样记下原因（安排未声明是最常见的一种，不是故障）。
 */
function candidatesOf(poolResult) {
  if (poolResult.ok === false) return { ok: false, message: poolResult.message }
  return {
    ok: true,
    items: poolResult.items
      .filter((item) => item !== null && typeof item === 'object')
      .map((item) => ({
        id: item.id,
        bankRef: item.bankRef ?? null,
        counterpartyAccount: item.counterpartyAccount ?? null,
        counterpartyName: item.counterpartyName ?? null,
        amount: item.amount ?? null,
        currency: item.currency ?? null,
        fundDirection: item.fundDirection ?? null,
        occurredAt: item.occurredAt ?? null,
      })),
  }
}

/**
 * 候选池：读不到（403 无权限 / 401 令牌 / 后端不通）就如实记下原因。
 *
 * 不编造空清单——「没有候选」和「读不到候选」对员工是两件事。
 * @param {() => Promise<unknown>} read
 * @returns {Promise<{ ok: true, items: any[] } | { ok: false, message: string }>}
 */
async function pool(read) {
  try {
    const data = /** @type {{ items?: unknown }} */ (await read())
    return { ok: true, items: Array.isArray(data?.items) ? data.items : [] }
  } catch (error) {
    return { ok: false, message: workspaceErrorOf(error).message }
  }
}

/** 本单消费：只有登记在本单的才算候选（领域要求「消费明细须与本单同属一张报销单」）。 */
function entriesOf(poolResult, orderId) {
  if (poolResult.ok === false) return { ok: false, message: poolResult.message }
  return {
    ok: true,
    items: poolResult.items
      .filter((entry) => entry !== null && typeof entry === 'object' && entry.filingId === orderId)
      .map((entry) => ({
        id: entry.id,
        occurredAt: entry.occurredAt ?? null,
        amount: entry.amount ?? null,
        currency: entry.currency ?? null,
        scene: entry.scene ?? null,
        expenseType: entry.expenseType ?? null,
        paymentMethod: entry.paymentMethod ?? null,
        used: entry.used === true,
      })),
  }
}

/**
 * 本单可选票据：能不能选入由 host 说，界面只照着做。
 *
 * 后端的 `occupied` 按「被任一未作废报销单选入」算，本单自己选中的也算占用，
 * 所以要拿本单已选集合把「自己占的」和「别人占的」分开。
 */
function invoicesOf(poolResult, filing) {
  if (poolResult.ok === false) return { ok: false, message: poolResult.message }
  const selected = new Set(
    (Array.isArray(filing.selectedInvoices) ? filing.selectedInvoices : []).map((invoice) => invoice?.id),
  )
  return {
    ok: true,
    items: poolResult.items
      .filter((invoice) => invoice !== null && typeof invoice === 'object')
      .map((invoice) => {
        const inThisOrder = selected.has(invoice.id)
        const admitted = invoice.status === 'admitted'
        const takenByOther = invoice.occupied === true && !inThisOrder
        return {
          id: invoice.id,
          invoiceNo: invoice.invoiceNo ?? null,
          invoiceCode: invoice.invoiceCode ?? null,
          issuedAt: invoice.issuedAt ?? null,
          faceAmount: invoice.faceAmount ?? null,
          faceCurrency: invoice.faceCurrency ?? null,
          status: invoice.status ?? null,
          selected: inThisOrder,
          selectable: admitted && !takenByOther,
          blockedReason: !admitted
            ? `票据状态是 ${invoice.status ?? '未知'}，须已准入才能选入`
            : takenByOther
              ? '已被其他报销单选入'
              : null,
        }
      }),
  }
}

/** JSON 响应：状态事实一律 no-store，避免浏览器缓存旧的允许动作。 */
function sendJson(res, status, payload) {
  if (res.headersSent) {
    res.end()
    return
  }
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

function methodNotAllowed(res, allowed) {
  res.statusCode = 405
  res.setHeader('allow', allowed)
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify({ ok: false, code: 'method-not-allowed', message: `只支持 ${allowed}` }))
}

/**
 * 读 JSON 请求体：要求 application/json（同时挡掉跨站简单请求），限制大小与超时。
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<Record<string, unknown>>}
 */
async function readJsonBody(req) {
  const type = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (type !== 'application/json') {
    throw new WorkspaceError(415, 'unsupported-media-type', '请求体必须是 application/json')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new WorkspaceError(413, 'payload-too-large', '请求体过大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object')
    }
    return parsed
  } catch {
    throw new WorkspaceError(400, 'bad-json', '请求体不是 JSON 对象')
  }
}
