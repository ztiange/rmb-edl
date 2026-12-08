/**
 * 工作台 host 面的客户端：只认 JSON，不碰令牌。
 *
 * 契约的对端是 `lib/workspace/routes.mjs`（同仓库、同一个包）。两边形状必须一致，
 * 因此这里除了类型声明，还在运行时做最小形状校验：host 或契约漂移时页面报
 * 「响应形状不符」，而不是把 undefined 渲染成空白。
 */
import type {} from '@deepseek-ai/dsh-api-session-controller/client'

/** 后端任务壳（Facts.TaskItem 的投影）。 */
export interface WireTask {
  taskId: number
  taskType: string
  taskName: string
  description: string | null
  status: string | null
  since: string | null
  sourceKind: string | null
  targetType: string | null
  targetId: number | null
  declaration: string | null
}

/** 任务详情入口；detail 的业务形状随 objectType 变化，本阶段只显示概括。 */
export interface WireTaskDetail {
  asOf: string
  task: WireTask
  objectType: string | null
  objectId: number | null
  detail: unknown
  blockedReason: string | null
}

export interface BindingSession {
  sessionId: string
  origin: 'ensure' | 'new'
  createdAt: string
}

/** 一条任务与会话的绑定；默认会话是 ensure 建的那个。 */
export interface BindingRecord {
  serverNamespace: string
  accountId: string
  taskId: number
  fingerprint: string
  label: string
  defaultSessionId: string
  sessions: BindingSession[]
  supersededFingerprint: string | null
  createdAt: string
  updatedAt: string
}

export interface StatusResponse {
  ok: boolean
  backend: string
  serverNamespace: string
  token: { configured: boolean; expiresAt: string | null; expired: boolean | null }
  accountId: string | null
  employeeName: string | null
  scopes: string[]
  confirmation: string | null
  /** 人类确认的落点（页面通道地址，来自 host 配置）。 */
  confirmEntry?: string
  boundTasks: number
  startedAt: string
  error: { code: string; message: string } | null
  configuredAccount?: string
}

export interface TasksResponse {
  ok: boolean
  asOf: string
  items: WireTask[]
}

/** 人类确认入口：首轮走页面通道，只给已核实的入口地址。 */
export interface ConfirmEntry {
  url: string
  taskId: number
  taskName: string
  hint: string
}

export interface SelectResponse {
  ok: boolean
  asOf: string
  detail: WireTaskDetail
  binding: BindingRecord
  reused: boolean
  created: boolean
  superseded: string | null
  confirm: ConfirmEntry | null
}

/**
 * 助手通道生成的待确认摘要：服务端按对象事实生成，界面原样展示。
 *
 * 备注：这是**会话内确认**（A 档），不是人机证明——它的作用是"提交什么被显式摆在员工面前"
 * 以及"每次落锤都有可审计的凭据"。真正的人证要等代理身份（D11）或留在页面通道。
 */
export interface ServerConfirmation {
  proposalId: string
  action: string
  objectType: string
  objectId: number
  title: string
  items: Array<{ label: string; value: string }>
  expiresAt: string
  confirmHeader: string
}

/** 落锤结果：要么已经执行，要么先要人看摘要再重试。 */
export interface ConfirmResult {
  ok: boolean
  needConfirmation?: boolean
  confirmation?: ServerConfirmation | null
  action?: string
  objectId?: number
}

/** 写成功后 host 推来的变化通知。 */
export interface TaskChangedEvent {
  kind: string
  taskId?: number
  action?: string | null
  objectType?: string | null
  objectId?: number | null
  at: string
  /** draft-proposal 事件：提案属于哪条会话、建议哪些字段。 */
  sessionId?: string
  proposalId?: string
  fields?: { purpose?: string; costCenter?: string; amount?: string }
  /** navigate 事件：让工作台去哪。 */
  target?: 'new-application' | 'edit-application' | 'open-task'
  form?: { purpose?: string; costCenter?: string; amount?: string } | null
}

export interface BindResponse {
  ok: boolean
  binding: BindingRecord
  added: boolean
}

/** 工作台请求失败：code 稳定、message 给人看。 */
export class WorkspaceApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: { accept: 'application/json', ...(init?.headers ?? {}) },
    })
  } catch (error) {
    throw new WorkspaceApiError(0, 'unreachable', `连不上工作台后端：${String((error as Error)?.message ?? error)}`)
  }
  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) {
    // 插件没挂载时请求会落到 SPA fallback，返回 index.html——这不是「空清单」
    throw new WorkspaceApiError(
      response.status,
      'not-mounted',
      '工作台后端未挂载（/rmb/workspace 未返回 JSON）；确认插件在 Web 组合里加载成功',
    )
  }
  const body = (await response.json()) as { ok?: boolean; code?: string; message?: string }
  if (!response.ok || body?.ok === false) {
    throw new WorkspaceApiError(
      response.ok ? 500 : response.status,
      typeof body?.code === 'string' ? body.code : 'error',
      typeof body?.message === 'string' ? body.message : `请求失败（${response.status}）`,
    )
  }
  return body as T
}

export async function fetchStatus(): Promise<StatusResponse> {
  const body = await request<StatusResponse>('/rmb/workspace/status')
  if (typeof body?.backend !== 'string' || typeof body?.token?.configured !== 'boolean') {
    throw new WorkspaceApiError(502, 'contract', 'status 响应形状不符')
  }
  return body
}

export async function fetchTasks(): Promise<TasksResponse> {
  const body = await request<TasksResponse>('/rmb/workspace/tasks')
  if (!Array.isArray(body?.items)) throw new WorkspaceApiError(502, 'contract', '任务清单没有 items')
  return { ...body, items: body.items.map(assertTask) }
}

export async function selectTask(taskId: number): Promise<SelectResponse> {
  const body = await request<SelectResponse>('/rmb/workspace/select', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ taskId }),
  })
  if (body?.detail === undefined || body?.binding === undefined) {
    throw new WorkspaceApiError(502, 'contract', 'select 响应缺少 detail 或 binding')
  }
  const detail: WireTaskDetail = { ...body.detail, task: assertTask(body.detail.task) }
  return { ...body, detail, binding: assertBinding(body.binding) }
}

/** 助手的填表建议（P4.3 草稿提案）：只含事由/费用归属/金额。 */
export interface DraftProposal {
  sessionId: string
  proposalId: string
  fields: { purpose?: string; costCenter?: string; amount?: string }
}

/** 人采用/丢弃提案：只收卡片，不写业务。 */
export async function settleProposal(sessionId: string, proposalId: string, outcome: 'accepted' | 'dismissed'): Promise<void> {
  await request('/rmb/workspace/proposals/settle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, proposalId, outcome }),
  })
}

/** 单条任务详情（刷新用；不建会话）。 */
export async function fetchTaskDetail(taskId: number): Promise<WireTaskDetail> {
  const body = await request<{ ok: boolean; detail: WireTaskDetail }>(`/rmb/workspace/tasks/${taskId}`)
  if (body?.detail === undefined) throw new WorkspaceApiError(502, 'contract', '详情响应缺少 detail')
  return { ...body.detail, task: assertTask(body.detail.task) }
}

/**
 * 订阅写操作后的变化通知（同源 SSE）。
 * @param handler 收到事件时调用
 * @returns 取消订阅
 */
export function subscribeTaskEvents(handler: (event: TaskChangedEvent) => void): () => void {
  const source = new EventSource('/rmb/workspace/events', { withCredentials: true })
  source.onmessage = (message) => {
    try {
      const event = JSON.parse(message.data) as TaskChangedEvent
      if (typeof event?.kind === 'string') handler(event)
    } catch {
      // 坏事件不打断订阅：下一次通知还会来
    }
  }
  // 连接失败由浏览器自己重连；这里不弹错，页面其它数据照常用
  return () => source.close()
}

/** 备用金申请表单的前置事实（费用归属候选、额度、收款账号）。 */
export interface ApplicationOptions {
  employeeId: string
  employeeName: string
  receivingAccountNo: string | null
  receivingAccountName: string | null
  costCenters: Array<{ code: string; name: string }>
  singleLimit: number | null
  outstandingCountLimit: number | null
  outstandingAmountLimit: number | null
}

/** 申请材料：建/改/修订都用这三项。 */
export interface ApplicationMaterial {
  purpose: string
  costCenter: string
  amount: string
}

export async function fetchApplicationOptions(): Promise<ApplicationOptions> {
  const body = await request<{ ok: boolean; options: ApplicationOptions }>('/rmb/workspace/applications/options')
  if (body?.options === undefined) throw new WorkspaceApiError(502, 'contract', '选项响应缺少 options')
  return body.options
}

export async function createApplication(material: ApplicationMaterial): Promise<void> {
  await request('/rmb/workspace/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(material),
  })
}

export async function saveApplication(
  applicationId: number,
  material: ApplicationMaterial,
  mode: 'update' | 'revise' = 'update',
): Promise<void> {
  await request(`/rmb/workspace/applications/${applicationId}${mode === 'revise' ? '/revise' : ''}`, {
    method: mode === 'revise' ? 'POST' : 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(material),
  })
}

export async function abandonApplication(applicationId: number, reason: string): Promise<void> {
  await request(`/rmb/workspace/applications/${applicationId}/abandon`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason }),
  })
}

/**
 * 在工作台内完成一次落锤（走助手通道，不碰页面通道）。
 *
 * 第一次调用可能只拿到待确认摘要；带 `confirmId` 再调一次才真正执行。
 */
export async function confirmTask(input: {
  taskId: number
  action: string
  comment?: string
  confirmId?: string
}): Promise<ConfirmResult> {
  return request<ConfirmResult>('/rmb/workspace/confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function bindSession(taskId: number, sessionId: string): Promise<BindResponse> {
  const body = await request<BindResponse>('/rmb/workspace/bind', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ taskId, sessionId }),
  })
  return { ...body, binding: assertBinding(body.binding) }
}

function assertTask(raw: WireTask | undefined): WireTask {
  if (raw === null || typeof raw !== 'object') throw new WorkspaceApiError(502, 'contract', '任务条目不是对象')
  if (typeof raw.taskId !== 'number' || typeof raw.taskType !== 'string') {
    throw new WorkspaceApiError(502, 'contract', '任务条目缺少 taskId 或 taskType')
  }
  return {
    ...raw,
    taskName: typeof raw.taskName === 'string' ? raw.taskName : '',
  }
}

function assertBinding(raw: BindingRecord | undefined): BindingRecord {
  if (raw === null || typeof raw !== 'object') throw new WorkspaceApiError(502, 'contract', '绑定不是对象')
  if (typeof raw.defaultSessionId !== 'string' || !Array.isArray(raw.sessions)) {
    throw new WorkspaceApiError(502, 'contract', '绑定缺少 defaultSessionId 或 sessions')
  }
  return raw
}
