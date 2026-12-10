/**
 * 工作台 host↔client 的线契约（纯数据，不依赖 DSH 运行时）。
 *
 * 这里只有三件事：路由路径、任务的归一化形状、绑定键与任务指纹。
 * 为什么不走 Typert Remote：目标安装 `0.2.0-rc.2` 只带 loader／registry／gateway，
 * 生成 `/remote` 产物的 generator 是官方 monorepo 的构建期工具，不在安装里；
 * 本仓库也没有 tsdown 构建链。因此 P2 先用 webserver 具名路由 + connection 栅栏
 * 打通同一份契约，客户端只认 JSON（见 design/agent-driven/workspace-plan.md §9）。
 *
 * 客户端侧对应 `src/client/api.ts`，两侧形状必须一致：host 在边界上校验，
 * client 在收到后校验；任何一侧漂移都会在真实组合里立刻报出来，而不是静默错读。
 */

/** 工作台路由前缀。注册为 prefix 路由，只服务 `/rmb/workspace/...`。 */
export const PREFIX = '/rmb/workspace'

/** 一次性列出的路由表；客户端 `src/client/api.ts` 自己拼同样的路径。 */
export const ROUTES = {
  status: `${PREFIX}/status`,
  tasks: `${PREFIX}/tasks`,
  select: `${PREFIX}/select`,
  bind: `${PREFIX}/bind`,
  bindings: `${PREFIX}/bindings`,
  /** 写操作成功后推给浏览器的变化通知（SSE）。 */
  events: `${PREFIX}/events`,
}

/**
 * 工作台自己的错误：带 HTTP 状态与稳定的 code。
 *
 * 后端错误（AgentApiError）在路由层转换成这个形状，客户端只按 code 分支；
 * message 是给人看的中文说明，不参与判断。
 */
export class WorkspaceError extends Error {
  /**
   * @param {number} status HTTP 状态码
   * @param {string} code 稳定错误码
   * @param {string} message 说明
   * @param {unknown} [data] 附加上下文（不回显令牌）
   */
  constructor(status, code, message, data) {
    super(message)
    this.status = status
    this.code = code
    this.data = data ?? null
  }
}

/** 后端任务壳的归一化形状（Facts.TaskItem 的 JSON 投影）。 */
/**
 * @typedef {object} WireTask
 * @property {number} taskId
 * @property {string} taskType
 * @property {string} taskName
 * @property {string|null} description
 * @property {string|null} status
 * @property {string|null} since 任务生成时间；绑定指纹的一部分
 * @property {string|null} sourceKind
 * @property {string|null} targetType
 * @property {number|null} targetId
 * @property {string|null} declaration
 */

/** 后端详情入口的归一化形状（Facts.TaskDetail 的 JSON 投影）。 */
/**
 * @typedef {object} WireTaskDetail
 * @property {string} asOf
 * @property {WireTask} task
 * @property {string|null} objectType
 * @property {number|null} objectId
 * @property {unknown} detail 业务事实，按 objectType 变化；本阶段原样透传给客户端显示
 * @property {string|null} blockedReason 读不到或办不了时说明卡在哪一步
 */

/** 一条任务的会话绑定；键由 serverNamespace／accountId／taskId 三元组决定。 */
/**
 * @typedef {object} BindingRecord
 * @property {string} serverNamespace 后端命名空间（来自 RMB_AGENT_BASE）
 * @property {string} accountId 令牌代表的账号（host 核实，不信浏览器）
 * @property {number} taskId 任务主键
 * @property {string} fingerprint 任务指纹：类型＋目标＋生成时间
 * @property {string} label 会话标题（取任务名）
 * @property {string} defaultSessionId 本任务默认会话
 * @property {BindingSession[]} sessions 本任务下的全部会话（默认会话在其中）
 * @property {string|null} supersededFingerprint 被替换掉的旧指纹（任务主键复用后重建时留痕）
 * @property {string} [workspace] 会话所在的工作区根；旧记录没有这个字段，按「工作区未知」处理
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @typedef {object} BindingSession
 * @property {string} sessionId
 * @property {'ensure'|'new'|'workspace'} origin ensure 是第一会话，new 是用户主动新建，workspace 是工作区换了之后补建的默认会话
 * @property {string} createdAt
 */

const MAX_ID = 128
const ID_RE = /^[A-Za-z0-9_-]+$/

/**
 * 校验一个任务 id（路径参数或请求体）。
 * @param {unknown} value 原始输入
 * @returns {number} 正规化后的正整数任务 id
 */
export function taskIdOf(value) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!/^\d{1,18}$/.test(text)) {
    throw new WorkspaceError(400, 'bad-task-id', `任务 id 必须是正整数：${String(value)}`)
  }
  const id = Number(text)
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new WorkspaceError(400, 'bad-task-id', `任务 id 超出范围：${String(value)}`)
  }
  return id
}

/**
 * 校验一个会话 id（来自客户端浏览器上下文）。
 * @param {unknown} value 原始输入
 * @returns {string} 会话 id
 */
export function sessionIdOf(value) {
  if (typeof value !== 'string') throw new WorkspaceError(400, 'bad-session-id', '会话 id 必须是字符串')
  const id = value.trim()
  if (id === '' || id.length > MAX_ID || !ID_RE.test(id)) {
    throw new WorkspaceError(400, 'bad-session-id', '会话 id 形状不合法')
  }
  return id
}

/**
 * 把一个原始后端任务对象归一化；缺 taskId／taskType／taskName 视为契约破坏。
 * @param {unknown} raw 后端返回的任务对象
 * @returns {WireTask}
 */
export function taskOf(raw) {
  if (raw === null || typeof raw !== 'object') {
    throw new WorkspaceError(502, 'backend-contract', '任务清单里有非对象条目')
  }
  const item = /** @type {Record<string, unknown>} */ (raw)
  const taskId = typeof item.taskId === 'number' ? item.taskId : Number(item.taskId)
  if (!Number.isSafeInteger(taskId) || taskId <= 0) {
    throw new WorkspaceError(502, 'backend-contract', `任务缺少合法 taskId：${JSON.stringify(item.taskId)}`)
  }
  const taskType = typeof item.taskType === 'string' ? item.taskType : ''
  const taskName = typeof item.taskName === 'string' ? item.taskName : ''
  if (taskType === '') throw new WorkspaceError(502, 'backend-contract', `任务 ${taskId} 缺少 taskType`)
  return {
    taskId,
    taskType,
    taskName,
    description: textOrNull(item.description),
    status: textOrNull(item.status),
    since: textOrNull(item.since),
    sourceKind: textOrNull(item.sourceKind),
    targetType: textOrNull(item.targetType),
    targetId: numberOrNull(item.targetId),
    declaration: textOrNull(item.declaration),
  }
}

/**
 * 归一化详情响应；detail 保持后端原样（按 objectType 变化，本阶段不透析业务字段）。
 * @param {unknown} raw 后端 TaskDetail
 * @returns {WireTaskDetail}
 */
export function taskDetailOf(raw) {
  if (raw === null || typeof raw !== 'object') {
    throw new WorkspaceError(502, 'backend-contract', '任务详情不是对象')
  }
  const item = /** @type {Record<string, unknown>} */ (raw)
  const task = taskOf(item.task)
  return {
    asOf: textOrNull(item.asOf) ?? '',
    task,
    objectType: textOrNull(item.objectType),
    objectId: numberOrNull(item.objectId),
    detail: item.detail ?? null,
    blockedReason: textOrNull(item.blockedReason),
  }
}

function textOrNull(value) {
  if (typeof value !== 'string') return null
  return value === '' ? null : value
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(n) ? n : null
}

/**
 * 任务指纹：类型＋目标＋生成时间（＋Case 声明名）。
 *
 * 为什么需要：`taskId` 是自增主键，换库或重置种子后同一个 id 会指向另一件事。
 * 只按三元组命中的旧绑定会把旧会话静默绑到新任务上；指纹不符即视为失效，
 * 由 ensure 重建会话（见 workspace-plan.md §3.1）。
 * @param {WireTask} task 任务壳
 * @returns {string} 指纹
 */
export function fingerprintOf(task) {
  return [
    task.taskType,
    task.targetType ?? '',
    task.targetId ?? '',
    task.since ?? '',
    task.declaration ?? '',
  ].join('|')
}

/**
 * 绑定键：后端命名空间 + 账号 + 任务 id。
 * @param {string} serverNamespace 后端命名空间
 * @param {string} accountId 账号（工号）
 * @param {number} taskId 任务 id
 * @returns {string} 存储键
 */
export function bindingKeyOf(serverNamespace, accountId, taskId) {
  return `${serverNamespace}\u0000${accountId}\u0000${taskId}`
}

/**
 * 会话标题：任务名，去掉换行并截断到 60 个码点（标题服务会拒绝过长标题）。
 * @param {WireTask} task 任务壳
 * @returns {string} 标题
 */
export function sessionTitleOf(task) {
  const flat = task.taskName.replace(/\s+/g, ' ').trim()
  const chars = [...flat]
  if (chars.length <= 60) return flat === '' ? `任务 ${task.taskId}` : flat
  return `${chars.slice(0, 59).join('')}…`
}

/**
 * 稳定标识：给 requestId 与日志用，不参与业务判断。
 * @param {string} prefix 前缀
 * @returns {string}
 */
export function correlationId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}
