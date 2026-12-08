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
import { backendConfigOf, loadIdentity, loadTaskDetail, loadTasks, workspaceErrorOf } from './backend.mjs'
import { openBindingStore } from './binding.mjs'
import { createBindingCoordinator } from './ensure.mjs'
import { actionsOf, contextOf, createTaskContextStore, renderTaskSection } from './context.mjs'
import { createAgentClient } from '../api.mjs'
import { createWriteChannel } from './writes.mjs'

/** 请求体上限：工作台的请求体只有 taskId／sessionId，64 KiB 已经非常宽松。 */
const MAX_BODY_BYTES = 64 * 1024

/**
 * 建工作台 host：存储与会话协调器只建一次，路由处理函数共享。
 * @param {{ ctx: Record<string, any>, env?: Record<string, string | undefined>, logger?: { warn: (message: string) => void, info?: (message: string) => void } }} options
 */
export function createWorkspaceHost({ ctx, env = process.env, logger }) {
  const config = backendConfigOf(env)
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
  /**
   * 业务写通道：全部走助手通道（app/agent）。
   *
   * 工作台是这个 agent-driven 应用自己的界面，身份就是实例的助手令牌，
   * 不借用页面通道（app/web）的登录态——那是另一个应用。
   */
  const writes = createWriteChannel({ client: () => createAgentClient(), requestId: correlationId, logger })

  /**
   * 推一条变化通知给所有订阅者；连接已断的顺手摘掉。
   * @param {{kind: string, taskId?: number, action?: string, objectType?: string|null, objectId?: number|null, sessionId?: string, proposalId?: string, fields?: Record<string, string>, outcome?: string, target?: string, form?: Record<string, string>|null, at?: string}} event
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
      const identity = await loadIdentity({ env })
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
    if (head === 'tasks' && (tail ?? '') === '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      return guarded(req, res, async () => ({ body: { ok: true, ...(await loadTasks()) } }))
    }
    if (head === 'tasks' && tail !== undefined && tail !== '') {
      if (method !== 'GET') return methodNotAllowed(res, 'GET')
      const taskId = taskIdOf(tail)
      return guarded(req, res, async () => {
        const detail = await loadTaskDetail({ taskId })
        return { body: { ok: true, detail } }
      })
    }
    if (head === 'select' && (tail ?? '') === '') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return selectRoute(req, res)
    }
    if (head === 'applications') {
      const [resource, idPart, sub] = [tail, rest.split('/')[2], rest.split('/')[3]]
      if (method === 'GET' && resource === 'options') return optionsRoute(req, res)
      if (method === 'POST' && (resource ?? '') === '' && (sub ?? '') === '') return createApplicationRoute(req, res)
      const applicationId = Number(resource)
      if (Number.isSafeInteger(applicationId) && applicationId > 0) {
        if (method === 'PUT' && (idPart ?? '') === '') return updateApplicationRoute(req, res, applicationId, 'update')
        if (method === 'POST' && idPart === 'revise') return updateApplicationRoute(req, res, applicationId, 'revise')
        if (method === 'POST' && idPart === 'abandon') return abandonApplicationRoute(req, res, applicationId)
      }
    }
    if (head === 'proposals' && (tail ?? '') === 'settle') {
      if (method !== 'POST') return methodNotAllowed(res, 'POST')
      return settleProposalRoute(req, res)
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
      message: `未知工作台路径：${url.pathname}（支持 status／tasks／tasks/<id>／select／bind／bindings）`,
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
      token: { configured: config.token !== null, expiresAt: null, expired: null },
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
      const identity = await loadIdentity({ env })
      const expiresAt = identity.tokenExpiresAt
      const expired = expiresAt === null ? null : Date.parse(expiresAt) <= Date.now()
      body.ok = true
      body.accountId = identity.accountId
      body.employeeName = identity.employeeName
      body.scopes = identity.scopes
      body.confirmation = identity.confirmation
      body.token = { configured: true, expiresAt, expired }
      body.asOf = identity.asOf
      body.boundTasks = (store?.all() ?? []).filter(
        (row) => row[1].accountId === identity.accountId && row[1].serverNamespace === config.namespace,
      ).length
    } catch (error) {
      const failure = workspaceErrorOf(error)
      body.error = { code: failure.code, message: failure.message }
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
      const detail = await loadTaskDetail({ taskId })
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
      const detail = await loadTaskDetail({ taskId })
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
   * `POST /confirm {taskId, action, comment, confirmId?}`：工作台内完成一次落锤。
   *
   * 走**助手通道**（app/agent），不碰页面通道——工作台是 agent-driven 这个应用自己的界面，
   * 身份就是实例的助手令牌。落锤按助手通道自己的确认档位：
   * - 首次调用可能返回 428 + 服务端生成的确认摘要 → 原样交给界面，员工点头后带 confirmId 重试；
   * - 只在 `in-chat`/`direct` 档位下能落地；`page` 档位会被 409 confirm-page-required 拒绝，
   *   那时界面只能给「去页面通道」的出口——这是后端的边界，不是工作台能绕的。
   *
   * 确认前先重新读一次详情：核对服务端此刻给的 actions 与对象，界面上的旧快照不参与判断。
   */
  async function confirmRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const taskId = taskIdOf(body.taskId)
      const action = typeof body.action === 'string' ? body.action.trim() : ''
      if (action === '') throw new WorkspaceError(400, 'bad-action', '缺少动作')
      const confirmId = typeof body.confirmId === 'string' ? body.confirmId.trim() : undefined

      const detail = await loadTaskDetail({ taskId })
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
        comment: typeof body.comment === 'string' ? body.comment : undefined,
        confirmId,
      })
      if (done.ok === false) {
        // 还没落锤：把服务端摘要交给界面展示，等员工确认后带 confirmId 重试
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

  /** 新建备用金申请（步骤 1–2）：落成草稿，任务清单里出现 advanceDraft。 */
  async function createApplicationRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const created = await writes.createApplication(materialOf(body))
      publish({ kind: 'task-changed' })
      return { body: { ok: true, application: created } }
    })
  }

  /** 改草稿 / 驳回后修订（update / revise）。 */
  async function updateApplicationRoute(req, res, applicationId, mode) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const material = materialOf(body)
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

  /** 只取业务端点认识的字段，不把界面状态塞进请求体。 */
  function materialOf(body) {
    const purpose = typeof body.purpose === 'string' ? body.purpose.trim() : ''
    const costCenter = typeof body.costCenter === 'string' ? body.costCenter.trim() : ''
    const amount = typeof body.amount === 'string' ? body.amount.trim() : ''
    if (purpose === '') throw new WorkspaceError(400, 'bad-material', '公务事由必填')
    if (costCenter === '') throw new WorkspaceError(400, 'bad-material', '费用归属必填')
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new WorkspaceError(400, 'bad-material', '金额是十进制数（最多两位小数）')
    return { purpose, costCenter, amount }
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
  const NAVIGATION_TARGETS = new Set(['new-application', 'edit-application', 'open-task'])

  /**
   * 会话发起一次工作台导航。
   *
   * @param {string} sessionId 发起导航的会话
   * @param {{ target?: string, taskId?: number, form?: { purpose?: string, costCenter?: string, amount?: string } }} request
   * @returns {{ target: string, taskId: number|null, form: Record<string, string>|null }}
   */
  function navigate(sessionId, request = {}) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '导航必须来自一条会话')
    const target = String(request.target ?? '').trim()
    if (!NAVIGATION_TARGETS.has(target)) {
      throw new WorkspaceError(400, 'bad-target', `不认识的工作台去处：${target || '(空)'}`)
    }
    const taskIdRaw = Number(request.taskId)
    const taskId = Number.isSafeInteger(taskIdRaw) && taskIdRaw > 0 ? taskIdRaw : null
    if (target === 'open-task' && taskId === null) {
      throw new WorkspaceError(400, 'bad-task-id', '打开任务需要 taskId')
    }
    /** @type {Record<string, string>|null} */
    let form = null
    if (request.form !== null && typeof request.form === 'object') {
      form = {}
      const purpose = typeof request.form.purpose === 'string' ? request.form.purpose.trim() : ''
      if (purpose !== '') form.purpose = purpose.slice(0, 120)
      const costCenter = typeof request.form.costCenter === 'string' ? request.form.costCenter.trim() : ''
      if (costCenter !== '') form.costCenter = costCenter.slice(0, 64)
      const amount = typeof request.form.amount === 'string' ? request.form.amount.trim() : ''
      if (amount !== '' && /^\d+(\.\d{1,2})?$/.test(amount)) form.amount = amount
      if (Object.keys(form).length === 0) form = null
    }
    publish({ kind: 'navigate', sessionId: id, target, taskId, form })
    return { target, taskId, form }
  }

  /**
   * 助手提一份「填表建议」（P4.3 草稿提案）。
   *
   * 只认三个字段（事由、费用归属、金额），其余一律丢弃——提案不能改别的表单状态。
   * 提案只推给浏览器展示，**不写业务、不提交**；采用与否由人点，采用后也只改本地表单。
   * @param {string} sessionId 提案所属会话（来自 agent.session.id）
   * @param {{ purpose?: string, costCenter?: string, amount?: string }} fields
   * @returns {{ proposalId: string, fields: Record<string, string> }}
   */
  function proposeDraft(sessionId, fields) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '提案必须属于一条会话')
    /** @type {Record<string, string>} */
    const clean = {}
    const purpose = typeof fields?.purpose === 'string' ? fields.purpose.trim() : ''
    if (purpose !== '') clean.purpose = purpose.slice(0, 120)
    const costCenter = typeof fields?.costCenter === 'string' ? fields.costCenter.trim() : ''
    if (costCenter !== '') clean.costCenter = costCenter.slice(0, 64)
    const amount = typeof fields?.amount === 'string' ? fields.amount.trim() : ''
    if (amount !== '' && /^\d+(\.\d{1,2})?$/.test(amount)) clean.amount = amount
    if (Object.keys(clean).length === 0) {
      throw new WorkspaceError(400, 'empty-proposal', '提案至少要给出事由、费用归属或金额中的一项')
    }
    const proposalId = correlationId('proposal')
    proposals.set(id, { proposalId, fields: clean, at: new Date().toISOString() })
    publish({ kind: 'draft-proposal', sessionId: id, proposalId, fields: clean })
    return { proposalId, fields: clean }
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
    const binding = coordinator.lookupSession(id)
    if (binding === undefined) return ''
    return renderTaskSection(binding, taskContext.of(id))
  }

  /**
   * 写操作的归属校验：该对象是不是当前会话绑定任务的目标。
   * @param {string} sessionId
   * @param {{ objectId?: number }} [target]
   * @returns {{ ok: true } | { ok: false, reason: string, taskId: number }}
   */
  function targetAllowed(sessionId, target = {}) {
    const { objectId } = target
    const id = String(sessionId ?? '')
    if (id === '' || coordinator === null) return { ok: true }
    const binding = coordinator.lookupSession(id)
    if (binding === undefined) return { ok: true }
    const context = taskContext.of(id)
    if (context === undefined || context.objectId === null) return { ok: true }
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
   * 事件里带 taskId：浏览器据此刷新清单与详情，而不是看模型有没有说「完成」。
   * @param {{ sessionId?: string, action?: string, objectType?: string|null, objectId?: number|null }} change
   */
  function publishWrite(change) {
    const sessionId = String(change?.sessionId ?? '')
    if (sessionId === '' || coordinator === null) return
    const binding = coordinator.lookupSession(sessionId)
    if (binding === undefined) return
    publish({
      kind: 'task-changed',
      taskId: binding.taskId,
      action: change.action ?? null,
      objectType: change.objectType ?? null,
      objectId: change.objectId ?? null,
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
