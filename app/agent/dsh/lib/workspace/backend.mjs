/**
 * 工作台 host 侧的后端适配：身份、任务清单、任务详情。
 *
 * 只有一个原则：令牌只留在 host。浏览器永远拿不到 `RMB_AGENT_TOKEN`，
 * 也不直连助手通道；它只和本进程的 `/rmb/workspace/*` 说话。
 *
 * 复用 `../api.mjs` 的现有客户端（同一套 Bearer／x-request-id／multipart 语义），
 * 不另造一条通道，也不在这里推导权限——谁能看什么仍由服务端按令牌判定。
 */
import { AgentApiError, createAgentClient } from '../api.mjs'
import { WorkspaceError, correlationId, taskDetailOf, taskOf } from './contract.mjs'

const DEFAULT_BASE = 'http://127.0.0.1:8082'

/**
 * 后端命名空间：协议＋主机＋端口（去掉尾部斜杠、统一小写）。
 *
 * 绑定按它隔离：同一账号连不同后端（例如本地 8082 与联调 18082）必须是两份绑定，
 * 否则换后端后旧会话会被当成新后端的任务上下文。
 * @param {string} base 后端地址
 * @returns {string}
 */
export function namespaceOf(base) {
  try {
    const url = new URL(base)
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`.toLowerCase()
  } catch {
    return base.replace(/\/+$/, '').toLowerCase()
  }
}

/**
 * 从进程环境读出后端配置。
 *
 * `RMB_AGENT_ACCOUNT` 是可信配置（启动脚本给的身份标注）；它与令牌身份不一致时
 * 一律拒绝，不选其中一个继续——宁可让页面报错，也不把 A 的会话挂到 B 名下。
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ base: string, namespace: string, token: string|null, configuredAccount: string|null }}
 */
export function backendConfigOf(env = process.env) {
  const base = (env.RMB_AGENT_BASE ?? DEFAULT_BASE).trim().replace(/\/+$/, '')
  const token = (env.RMB_AGENT_TOKEN ?? '').trim()
  const configuredAccount = (env.RMB_AGENT_ACCOUNT ?? '').trim()
  return {
    base,
    namespace: namespaceOf(base),
    token: token === '' ? null : token,
    configuredAccount: configuredAccount === '' ? null : configuredAccount,
  }
}

/**
 * 后端错误 → 工作台错误。
 *
 * 只做形状转换：拒绝的原因是服务端给的（401 未认证 / 403 无权限 / 404 不存在），
 * 这里不翻译成「已完成」之类会骗人的结论。
 * @param {unknown} error
 * @returns {WorkspaceError}
 */
export function workspaceErrorOf(error) {
  if (error instanceof WorkspaceError) return error
  if (error instanceof AgentApiError) {
    const message = error.message ?? `助手通道请求失败（${error.status}）`
    if (error.status === 401) {
      const hint = error.code === 'AGENT_TOKEN_REQUIRED' ? '' : '（重新签发令牌并重启 DSH 实例后再试）'
      return new WorkspaceError(401, 'agent-token', `${message}${hint}`, error.data)
    }
    if (error.status === 403) return new WorkspaceError(403, 'forbidden', message, error.data)
    if (error.status === 404) return new WorkspaceError(404, 'not-found', message, error.data)
    if (error.status === 428) return new WorkspaceError(409, 'confirmation-required', message, error.data)
    return new WorkspaceError(502, 'backend-error', message, { status: error.status, code: error.code })
  }
  const cause = /** @type {{ message?: string }} */ (error)
  return new WorkspaceError(502, 'backend-error', String(cause?.message ?? error))
}

/**
 * 读令牌代表的身份，并与可信配置核对。
 * @param {{ client?: ReturnType<typeof createAgentClient>, env?: Record<string, string | undefined> }} [options]
 * @returns {Promise<{ accountId: string, employeeId: string|null, employeeName: string|null, scopes: string[], confirmation: string|null, tokenExpiresAt: string|null, asOf: string }>}
 */
export async function loadIdentity({ client, env } = {}) {
  const config = backendConfigOf(env)
  if (config.token === null) {
    throw new WorkspaceError(401, 'agent-token', 'host 未配置 RMB_AGENT_TOKEN：助手通道的令牌没有交到 host')
  }
  const api = client ?? createAgentClient()
  let me
  try {
    me = await api.me(correlationId('workspace-identity'))
  } catch (error) {
    throw workspaceErrorOf(error)
  }
  const accountId = typeof me?.accountId === 'string' ? me.accountId.trim() : ''
  if (accountId === '') {
    throw new WorkspaceError(502, 'backend-contract', '身份接口没有返回 accountId')
  }
  if (config.configuredAccount !== null && config.configuredAccount !== accountId) {
    throw new WorkspaceError(
      409,
      'identity-mismatch',
      `启动配置的账号（${config.configuredAccount}）与令牌身份（${accountId}）不一致`,
    )
  }
  return {
    accountId,
    employeeId: textOrNull(me.employeeId),
    employeeName: textOrNull(me.employeeName),
    scopes: Array.isArray(me.scopes) ? me.scopes.filter((s) => typeof s === 'string') : [],
    confirmation: textOrNull(me.confirmation),
    tokenExpiresAt: textOrNull(me.tokenExpiresAt),
    asOf: textOrNull(me.asOf) ?? new Date().toISOString(),
  }
}

/**
 * 读本人名下在办任务清单。
 * @param {{ client?: ReturnType<typeof createAgentClient> }} [options]
 * @returns {Promise<{ asOf: string, items: import('./contract.mjs').WireTask[] }>}
 */
export async function loadTasks({ client } = {}) {
  const api = client ?? createAgentClient()
  let raw
  try {
    raw = await api.work(correlationId('workspace-tasks'))
  } catch (error) {
    throw workspaceErrorOf(error)
  }
  const items = Array.isArray(raw?.items) ? raw.items.map(taskOf) : missingItems(raw)
  return { asOf: textOrNull(raw?.asOf) ?? new Date().toISOString(), items }
}

/**
 * 读本人名下备用金申请的一页（只读）。
 *
 * 分页语义与后端一致：page 从 0 开始，不返回总数，只给 hasMore；
 * 回显后端实际使用的 page／size，浏览器不按请求参数自己推。
 * @param {{ page?: number, size?: number, client?: ReturnType<typeof createAgentClient> }} [options]
 * @returns {Promise<{ asOf: string, page: number, size: number, hasMore: boolean, items: unknown[] }>}
 */
export async function loadApplications({ page = 0, size = 20, client } = {}) {
  const api = client ?? createAgentClient()
  let raw
  try {
    raw = await api.applications({ page, size }, correlationId('workspace-applications'))
  } catch (error) {
    throw workspaceErrorOf(error)
  }
  if (!Array.isArray(raw?.items)) {
    throw new WorkspaceError(502, 'backend-contract', '申请列表没有 items 数组')
  }
  return {
    asOf: textOrNull(raw?.asOf) ?? new Date().toISOString(),
    page: Number.isSafeInteger(raw?.page) ? raw.page : page,
    size: Number.isSafeInteger(raw?.size) ? raw.size : size,
    hasMore: raw?.hasMore === true,
    items: raw.items.filter((item) => item !== null && typeof item === 'object'),
  }
}

/**
 * 读本人一笔备用金申请的详情（只读；他人的单据由后端按不存在处理）。
 * @param {{ applicationId: number, client?: ReturnType<typeof createAgentClient> }} options
 * @returns {Promise<{ asOf: string, application: Record<string, unknown> }>}
 */
export async function loadApplication(options) {
  const { applicationId, client } = options ?? {}
  if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
    throw new WorkspaceError(400, 'bad-application-id', '缺少申请 id')
  }
  const api = client ?? createAgentClient()
  let raw
  try {
    raw = await api.application(applicationId, correlationId('workspace-application'))
  } catch (error) {
    throw workspaceErrorOf(error)
  }
  if (raw?.application === null || typeof raw?.application !== 'object') {
    throw new WorkspaceError(502, 'backend-contract', '申请详情没有 application 对象')
  }
  return {
    asOf: textOrNull(raw?.asOf) ?? new Date().toISOString(),
    application: raw.application,
  }
}

/**
 * 读单条任务的详情入口（任务壳 + 业务对象 + 可办动作或阻断原因）。
 * @param {{ taskId: number, client?: ReturnType<typeof createAgentClient> }} options
 * @returns {Promise<import('./contract.mjs').WireTaskDetail>}
 */
export async function loadTaskDetail(options) {
  const { taskId, client } = options ?? {}
  if (typeof taskId !== 'number') throw new WorkspaceError(400, 'bad-task-id', '缺少任务 id')
  const api = client ?? createAgentClient()
  let raw
  try {
    raw = await api.task(String(taskId), correlationId('workspace-detail'))
  } catch (error) {
    throw workspaceErrorOf(error)
  }
  return taskDetailOf(raw)
}

function missingItems(raw) {
  throw new WorkspaceError(
    502,
    'backend-contract',
    `任务清单没有 items 数组：${JSON.stringify(Object.keys(raw ?? {}).slice(0, 6))}`,
  )
}

function textOrNull(value) {
  return typeof value === 'string' && value !== '' ? value : null
}
