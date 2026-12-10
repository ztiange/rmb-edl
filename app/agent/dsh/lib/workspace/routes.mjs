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
import path from 'node:path'
import { readFileSync } from 'node:fs'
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
import { resolveWorkspaceConfig } from './workspace-config.mjs'
import { actionsOf, contextOf, createTaskContextStore, renderTaskSection } from './context.mjs'
import { cleanFields, cleanMaterial, creatableFormSpecs, formSpecOf, formSpecs, requireFormSpec } from './forms.mjs'
import {
  ADVANCE_FILING,
  cleanFilingLines,
  cleanReason,
  filingIdOf,
  invoiceIdOf,
  requireFilingType,
} from './filing.mjs'
import { arrangementIdOf, requireArrangementType, statementIdsOf } from './matching.mjs'
import { draftShapeOf, surfaceOf } from './surfaces.mjs'
import { createAgentClient } from '../api.mjs'
import { createConfirmationVault } from './confirmations.mjs'
import { createWriteChannel } from './writes.mjs'
import { resolveWorkspaceFile } from './documents.mjs'

/** 请求体上限：工作台的请求体只有 taskId／sessionId，64 KiB 已经非常宽松。 */
const MAX_BODY_BYTES = 64 * 1024
/** 申请列表分页：默认 20、上限 200，与助手通道一致；不提供总数，只看 hasMore。 */
const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 200

/** `/applications/*` 写的就是这个对象类型；字段白名单在 forms.mjs。 */
const EXPENSE_APPLICATION = 'expenseApplication'

/** 消费登记能挂的任务对象类型：直报与备用金报销的草稿报销单。 */
const ENTRY_TASK_TYPES = [ADVANCE_FILING, 'directFiling']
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
  /** 工作区启动配置：未配置或路径不合法时 configured 为 false，error 说明原因。 */
  const workspaceConfig = resolveWorkspaceConfig(env)
  /**
   * 会话要落在哪：优先注册成 DSH 工作区（会话归属它，@ 候选与文件工具都以它为根），
   * 组合里没有工作区注册表时退到 cwd（会话仍在同一个目录上，只是不归属任何工作区）。
   * @type {{ path: string, workspaceId: string | null } | null}
   */
  let workspaceTarget = null
  /** @type {WorkspaceError|null} */
  let workspaceError = workspaceConfig.configured
    ? null
    : new WorkspaceError(503, workspaceConfig.error.code, workspaceConfig.error.message)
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
   * @param {{kind: string, taskId?: number, action?: string, objectType?: string|null, objectId?: number|null, sessionId?: string, proposalId?: string, surface?: string, fields?: Record<string, string>, label?: string, comment?: string, statementIds?: number[], outcome?: string, target?: string, form?: Record<string, string>|null, viewKey?: string|null, params?: Record<string, number>|null, commandId?: string, origin?: string, at?: string}} event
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
        createSession: (context) => createTaskSession(ctx, { ...context, target: requireWorkspace() }, logger),
        logger,
      })
    } catch (error) {
      startupError = workspaceErrorOf(error)
      logger?.warn?.(`rmb-workspace: 工作台 host 未就绪：${startupError.message}`)
    }
    if (workspaceError === null) {
      try {
        workspaceTarget = await resolveWorkspaceTarget(ctx, workspaceConfig.path, logger)
      } catch (error) {
        workspaceError = workspaceErrorOf(error)
        logger?.warn?.(`rmb-workspace: 工作区不可用：${workspaceError.message}`)
      }
    }
  })()

  /**
   * 取会话落点；工作区没配好就抛错——宁可拒绝建会话，也不让会话悄悄落在仓库根上。
   * @returns {{ path: string, workspaceId: string | null }}
   */
  function requireWorkspace() {
    if (workspaceError !== null) throw workspaceError
    if (workspaceTarget === null) throw new WorkspaceError(503, 'workspace-not-ready', '工作区还没解析好，稍后再试')
    return workspaceTarget
  }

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
    if (head === 'invoices') {
      // /invoices（GET 票据板 / POST 收票）| /invoices/<id>/recheck（纠正后重验）
      const segments = rest.split('/')
      if (segments.length === 1) {
        if (method === 'GET') return invoicesRoute(req, res)
        if (method === 'POST') return receiveInvoiceRoute(req, res)
        return methodNotAllowed(res, 'GET, POST')
      }
      if (segments.length === 2 && segments[1] === 'import') {
        // /invoices/import?file=…（GET 试算）| /invoices/import（POST 整批入库）
        if (method === 'GET') return invoiceImportPreviewRoute(req, res)
        if (method === 'POST') return invoiceImportRoute(req, res)
        return methodNotAllowed(res, 'GET, POST')
      }
      if (segments.length === 3 && /^\d+$/.test(segments[1]) && segments[2] === 'recheck') {
        if (method !== 'POST') return methodNotAllowed(res, 'POST')
        return recheckInvoiceRoute(req, res, Number(segments[1]))
      }
    }
    if (head === 'entries') {
      // /entries（GET 本单消费 / POST 登记消费）：对象由会话绑定任务决定
      if ((tail ?? '') !== '') {
        // 不在清单里的路径走下面的统一 404：消费的改与作废还没有工作台面
      } else if (method === 'GET') {
        return entriesRoute(req, res)
      } else if (method === 'POST') {
        return createEntryRoute(req, res)
      } else {
        return methodNotAllowed(res, 'GET, POST')
      }
    }
    if (head === 'statements') {
      // /statements?file=…（GET 试算）| /statements/import（POST 整批入库，会话内确认）
      if ((tail ?? '') === '') {
        if (method !== 'GET') return methodNotAllowed(res, 'GET')
        return statementsPreviewRoute(req, res)
      }
      if (tail === 'import') {
        if (method !== 'POST') return methodNotAllowed(res, 'POST')
        return statementsImportRoute(req, res)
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
        '／invoices（GET 票据板、POST 收票）／invoices/<id>/recheck／invoices/import（GET 试算、POST 整批入库）' +
        '／entries（GET/POST，按绑定任务）' +
        '／statements（GET 试算）／statements/import（POST 整批入库）' +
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
      workspace: {
        configured: workspaceConfig.configured && workspaceError === null,
        path: workspaceConfig.path,
        workspaceId: workspaceTarget?.workspaceId ?? null,
        error: workspaceError === null ? null : { code: workspaceError.code, message: workspaceError.message },
      },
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
      const target = requireWorkspace()
      const detail = await loadTaskDetail({ taskId, client: agentClient() })
      const ensured = await coordinator.ensure({
        namespace: config.namespace,
        accountId: identity.accountId,
        task: detail.task,
        workspace: target.path,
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
          workspaceChanged: ensured.workspaceChanged,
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
      const target = requireWorkspace()
      const detail = await loadTaskDetail({ taskId, client: agentClient() })
      const attached = await coordinator.attach({
        namespace: config.namespace,
        accountId: identity.accountId,
        task: detail.task,
        sessionId,
        workspace: target.path,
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
        // 员工自己点的落锤：浏览器已从返回值拿到新事实；若任务已办结离开清单，
        // 再按通知读详情只会对着已消失的任务拿 404。
        origin: 'workbench',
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
      '要改这份草稿就用 rmb_ui_application_edit 打开表单或推填表建议；不要自行保存或提交。',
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
   * `GET /invoices`：票据板（本人票据 + 公司抬头默认值）。
   *
   * 票据池读不到（无 fileDirect 权限）时如实报错，不冒充空清单；公司抬头读不到
   * 只影响默认值，不挡票据板本身。
   */
  async function invoicesRoute(req, res) {
    return guarded(req, res, async () => {
      const list = await writes.invoices()
      let company = null
      try {
        company = await writes.company()
      } catch {
        company = null
      }
      return {
        body: {
          ok: true,
          asOf: typeof list?.asOf === 'string' ? list.asOf : null,
          items: Array.isArray(list?.items) ? list.items : [],
          company,
        },
      }
    })
  }

  /** `POST /invoices`：收票（验真并判定准入）；字段按收票表单白名单清洗。 */
  async function receiveInvoiceRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const invoice = await writes.receiveInvoice(invoiceInputOf(cleanMaterial('invoice', body)))
      return { body: { ok: true, invoice } }
    })
  }

  /** `POST /invoices/<id>/recheck`：纠正票面后重验（只对被拒票据有意义）。 */
  async function recheckInvoiceRoute(req, res, invoiceId) {
    return guarded(req, res, async () => {
      if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
        throw new WorkspaceError(400, 'bad-invoice-id', '票据 id 必须是正整数')
      }
      const body = await readJsonBody(req)
      const invoice = await writes.recheckInvoice(invoiceId, invoiceInputOf(cleanMaterial('invoice', body)))
      return { body: { ok: true, invoice } }
    })
  }

  /**
   * `GET /entries?sessionId=…`：本单已登记的消费（只读）。
   *
   * 消费必须属于一张报销单；单据由会话绑定任务决定，浏览器给不了 filingId。
   */
  async function entriesRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const sessionId = sessionIdOf(new URL(String(req.url), 'http://localhost').searchParams.get('sessionId'))
      const target = await requireEntryTarget(identity, sessionId)
      const entries = entriesOf(await writes.entries(), target.orderId)
      return { body: { ok: true, taskId: target.taskId, orderId: target.orderId, entries } }
    })
  }

  /** `POST /entries`：在绑定的草稿报销单里登记一笔消费。 */
  async function createEntryRoute(req, res) {
    return guarded(req, res, async ({ identity }) => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const target = await requireEntryTarget(identity, sessionId)
      const entry = await writes.createEntry(target.orderId, entryInputOf(cleanMaterial('expenseEntry', body)))
      publish({
        kind: 'task-changed',
        taskId: target.taskId,
        action: 'createEntry',
        objectType: target.objectType,
        objectId: target.orderId,
        origin: 'workbench',
      })
      return { body: { ok: true, entry } }
    })
  }

  /**
   * `GET /statements?file=…`：读取工作区里的流水文件，交服务端试算分类（只读、不建批次）。
   * 解析归服务端：host 只负责按路径取原件，不把行整理成「事实」。
   */
  async function statementsPreviewRoute(req, res) {
    return guarded(req, res, async () => {
      const input = new URL(String(req.url), 'http://localhost').searchParams.get('file')
      const file = workspaceFileOf(input)
      const preview = await writes.previewStatements({ fileName: file.fileName, bytes: file.bytes })
      return { body: { ok: true, file: { relative: file.relative, size: file.size }, preview } }
    })
  }

  /**
   * `POST /statements/import {sessionId, file, confirmationId?}`：整批导入工作区里的流水文件。
   *
   * 首次调用返回服务端的待确认摘要（不执行）；员工确认后带 `confirmationId` 重试。
   * 文件每次都由 host 从工作区重读——确认凭据绑定文件字节，换了文件后端会作废。
   */
  async function statementsImportRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const confirmationId =
        typeof body.confirmationId === 'string' ? body.confirmationId.trim() : undefined
      const file = workspaceFileOf(body.file)
      const done = await writes.importStatements(
        { fileName: file.fileName, bytes: file.bytes },
        { sessionId, confirmationId },
      )
      if (done.ok === false) {
        return { body: { ok: true, needConfirmation: true, confirmation: done.confirmation } }
      }
      return { body: { ok: true, batch: done.batch } }
    })
  }

  /**
   * `GET /invoices/import?file=…`：读取工作区里的发票记录文件，交服务端试算分类（只读、不建批次）。
   */
  async function invoiceImportPreviewRoute(req, res) {
    return guarded(req, res, async () => {
      const input = new URL(String(req.url), 'http://localhost').searchParams.get('file')
      const file = workspaceFileOf(input)
      const preview = await writes.previewInvoices({ fileName: file.fileName, bytes: file.bytes })
      return { body: { ok: true, file: { relative: file.relative, size: file.size }, preview } }
    })
  }

  /**
   * `POST /invoices/import {sessionId, file, confirmationId?}`：整批导入工作区里的发票记录文件。
   *
   * 首次调用返回服务端的待确认摘要（不执行）；员工确认后带 `confirmationId` 重试。
   * 文件每次都由 host 从工作区重读——确认凭据绑定文件字节，换了文件后端会作废。
   */
  async function invoiceImportRoute(req, res) {
    return guarded(req, res, async () => {
      const body = await readJsonBody(req)
      const sessionId = sessionIdOf(body.sessionId)
      const confirmationId =
        typeof body.confirmationId === 'string' ? body.confirmationId.trim() : undefined
      const file = workspaceFileOf(body.file)
      const done = await writes.importInvoices(
        { fileName: file.fileName, bytes: file.bytes },
        { sessionId, confirmationId },
      )
      if (done.ok === false) {
        return { body: { ok: true, needConfirmation: true, confirmation: done.confirmation } }
      }
      return { body: { ok: true, batch: done.batch } }
    })
  }

  /** 工作区里的原件：路径边界与大小上限都走文档读取那一套（只读、不猜）。 */
  function workspaceFileOf(input) {
    const target = requireWorkspace()
    const resolved = resolveWorkspaceFile(target.path, input)
    return {
      fileName: path.basename(resolved.absolute),
      relative: resolved.relative,
      size: resolved.size,
      bytes: readFileSync(resolved.absolute),
    }
  }

  /**
   * 消费登记的对象归属：会话必须绑定一条报销填报任务（直报或备用金），
   * 登记落在它的办理对象（报销单）上。
   * @param {{ accountId: string }} identity
   * @param {string} sessionId
   * @returns {Promise<{ taskId: number, orderId: number, objectType: string }>}
   */
  async function requireEntryTarget(identity, sessionId) {
    const scope = scopeOf(identity.accountId)
    const binding = scope === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) {
      throw new WorkspaceError(
        409,
        'session-not-bound',
        '这条会话没有绑定任务：先在左侧选中报销填报任务，再登记消费',
      )
    }
    let context = taskContext.of(sessionId)
    if (context === undefined || context.objectId === null) {
      const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
      context = contextOf(detail)
      taskContext.remember(sessionId, context)
    }
    if (!ENTRY_TASK_TYPES.includes(context.objectType ?? '') || context.objectId === null) {
      throw new WorkspaceError(
        409,
        'surface-not-applicable',
        `消费只能登记在报销填报任务上；任务 ${binding.taskId} 办理的是「${context.objectType ?? '(读不到)'}」`,
      )
    }
    return { taskId: binding.taskId, orderId: context.objectId, objectType: context.objectType }
  }

  /** 收票/重验表单 → 助手通道请求：日期归一成 ISO 瞬间，币种本期固定人民币。 */
  function invoiceInputOf(material) {
    return {
      invoiceNo: material.invoiceNo,
      invoiceCode: material.invoiceCode ?? null,
      issuedAt: instantOfDate(material.issuedAt, '开票日期'),
      faceAmount: material.faceAmount,
      faceCurrency: 'CNY',
      buyerName: material.buyerName,
      buyerTaxpayerNo: material.buyerTaxpayerNo,
    }
  }

  /** 消费登记表单 → 助手通道请求。 */
  function entryInputOf(material) {
    return {
      occurredAt: instantOfDate(material.occurredAt, '发生日期'),
      amount: material.amount,
      scene: material.scene,
      expenseType: material.expenseType,
      paymentMethod: material.paymentMethod,
    }
  }

  /**
   * 表单的 `yyyy-MM-dd` → 助手通道要的 ISO 瞬间，按 UTC 零点理解。
   *
   * 业务上这两个字段都是「日期」而不是时刻；取 UTC 零点能让日历日期在 UTC 与
   * 北京时间两种渲染下都不变。格式不对或日期不存在（如 2026-02-30）就拒绝，
   * 不顺延也不猜——开票日期错了验真对不上，发生日期错了消费会落到错误的期间。
   */
  function instantOfDate(dateText, label) {
    if (typeof dateText !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
      throw new WorkspaceError(400, 'bad-material', `${label}要写成 yyyy-MM-dd`)
    }
    const instant = new Date(`${dateText}T00:00:00Z`)
    if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== dateText) {
      throw new WorkspaceError(400, 'bad-material', `${label}不是有效日期`)
    }
    return instant.toISOString().replace(/\.\d{3}Z$/, '.000+00:00')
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
    // 收票表单：票据板上的收票页（不依赖任务）。
    'invoice-intake',
    // 发票导入：工作区发票记录文件试算与整批入库（不依赖任务）。
    'invoice-import',
    // 流水导入：工作区文件试算与整批入库（不依赖任务）。
    'statement-import',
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
    return requireFormSpec(await objectTypeOfTaskId(binding.taskId, sessionId)).objectType
  }

  /**
   * 会话发起一次工作台导航。
   *
   * 表单去处要先把目标对象类型定下来（`new-application` 用可新建的类型，`edit-application`
   * 用指定或绑定任务的对象类型），预填字段再按那张表单的白名单清洗；没有可编辑表单就拒绝。
   * 只读浏览去处只带登记过的 viewKey 与校验后的参数：页面在重新读取后自行回报 applied。
   *
   * `surface` 只是登记表的标记（`openSurface` 带上它），浏览器按 `target` 切页，不依赖它。
   * @param {string} sessionId 发起导航的会话
   * @param {{ target?: string, taskId?: number, form?: Record<string, string>, page?: number, size?: number, applicationId?: number, surface?: string }} request
   * @returns {Promise<{ target: string, taskId: number|null, objectType: string|null, form: Record<string, string>|null, viewKey: string|null, params: Record<string, number>|null, commandId: string }>}
   */
  async function navigate(sessionId, request = {}) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '导航必须来自一条会话')
    const target = String(request.target ?? '').trim()
    if (!NAVIGATION_TARGETS.has(target)) {
      throw new WorkspaceError(400, 'bad-target', `不认识的工作台去处：${target || '(空)'}`)
    }
    const surface = typeof request.surface === 'string' && request.surface !== '' ? request.surface : undefined
    const commandId = correlationId('nav')
    rememberNavigation(commandId, id)
    const taskIdRaw = Number(request.taskId)
    const taskId = Number.isSafeInteger(taskIdRaw) && taskIdRaw > 0 ? taskIdRaw : null
    if (target === 'open-task' && taskId === null) {
      throw new WorkspaceError(400, 'bad-task-id', '打开任务需要 taskId')
    }
    if (target === 'open-task') {
      const params = null
      publish({ kind: 'navigate', sessionId: id, surface, target, taskId, objectType: null, form: null, viewKey: null, params, commandId })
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
      publish({ kind: 'navigate', sessionId: id, surface, target, taskId: null, objectType: null, form: null, viewKey, params, commandId })
      return { target, taskId: null, objectType: null, form: null, viewKey, params, commandId }
    }
    if (target === 'invoice-intake') {
      // 收票不依赖任务：对象类型固定是 invoice，预填同样过表单白名单
      const objectType = requireFormSpec('invoice').objectType
      const fields = cleanFields(objectType, request.form)
      const form = Object.keys(fields).length === 0 ? null : fields
      const params = null
      publish({ kind: 'navigate', sessionId: id, surface, target, taskId: null, objectType, form, viewKey: null, params, commandId })
      return { target, taskId: null, objectType, form, viewKey: null, params, commandId }
    }
    if (target === 'invoice-import' || target === 'statement-import') {
      // 导入页不依赖任务：页面只收一个工作区文件路径作预填，解析与校验在试算路由
      const raw = request.form?.file
      if (raw !== undefined && typeof raw !== 'string') {
        throw new WorkspaceError(400, 'bad-file', '导入文件路径必须是字符串')
      }
      const file = typeof raw === 'string' ? raw.trim() : ''
      if (file.length > 512 || file.includes('\0')) {
        throw new WorkspaceError(400, 'bad-file', '导入文件路径不合法')
      }
      const form = file === '' ? null : { file }
      const params = null
      publish({ kind: 'navigate', sessionId: id, surface, target, taskId: null, objectType: null, form, viewKey: null, params, commandId })
      return { target, taskId: null, objectType: null, form, viewKey: null, params, commandId }
    }
    const objectType = target === 'new-application' ? creatableType() : await editableTypeOf(id, taskId)
    const fields = cleanFields(objectType, request.form)
    const form = Object.keys(fields).length === 0 ? null : fields
    publish({ kind: 'navigate', sessionId: id, surface, target, taskId, objectType, form, viewKey: null, params: null, commandId })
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
   * 这个面只适用于登记的对象类型；`objectTypes` 为空表示不限。
   * 有 `taskTypes` 时按任务对象类型核对（消费登记的表单对象是 `expenseEntry`，
   * 但只能挂在报销填报任务上）。
   * @param {import('./surfaces.mjs').Surface} surface
   * @param {string|null} objectType
   * @returns {string|null}
   */
  function requireSurfaceType(surface, objectType) {
    const types = surface.taskTypes ?? surface.objectTypes
    if (types.length === 0) return objectType
    if (objectType === null || !types.includes(objectType)) {
      throw new WorkspaceError(
        409,
        'surface-not-applicable',
        `「${surface.title}」只适用于 ${types.join(' / ')}；` +
          `当前这条任务办理的是「${objectType ?? '(读不到)'}」`,
      )
    }
    return objectType
  }

  /**
   * 打开某个界面要用的 taskId：给了就按给的（非法值直接拒，不静默回落到绑定任务），否则按会话绑定。
   * @param {string} sessionId
   * @param {{ taskId?: number }} params
   * @returns {number}
   */
  function taskIdForSurface(sessionId, params) {
    const raw = params.taskId
    if (raw !== undefined && raw !== null) {
      const taskId = Number(raw)
      if (!Number.isSafeInteger(taskId) || taskId <= 0) {
        throw new WorkspaceError(400, 'bad-task-id', `taskId 必须是正整数：${String(raw)}`)
      }
      return taskId
    }
    const scope = scopeOf()
    const binding = scope === null || coordinator === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) {
      throw new WorkspaceError(
        409,
        'session-not-bound',
        '这条会话没有绑定任务：先让员工在左侧选中任务，或给出 taskId',
      )
    }
    return binding.taskId
  }

  /**
   * 某条任务的对象类型；**只有会话绑定的那条才顺手记回上下文**。
   *
   * 记错上下文会让 `targetAllowed` 拿别的任务的对象当成本会话的办理对象，所以按 taskId
   * 打开别的任务时只读一次、不写回。
   * @param {number} taskId
   * @param {string} sessionId
   * @returns {Promise<string|null>}
   */
  async function objectTypeOfTaskId(taskId, sessionId) {
    const scope = scopeOf()
    const binding = scope === null || coordinator === null ? undefined : coordinator.lookupSession(sessionId, scope)
    const bound = binding !== undefined && binding.taskId === taskId
    if (bound) {
      const context = taskContext.of(sessionId)
      if (context !== undefined && context.objectType !== null) return context.objectType
    }
    const detail = await loadTaskDetail({ taskId, client: agentClient() })
    if (bound) taskContext.remember(sessionId, contextOf(detail))
    return detail.objectType
  }

  /**
   * 界面参数：模型给的是 JSON，这里只取登记里出现过的几个键；形状与取值由各处自己校验。
   * @param {{ params?: Record<string, unknown> }} request
   * @returns {{ taskId?: number, page?: number, size?: number, applicationId?: number, file?: unknown }}
   */
  function surfaceParamsOf(request) {
    const raw = request.params !== null && typeof request.params === 'object' ? request.params : {}
    return /** @type {{ taskId?: number, page?: number, size?: number, applicationId?: number, file?: unknown }} */ ({ ...raw })
  }

  /**
   * 助手把任务转给 UI：按登记的界面打开工作台的那一面。
   *
   * 只做导航：**不带草稿、不发业务写**。可达条件按登记核对（这个面适用的对象类型、
   * 任务 id 的形状）；表单去处仍由 `navigate` 决定目标类型与字段白名单。
   * @param {string} sessionId 发起会话
   * @param {{ surface?: string, params?: Record<string, unknown> }} [request]
   * @returns {Promise<{ surface: string, target: string, taskId: number|null, objectType: string|null, form: Record<string, string>|null, viewKey: string|null, params: Record<string, number>|null, commandId: string }>}
   */
  async function openSurface(sessionId, request = {}) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '打开界面必须来自一条会话')
    const surface = surfaceOf(request.surface)
    const params = surfaceParamsOf(request)
    if (surface.target === 'open-task') {
      const taskId = taskIdForSurface(id, params)
      if (surface.objectTypes.length > 0) requireSurfaceType(surface, await objectTypeOfTaskId(taskId, id))
      return { surface: surface.id, ...(await navigate(id, { target: 'open-task', taskId, surface: surface.id })) }
    }
    if (surface.target === 'applications') {
      return {
        surface: surface.id,
        ...(await navigate(id, { target: 'applications', page: params.page, size: params.size, surface: surface.id })),
      }
    }
    if (surface.target === 'application') {
      return {
        surface: surface.id,
        ...(await navigate(id, { target: 'application', applicationId: params.applicationId, surface: surface.id })),
      }
    }
    if (surface.target === 'invoice-intake') {
      requireSurfaceType(surface, requireFormSpec('invoice').objectType)
      return { surface: surface.id, ...(await navigate(id, { target: 'invoice-intake', surface: surface.id })) }
    }
    if (surface.target === 'invoice-import' || surface.target === 'statement-import') {
      // 导入页不依赖任务：文件路径只是页面预填，真正的路径校验在试算路由里
      const file = typeof params.file === 'string' ? params.file.trim() : ''
      return {
        surface: surface.id,
        ...(await navigate(id, {
          target: surface.target,
          surface: surface.id,
          form: file === '' ? undefined : { file },
        })),
      }
    }
    if (surface.target === 'new-application') {
      requireSurfaceType(surface, creatableType())
      return { surface: surface.id, ...(await navigate(id, { target: 'new-application', surface: surface.id })) }
    }
    const taskId = params.taskId === undefined || params.taskId === null ? null : taskIdForSurface(id, params)
    requireSurfaceType(surface, await editableTypeOf(id, taskId))
    return { surface: surface.id, ...(await navigate(id, { target: 'edit-application', taskId: taskId ?? undefined, surface: surface.id })) }
  }

  /**
   * 助手把已知内容作为草稿推给界面（P4.3 草稿提案 / 办理建议）。
   *
   * 形状由登记派生：表单面只收白名单里的字段，办理面只收登记过的动作（以及该动作要的
   * 意见 / 流水）。**零业务写**：草稿只推给浏览器展示，采用与否由人点；落锤永远由人按。
   * @param {string} sessionId 提案所属会话（来自 agent.session.id）
   * @param {{ surface?: string, params?: Record<string, unknown>, draft?: unknown }} [request]
   * @returns {Promise<{ proposalId: string, surface: string, objectType?: string, fields?: Record<string, string>, taskId?: number, action?: string, label?: string, comment?: string, statementIds?: number[]|null }>}
   */
  async function proposeSurface(sessionId, request = {}) {
    const id = String(sessionId ?? '')
    if (id === '') throw new WorkspaceError(400, 'no-session', '草稿必须属于一条会话')
    const surface = surfaceOf(request.surface)
    const shape = draftShapeOf(surface)
    if (shape.fields === null && shape.actions.length === 0) {
      throw new WorkspaceError(400, 'no-draft', `「${surface.title}」不收草稿：只能打开`)
    }
    const draft = request.draft
    if (draft === null || typeof draft !== 'object' || Array.isArray(draft)) {
      throw new WorkspaceError(400, 'bad-draft', '草稿必须是一个对象')
    }
    return shape.fields === null
      ? proposeAction(id, surface, shape.actions, /** @type {Record<string, unknown>} */ (draft), surfaceParamsOf(request))
      : proposeFields(id, surface, /** @type {Record<string, unknown>} */ (draft))
  }

  /**
   * 表单面的填表建议：只收目标表单白名单里的字段，其余一律丢弃。
   * @param {string} id 会话
   * @param {import('./surfaces.mjs').Surface} surface
   * @param {Record<string, unknown>} draft
   * @returns {Promise<{ proposalId: string, surface: string, objectType: string, fields: Record<string, string> }>}
   */
  async function proposeFields(id, surface, draft) {
    const declared = surface.objectTypes.find((type) => formSpecOf(type) !== null) ?? null
    let objectType
    if (surface.target === 'invoice-intake') {
      // 收票不挂在任务上：目标类型就是登记的表单对象
      objectType = requireSurfaceType(surface, declared)
    } else if (surface.target === 'open-task') {
      // 挂在任务上的表单面（消费登记）：会话必须先绑定一条这类任务
      const bound = await objectTypeOfBoundTask(id)
      if (bound === null) {
        throw new WorkspaceError(
          409,
          'session-not-bound',
          '这条会话没有绑定任务：先让员工在左侧选中报销填报任务，再推草稿',
        )
      }
      requireSurfaceType(surface, bound)
      objectType = declared
    } else {
      objectType = requireSurfaceType(surface, (await objectTypeOfBoundTask(id)) ?? creatableType())
    }
    const clean = cleanFields(objectType ?? '', draft)
    if (Object.keys(clean).length === 0) {
      const labels = requireFormSpec(objectType).fields.map((field) => field.label).join('、')
      throw new WorkspaceError(400, 'empty-proposal', `提案至少要给出${labels}中的一项`)
    }
    const proposalId = correlationId('proposal')
    proposals.set(id, { proposalId, objectType, fields: clean, at: new Date().toISOString() })
    publish({ kind: 'draft-proposal', sessionId: id, surface: surface.id, proposalId, objectType, fields: clean })
    return { proposalId, surface: surface.id, objectType, fields: clean }
  }

  /**
   * 会话绑定任务的对象类型；没绑任务返回 null（不读后端）。
   * @param {string} sessionId
   * @returns {Promise<string|null>}
   */
  async function objectTypeOfBoundTask(sessionId) {
    const scope = scopeOf()
    const binding = scope === null || coordinator === null ? undefined : coordinator.lookupSession(sessionId, scope)
    if (binding === undefined) return null
    return objectTypeOfTaskId(binding.taskId, sessionId)
  }

  /**
   * 办理面的建议：要办哪个动作、意见写什么、人工匹配建议勾哪几笔。
   *
   * 与填表建议同档：只推给浏览器展示，**零业务写**——员工点「展开办理」后界面才把意见
   * 填进办理框，服务端摘要与落锤仍由他自己按。动作必须是服务端**此刻**给这条任务的，
   * 会话必须绑着这条任务：模型给不了任务 id，也推不到别的任务上。
   * @param {string} id 会话
   * @param {import('./surfaces.mjs').Surface} surface
   * @param {import('./surfaces.mjs').SurfaceAction[]} declarations 这个面登记过的动作
   * @param {Record<string, unknown>} draft
   * @param {{ taskId?: number }} params
   * @returns {Promise<{ proposalId: string, surface: string, taskId: number, action: string, label: string, comment: string, statementIds: number[]|null }>}
   */
  async function proposeAction(id, surface, declarations, draft, params) {
    const action = typeof draft.action === 'string' ? draft.action.trim() : ''
    const declared = declarations.find((item) => item.action === action)
    if (declared === undefined) {
      throw new WorkspaceError(
        400,
        'unsupported-action',
        `「${surface.title}」不收「${action || '(空)'}」这个动作：${declarations.map((item) => item.action).join('、')}`,
      )
    }
    const text = typeof draft.text === 'string' ? draft.text.trim() : ''
    if (declared.text !== undefined && text === '') {
      throw new WorkspaceError(400, 'no-text', `「${action}」要给出${declared.text}原文`)
    }
    if (declared.text === undefined && text !== '') {
      throw new WorkspaceError(
        400,
        'unexpected-text',
        `「${action}」不收文字：这段文字不会进业务记录，别给`,
      )
    }
    const statementIds = declared.statementIds === true ? statementIdsOf(draft.statementIds) : null
    if (statementIds === null && draft.statementIds !== undefined && draft.statementIds !== null) {
      throw new WorkspaceError(400, 'unexpected-statements', `「${action}」不带流水：只有人工匹配才选流水`)
    }

    await ready
    const scope = scopeOf()
    const binding = scope === null || coordinator === null ? undefined : coordinator.lookupSession(id, scope)
    if (binding === undefined) {
      throw new WorkspaceError(
        409,
        'session-not-bound',
        '这条会话没有绑定任务：先让员工在左侧选中任务，再给办理建议',
      )
    }
    const asked = params.taskId
    if (asked !== undefined && asked !== null && Number(asked) !== binding.taskId) {
      throw new WorkspaceError(
        409,
        'proposal-task-mismatch',
        `建议只能推给会话绑定的任务 ${binding.taskId}，推不到任务 ${String(asked)}`,
      )
    }
    const detail = await loadTaskDetail({ taskId: binding.taskId, client: agentClient() })
    if (detail.blockedReason) throw new WorkspaceError(409, 'task-blocked', detail.blockedReason)
    requireSurfaceType(surface, detail.objectType)
    const offered = actionsOf(detail.detail).find((item) => item.action === action)
    if (offered === undefined) {
      throw new WorkspaceError(
        409,
        'action-not-offered',
        `服务端此刻没有给这条任务「${action}」这个动作：可能已被办理或状态已变`,
      )
    }
    const label = typeof offered.label === 'string' && offered.label !== '' ? offered.label : action
    const proposalId = correlationId('action')
    publish({
      kind: 'action-proposal',
      sessionId: id,
      surface: surface.id,
      proposalId,
      taskId: binding.taskId,
      action,
      label,
      comment: text,
      ...(statementIds === null ? {} : { statementIds }),
    })
    return { proposalId, surface: surface.id, taskId: binding.taskId, action, label, comment: text, statementIds }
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
    proposeSurface,
    settleProposal,
    openSurface,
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
 * 把配置的工作区目录落成会话落点。
 *
 * 有工作区注册表时按 canonical 路径复用或新建一个 DSH 工作区，会话用 `workspaceId` 创建
 * （会话归属该工作区）；没有注册表（组合里没装 dsh-workspace）时退到 `cwd`——目录相同，
 * 只是不归属任何工作区。两种情况会话的 cwd 都是这个目录，@ 候选与文件工具因此一致。
 * @param {Record<string, any>} ctx
 * @param {string} workspacePath 已 canonical 的工作区目录
 * @param {{ warn: (message: string) => void, info?: (message: string) => void }|undefined} logger
 * @returns {Promise<{ path: string, workspaceId: string | null }>}
 */
async function resolveWorkspaceTarget(ctx, workspacePath, logger) {
  const registry = optionalService(ctx, 'workspaceRegistry')
  if (registry === undefined || typeof registry.resolveByPath !== 'function' || typeof registry.create !== 'function') {
    logger?.info?.(`rmb-workspace: 组合里没有工作区注册表，会话按 cwd 落在 ${workspacePath}`)
    return { path: workspacePath, workspaceId: null }
  }
  let entity = await registry.resolveByPath(workspacePath)
  if (entity === undefined) {
    entity = await registry.create(workspacePath, path.basename(workspacePath))
    logger?.info?.(`rmb-workspace: 已登记工作区 ${entity.path}（${entity.id}）`)
  }
  return { path: entity.path ?? workspacePath, workspaceId: entity.id ?? null }
}

/**
 * 取一个可能没有声明的服务。
 *
 * cordis 的 ctx 是代理：访问未 inject 的服务属性会直接抛
 * `cannot get property "x" without inject`，所以不能对可选服务用 `ctx.x`／`Reflect.get`；
 * `ctx.get(name)` 在服务缺席时返回 undefined（严格模式只过滤未激活的提供者）。
 * 测试里的 ctx 是普通对象，没有 `get`，退到属性访问。
 * @param {Record<string, any>} ctx
 * @param {string} name
 * @returns {any}
 */
function optionalService(ctx, name) {
  if (typeof ctx?.get === 'function') return ctx.get(name)
  return ctx?.[name]
}

/**
 * 建一个任务会话，并用任务名命名。
 *
 * 会话由 host 创建（`sessionController.create`）而不是浏览器：ensure 才能在一次
 * 串行临界区里完成「查绑定 → 建会话 → 写绑定」，并发选择同一任务只建一个会话。
 * 命名失败不回滚会话——名字是给人认的，绑定才是事实。
 * @param {Record<string, any>} ctx
 * @param {{ title: string, taskId: number, target: { path: string, workspaceId: string | null } }} context
 * @param {{ warn: (message: string) => void }|undefined} logger
 * @returns {Promise<string>}
 */
async function createTaskSession(ctx, context, logger) {
  const controller = Reflect.get(ctx, 'sessionController')
  if (controller === undefined || typeof controller.create !== 'function') {
    throw new WorkspaceError(503, 'no-session-controller', '没有 sessionController 服务：无法创建任务会话')
  }
  // workspaceId 与 cwd 互斥（session.create 拒绝同时给）：有工作区归属就用它，否则只给目录
  const request = context.target.workspaceId === null
    ? { cwd: context.target.path }
    : { workspaceId: context.target.workspaceId }
  let created
  try {
    created = await controller.create(request)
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
