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
  /** workspace：工作区换了之后补建的默认会话（旧会话仍保留）。 */
  origin: 'ensure' | 'new' | 'workspace'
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
  /** 会话所在的工作区根；旧记录可能没有这个字段。 */
  workspace?: string
  createdAt: string
  updatedAt: string
}

export interface StatusResponse {
  ok: boolean
  backend: string
  serverNamespace: string
  token: { configured: boolean; expiresAt: string | null; expired: boolean | null; invalid?: boolean }
  accountId: string | null
  employeeName: string | null
  scopes: string[]
  confirmation: string | null
  /** 人类确认的落点（页面通道地址，来自 host 配置）。 */
  confirmEntry?: string
  /** 工作区启动配置：未配置时不能新建会话，@ 也没有文件候选。 */
  workspace: {
    configured: boolean
    path: string | null
    workspaceId: string | null
    error: { code: string; message: string } | null
  }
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

/**
 * 本人备用金申请事实（Facts.Application 的投影）。
 *
 * 只声明列表/详情渲染用得上的字段；其余字段原样带着但不猜语义。
 * 金额是十进制字符串，不在这里转 number（浮点会改口径）。
 */
export interface ApplicationFacts {
  id: number
  purpose?: string | null
  costCenter?: string | null
  costCenterName?: string | null
  amount?: string | null
  currency?: string | null
  balance?: string | null
  status?: string | null
  submittedAt?: string | null
  currencyCode?: string | null
  [key: string]: unknown
}

/** 申请列表的一页：不返回总数，只看 hasMore。 */
export interface ApplicationsPage {
  ok: boolean
  asOf: string
  page: number
  size: number
  hasMore: boolean
  items: ApplicationFacts[]
}

/** 单笔申请详情（只读）。 */
export interface ApplicationDetailResponse {
  ok: boolean
  asOf: string
  application: ApplicationFacts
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
  /** 工作区换了：这次新建了一条会话顶替默认，旧会话仍保留。 */
  workspaceChanged: boolean
  confirm: ConfirmEntry | null
}

/**
 * 助手通道生成的待确认摘要：服务端按对象事实生成，界面原样展示。
 *
 * 备注：这是**会话内确认**（A 档），不是人机证明——它的作用是"提交什么被显式摆在员工面前"
 * 以及"每次落锤都有可审计的凭据"。真正的人证要等代理身份（D11）或留在页面通道。
 */
export interface ServerConfirmation {
  /**
   * Host 发给浏览器的一次性句柄（非后端凭据）：后端 proposalId 只在 Host 进程内存里，
   * 这里拿到的值不具备单独授权含义，只能用一次。
   */
  confirmationId: string | null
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
  /**
   * 谁发起的这次写：`workbench` 是员工在工作台里点的（客户端已经拿到新事实），
   * 缺省是助手／工具写的（客户端必须重读）。两者不能混——否则自己刚点完，
   * 通知会把本地还没保存的草稿行冲掉。
   */
  origin?: string
  /** draft-proposal 事件：提案属于哪条会话、目标表单是哪个对象类型、建议哪些字段。 */
  sessionId?: string
  proposalId?: string
  fields?: Record<string, string>
  /** action-proposal 事件：建议办哪个动作、意见草稿是什么（服务端此刻给的动作标签）。 */
  label?: string
  comment?: string
  /** action-proposal 事件：人工匹配建议勾选的流水 id。 */
  statementIds?: number[]
  /** 登记表的界面 id：导航与草稿事件都带，客户端按 target／kind 动作，不依赖它。 */
  surface?: string
  /** navigate 事件：让工作台去哪（objectType 为 null 表示这次导航不开表单）。 */
  target?:
    | 'new-application'
    | 'edit-application'
    | 'open-task'
    | 'applications'
    | 'application'
    | 'invoice-intake'
    | 'invoice-import'
    | 'statement-import'
  form?: Record<string, string> | null
  /** navigate 事件登记的视图与参数：只读视图靠它打开，不靠 target 猜。 */
  viewKey?: 'application.list' | 'application.detail' | null
  params?: { page?: number; size?: number; applicationId?: number } | null
  /** 一条导航指令的 id：同一条指令只应用一次。 */
  commandId?: string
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

/**
 * 读 host 状态：**不把 `ok:false` 当请求失败**。
 *
 * `/status` 用 200 + `ok:false` 报告「没配令牌／令牌失效／未就绪」，这些都要原样交给横幅区分；
 * 只有网络不通、非 JSON 或形状不符才算读不到状态。
 */
export async function fetchStatus(): Promise<StatusResponse> {
  let response: Response
  try {
    response = await fetch('/rmb/workspace/status', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
    })
  } catch (error) {
    throw new WorkspaceApiError(0, 'unreachable', `连不上工作台后端：${String((error as Error)?.message ?? error)}`)
  }
  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) {
    throw new WorkspaceApiError(
      response.status,
      'not-mounted',
      '工作台后端未挂载（/rmb/workspace 未返回 JSON）；确认插件在 Web 组合里加载成功',
    )
  }
  const body = (await response.json()) as StatusResponse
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

/** 助手的填表建议（P4.3 草稿提案）：目标表单的对象类型与字段都由 host 定。 */
export interface DraftProposal {
  sessionId: string
  proposalId: string
  objectType: string
  fields: Record<string, string>
}

/** 人采用/丢弃提案：只收卡片，不写业务。 */
export async function settleProposal(sessionId: string, proposalId: string, outcome: 'accepted' | 'dismissed'): Promise<void> {
  await request('/rmb/workspace/proposals/settle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, proposalId, outcome }),
  })
}

/**
 * 助手的办理建议：要办哪个动作、意见草稿是什么、人工匹配建议勾哪几笔。
 *
 * 只展开办理框并预填；摘要与落锤仍由员工自己按，所以这里没有 settle 回执。
 */
export interface ActionProposal {
  sessionId: string
  proposalId: string
  taskId: number
  action: string
  label: string
  comment: string
  statementIds: number[]
}

/**
 * 「草稿交给助手」的一次交接（§3.4）：只含员工**选定**的字段，正文由 host 生成。
 *
 * `text` 带未保存标识，客户端只负责把它原样送进会话——不自己拼措辞，也不顺手上传整个表单。
 * `fields` 是 host 清洗后**实际发出去**的字段：选中的空值/格式不对的项不会出现在这里，
 * 回执按它如实告诉员工发了什么、没发什么。
 */
export interface DraftHandoff {
  handoffId: string
  sessionId: string
  taskId: number | null
  objectType: string
  objectId: number | null
  fields: Record<string, string>
  unsaved: true
  text: string
}

export async function sendDraftHandoff(input: {
  sessionId: string
  objectId: number | null
  fields: Record<string, string>
}): Promise<DraftHandoff> {
  const body = await request<{ ok: boolean; handoff: DraftHandoff }>('/rmb/workspace/drafts/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const handoff = body?.handoff
  if (handoff === undefined || typeof handoff.text !== 'string' || typeof handoff.fields !== 'object') {
    throw new WorkspaceApiError(502, 'contract', '草稿交接响应缺少 handoff 或正文')
  }
  return handoff
}

/** 单条任务详情（刷新用；不建会话）。 */
export async function fetchTaskDetail(taskId: number): Promise<WireTaskDetail> {
  const body = await request<{ ok: boolean; detail: WireTaskDetail }>(`/rmb/workspace/tasks/${taskId}`)
  if (body?.detail === undefined) throw new WorkspaceApiError(502, 'contract', '详情响应缺少 detail')
  return { ...body.detail, task: assertTask(body.detail.task) }
}

/** 备用金申请列表的一页（只读，零业务写）。 */
export async function fetchApplications(page = 0, size = 20): Promise<ApplicationsPage> {
  const body = await request<ApplicationsPage>(`/rmb/workspace/applications?page=${page}&size=${size}`)
  if (!Array.isArray(body?.items)) throw new WorkspaceApiError(502, 'contract', '申请列表没有 items')
  return body
}

/** 单笔备用金申请详情（只读，零业务写）。 */
export async function fetchApplication(applicationId: number): Promise<ApplicationDetailResponse> {
  const body = await request<ApplicationDetailResponse>(`/rmb/workspace/applications/${applicationId}`)
  if (body?.application === undefined || body.application === null) {
    throw new WorkspaceApiError(502, 'contract', '申请详情缺少 application')
  }
  return body
}

/** 工作台里尚未发送的申请引用：只带稳定标识，标签仅供人核对。 */
export interface ApplicationReference {
  objectType: 'expenseApplication'
  objectId: number
  label: string
}

/** host 校验后可写进用户消息的引用（标签与读取时间来自后端事实）。 */
export interface ReadableReference {
  objectType: string
  objectId: number
  label: string
  asOf: string
}

/** 引用提问的交接：正文由 host 生成，浏览器只负责送进会话。 */
export interface ReferenceHandoff {
  sessionId: string
  question: string
  references: ReadableReference[]
  /** 请求里不可读的引用下标；这些项没有进入正文，界面要如实说明。 */
  dropped: number[]
  text: string
}

/**
 * 把「问题 + 所选申请引用」交给 host 校验并生成正文。
 *
 * host 按当前身份逐条重读，任务会话还要核对绑定范围；浏览器不上传标签作为事实，
 * 也不自己拼出处。一条都读不到时 host 直接拒绝，不生成空引用消息。
 */
export async function composeReferenceQuestion(input: {
  sessionId: string
  question: string
  references: Array<{ objectType: 'expenseApplication'; objectId: number }>
}): Promise<ReferenceHandoff> {
  const body = await request<{ ok: boolean; handoff: ReferenceHandoff }>('/rmb/workspace/references/compose', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const handoff = body?.handoff
  if (handoff === undefined || typeof handoff.text !== 'string' || !Array.isArray(handoff.references)) {
    throw new WorkspaceApiError(502, 'contract', '引用交接响应缺少 handoff 或引用列表')
  }
  return handoff
}

/** 导航指令的回执：宿主登记过 commandId，这里只报应用结果。 */
export async function acknowledgeNavigation(
  commandId: string,
  sessionId: string,
  status: 'applied' | 'inactive' | 'unavailable' | 'conflict',
  viewKey: string | null,
  params: Record<string, number> | null,
): Promise<void> {
  await request('/rmb/workspace/navigate/ack', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ commandId, sessionId, status, viewKey, params }),
  })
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
  singleLimit: number | string | null
  outstandingCountLimit: number | null
  outstandingAmountLimit: number | string | null
}

/**
 * 按对象类型的可编辑表单规格（`GET /forms`）。
 *
 * 字段白名单只有 host 一份（`lib/workspace/forms.mjs`）：客户端 bundler 不能与 host 共享
 * 运行时模块，所以规格走网络，这里只负责渲染，不自己发明字段。
 */
export interface FormFieldSpec {
  key: string
  label: string
  kind: 'text' | 'decimal' | 'select' | 'date'
  required: boolean
  maxLength?: number
  placeholder?: string
  /** 候选清单的来源（申请前置事实里的键）；没有接入的来源退化成文本框并说明。 */
  options?: string
  unit?: string
  limitSource?: string
  limitLabel?: string
}

export interface FormStaticSpec {
  label: string
  source: string
  note?: string
}

export interface FormSpec {
  objectType: string
  title: string
  createLabel?: string
  creatable: boolean
  note?: string
  fields: FormFieldSpec[]
  statics: FormStaticSpec[]
}

export async function fetchFormSpecs(): Promise<FormSpec[]> {
  const body = await request<{ ok: boolean; forms: FormSpec[] }>('/rmb/workspace/forms')
  if (!Array.isArray(body?.forms)) throw new WorkspaceApiError(502, 'contract', '表单规格响应没有 forms')
  return body.forms
}

export async function fetchApplicationOptions(): Promise<ApplicationOptions> {
  const body = await request<{ ok: boolean; options: ApplicationOptions }>('/rmb/workspace/applications/options')
  if (body?.options === undefined) throw new WorkspaceApiError(502, 'contract', '选项响应缺少 options')
  return body.options
}

/** 保存材料：字段由 host 按表单白名单再清洗一次，客户端不负责裁剪。 */
export async function createApplication(material: Record<string, string>): Promise<void> {
  await request('/rmb/workspace/applications', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(material),
  })
}

export async function saveApplication(
  applicationId: number,
  material: Record<string, string>,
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

/* ---- 报销填报（advanceFiling）编辑器：选票 / 配对 / 明细 ---- */

/** 票据引用（明细行里配对的票据、单据上已选的票据）。 */
export interface FilingInvoiceRef {
  id: number
  invoiceNo: string | null
  invoiceCode: string | null
}

/** 后端 `Facts.FilingLine` 的投影；金额一律是后端给的字符串/数字原样，不在这里换算。 */
export interface FilingLineFacts {
  id: number
  entryId: number
  occurredAt: string | null
  amount: string | number | null
  currency: string | null
  scene: string | null
  expenseType: string | null
  paymentMethod: string | null
  reimburseAmount: string | number | null
  invoices: FilingInvoiceRef[]
}

/** 后端 `Facts.Filing` 的投影（`Facts.FilingDetail.filing`）。 */
export interface FilingFacts {
  id: number
  purpose: string | null
  costCenter: string | null
  costCenterName: string | null
  status: string | null
  roundNo: number | null
  currency: string | null
  receivingAccountNo: string | null
  receivingAccountName: string | null
  reimburseTotal: string | number | null
  lineCount: number | null
  submittedAt: string | null
  effectiveAt: string | null
  rejectedAt: string | null
  rejectReason: string | null
  abandonedAt: string | null
  abandonReason: string | null
  /** 本单已选入的票据（占用中）；配对只能从这里面挑。 */
  selectedInvoices: FilingInvoiceRef[]
  /** 已选但还没配到任何一行的票据；提交前必须清零。 */
  unpairedInvoices: FilingInvoiceRef[]
  lines: FilingLineFacts[]
  actions: unknown
}

/** 本单可作明细行的消费（host 已按 `filingId === orderId` 过滤）。 */
export interface FilingEntryItem {
  id: number
  occurredAt: string | null
  amount: string | number | null
  currency: string | null
  scene: string | null
  expenseType: string | null
  paymentMethod: string | null
  /** 已被别的单据用掉（后端口径）；本单内的行不算占用。 */
  used: boolean
}

/** 票据池里的一张票：能不能选入由 host 说了算，界面只照着做。 */
export interface FilingInvoiceItem {
  id: number
  invoiceNo: string | null
  invoiceCode: string | null
  issuedAt: string | null
  faceAmount: string | number | null
  faceCurrency: string | null
  status: string | null
  /** 已经选入本单。 */
  selected: boolean
  selectable: boolean
  blockedReason: string | null
}

/** 候选池：读不到（无权限／令牌过期／后端不通）时如实带原因，不冒充空清单。 */
export type Pool<T> = { ok: true; items: T[] } | { ok: false; message: string }

export interface FilingEditor {
  taskId: number
  orderId: number
  sessionId: string
  asOf: string | null
  filing: FilingFacts
  entries: Pool<FilingEntryItem>
  invoices: Pool<FilingInvoiceItem>
}

/** 整单替换的一行：消费 + 已选票据 + 金额（留空则沿用消费金额）。 */
export interface FilingLineInput {
  entryId: number
  pairedInvoiceIds: number[]
  reimburseAmount: string | null
}

export async function fetchFilingEditor(orderId: number, sessionId: string): Promise<FilingEditor> {
  const body = await request<{ ok: boolean; editor: FilingEditor }>(
    `/rmb/workspace/filings/${orderId}/editor?sessionId=${encodeURIComponent(sessionId)}`,
  )
  const editor = body?.editor
  if (editor === undefined || editor.filing === undefined || typeof editor.filing.id !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '填报编辑器响应缺少 editor 或 filing')
  }
  return {
    ...editor,
    filing: assertFiling(editor.filing),
    entries: assertPool<FilingEntryItem>(editor.entries),
    invoices: assertPool<FilingInvoiceItem>(editor.invoices),
  }
}

/** 整单替换明细与行级配对；返回后端此刻的单据事实。 */
export async function saveFilingLines(
  orderId: number,
  sessionId: string,
  lines: FilingLineInput[],
): Promise<FilingFacts> {
  const body = await request<{ ok: boolean; filing: FilingFacts }>(`/rmb/workspace/filings/${orderId}/lines`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, lines }),
  })
  return assertFiling(body?.filing)
}

/** 选入一张票据（会占用它）；配对不改，随「保存整单」一起写。 */
export async function selectFilingEvidence(
  orderId: number,
  sessionId: string,
  invoiceId: number,
): Promise<FilingFacts> {
  const body = await request<{ ok: boolean; filing: FilingFacts }>(
    `/rmb/workspace/filings/${orderId}/evidences/${invoiceId}/select?sessionId=${encodeURIComponent(sessionId)}`,
    { method: 'POST' },
  )
  return assertFiling(body?.filing)
}

/** 移出一张票据（解除它的全部行级配对并释放占用）。 */
export async function removeFilingEvidence(
  orderId: number,
  sessionId: string,
  invoiceId: number,
): Promise<FilingFacts> {
  const body = await request<{ ok: boolean; filing: FilingFacts }>(
    `/rmb/workspace/filings/${orderId}/evidences/${invoiceId}?sessionId=${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  )
  return assertFiling(body?.filing)
}

export async function abandonFiling(orderId: number, sessionId: string, reason: string): Promise<FilingFacts> {
  const body = await request<{ ok: boolean; filing: FilingFacts }>(`/rmb/workspace/filings/${orderId}/abandon`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, reason }),
  })
  return assertFiling(body?.filing)
}

function assertFiling(raw: FilingFacts | undefined): FilingFacts {
  if (raw === null || typeof raw !== 'object' || typeof raw.id !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '报销单事实响应没有 filing')
  }
  return {
    ...raw,
    selectedInvoices: Array.isArray(raw.selectedInvoices) ? raw.selectedInvoices : [],
    unpairedInvoices: Array.isArray(raw.unpairedInvoices) ? raw.unpairedInvoices : [],
    lines: Array.isArray(raw.lines) ? raw.lines : [],
  }
}

function assertPool<T>(raw: Pool<T> | undefined): Pool<T> {
  if (raw === null || typeof raw !== 'object') {
    throw new WorkspaceApiError(502, 'contract', '候选池响应形状不符')
  }
  if (raw.ok === false) return { ok: false, message: typeof raw.message === 'string' ? raw.message : '候选读不到' }
  return { ok: true, items: Array.isArray(raw.items) ? raw.items : [] }
}

/* ---- 收票（UC-16-01）与消费登记（UC-02-01） ---- */

/** 公司登记（发票抬头与税号）；未配置时 fullName/taxpayerNo 为 null。 */
export interface CompanyFacts {
  asOf: string
  configured: boolean
  fullName: string | null
  taxpayerNo: string | null
}

/** 本人票据池的一张票（`Facts.Invoice` 的投影）。 */
export interface InvoiceFacts {
  id: number
  invoiceNo: string | null
  invoiceCode: string | null
  issuedAt: string | null
  faceAmount: string | number | null
  faceCurrency: string | null
  /** admitted / rejected / received（收到但还没认定）。 */
  status: string | null
  /** 已被某张未作废报销单选入。 */
  occupied: boolean
  rejectionReason: string | null
}

/** 票据板：本人票据 + 公司抬头默认值（抬头读不到只影响默认值，为 null）。 */
export interface InvoiceBoard {
  ok: boolean
  asOf: string | null
  items: InvoiceFacts[]
  company: CompanyFacts | null
}

export async function fetchInvoiceBoard(): Promise<InvoiceBoard> {
  const body = await request<InvoiceBoard>('/rmb/workspace/invoices')
  if (!Array.isArray(body?.items)) throw new WorkspaceApiError(502, 'contract', '票据板没有 items')
  return {
    ...body,
    company: body.company === null || body.company === undefined ? null : body.company,
  }
}

/** 收票：验真并判定准入；被拒时后端给出原因（票面可纠正后重验）。 */
export async function receiveInvoice(material: Record<string, string>): Promise<InvoiceFacts> {
  const body = await request<{ ok: boolean; invoice: InvoiceFacts }>('/rmb/workspace/invoices', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(material),
  })
  if (body?.invoice === undefined || typeof body.invoice.id !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '收票响应缺少 invoice')
  }
  return body.invoice
}

/** 纠正票面后重验：只对被拒票据有意义，后端会再判一次。 */
export async function recheckInvoice(invoiceId: number, material: Record<string, string>): Promise<InvoiceFacts> {
  const body = await request<{ ok: boolean; invoice: InvoiceFacts }>(
    `/rmb/workspace/invoices/${invoiceId}/recheck`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(material),
    },
  )
  if (body?.invoice === undefined || typeof body.invoice.id !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '重验响应缺少 invoice')
  }
  return body.invoice
}

/** 本单已登记的消费：只读；`filingId` 由 host 按会话绑定任务锚定。 */
export interface EntryBoard {
  ok: boolean
  taskId: number
  orderId: number
  /** 读不到（无权限／会话未绑定）时带原因，不冒充空清单。 */
  entries: Pool<FilingEntryItem>
}

export async function fetchEntries(sessionId: string): Promise<EntryBoard> {
  const body = await request<EntryBoard>(`/rmb/workspace/entries?sessionId=${encodeURIComponent(sessionId)}`)
  if (typeof body?.taskId !== 'number' || typeof body?.orderId !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '消费清单响应缺少 taskId 或 orderId')
  }
  return { ...body, entries: assertPool<FilingEntryItem>(body.entries) }
}

/** 在绑定的草稿报销单里登记一笔消费；返回后端此刻的消费事实。 */
export async function createEntry(sessionId: string, material: Record<string, string>): Promise<FilingEntryItem> {
  const body = await request<{ ok: boolean; entry: FilingEntryItem }>('/rmb/workspace/entries', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, ...material }),
  })
  if (body?.entry === undefined || typeof body.entry.id !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '消费登记响应缺少 entry')
  }
  return body.entry
}

/* ---- 流水导入（UC-13-01）：试算只读，导入要人确认 ---- */

/** 试算出来的一行流水（`Facts.StatementRow` 的投影）；kind 是服务端分类。 */
export interface StatementPreviewRow {
  rowNo: number | null
  bankRef: string | null
  occurredAt: string | null
  amount: string | number | null
  currency: string | null
  fundDirection: string | null
  kind: string | null
  reason: string | null
}

/** 文件试算事实（`Facts.StatementPreview` 的投影）：不落库、不建批次。 */
export interface StatementPreview {
  asOf: string | null
  fileName: string | null
  accountNo: string | null
  accountName: string | null
  headerRowNo: number | null
  total: number
  newCount: number
  duplicateCount: number
  errorCount: number
  items: StatementPreviewRow[]
}

/** 一次导入的批次事实（`Facts.StatementBatch` 的投影）。 */
export interface StatementBatch {
  id: number
  fileName: string | null
  accountNo: string | null
  importedBy: string | null
  importedAt: string | null
  result: string | null
  newCount: number
  duplicateCount: number
  errorCount: number
  errorMessage: string | null
  statementCount: number
}

export interface StatementPreviewResponse {
  ok: boolean
  file: { relative: string; size: number }
  preview: StatementPreview
}

/** 读取工作区里的流水文件并试算：只读，不落库。 */
export async function fetchStatementPreview(file: string): Promise<StatementPreviewResponse> {
  const body = await request<StatementPreviewResponse>(
    `/rmb/workspace/statements?file=${encodeURIComponent(file)}`,
  )
  if (body?.preview === undefined || !Array.isArray(body.preview.items)) {
    throw new WorkspaceApiError(502, 'contract', '流水试算响应缺少 preview')
  }
  return body
}

/** 整批导入：首次可能只拿到待确认摘要，带 confirmationId 重试才落库。 */
export async function importStatements(input: {
  sessionId: string
  file: string
  confirmationId?: string
}): Promise<{ ok: boolean; needConfirmation?: boolean; confirmation?: ServerConfirmation | null; batch?: StatementBatch }> {
  return request('/rmb/workspace/statements/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

/* ---- 发票记录批量导入（UC-16-01 V7、REV-EXP-59）：试算只读，导入整批原子 ---- */

/** 试算出来的一行票据（`Facts.InvoicePreviewRow` 的投影）；kind 为 newRow / duplicate / error。 */
export interface InvoicePreviewRow {
  rowNo: number | null
  invoiceNo: string | null
  invoiceCode: string | null
  issuedAt: string | null
  amount: string | number | null
  kind: string | null
  reason: string | null
}

/** 文件试算事实（`Facts.InvoiceBatchPreview` 的投影）：不落库、不建批次。 */
export interface InvoiceBatchPreview {
  asOf: string | null
  fileName: string | null
  headerRowNo: number | null
  total: number
  newCount: number
  duplicateCount: number
  errorCount: number
  items: InvoicePreviewRow[]
}

/** 一次导入的批次事实（`Facts.InvoiceBatch` 的投影）。 */
export interface InvoiceBatch {
  id: number
  fileName: string | null
  operator: string | null
  importedAt: string | null
  result: string | null
  newCount: number
  duplicateCount: number
  errorCount: number
  errorMessage: string | null
}

export interface InvoicePreviewResponse {
  ok: boolean
  file: { relative: string; size: number }
  preview: InvoiceBatchPreview
}

/** 读取工作区里的发票记录文件并试算：只读，不落库。 */
export async function fetchInvoicePreview(file: string): Promise<InvoicePreviewResponse> {
  const body = await request<InvoicePreviewResponse>(
    `/rmb/workspace/invoices/import?file=${encodeURIComponent(file)}`,
  )
  if (body?.preview === undefined || !Array.isArray(body.preview.items)) {
    throw new WorkspaceApiError(502, 'contract', '发票试算响应缺少 preview')
  }
  return body
}

/** 整批导入：首次可能只拿到待确认摘要，带 confirmationId 重试才落库。 */
export async function importInvoices(input: {
  sessionId: string
  file: string
  confirmationId?: string
}): Promise<{ ok: boolean; needConfirmation?: boolean; confirmation?: ServerConfirmation | null; batch?: InvoiceBatch }> {
  return request('/rmb/workspace/invoices/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

/* ---- 流水匹配（UC-13-02）编辑器：安排事实 + 候选流水 ---- */

/** 后端 `Facts.Arrangement` 的投影；金额沿用后端的字符串/数字原样。 */
export interface ArrangementFacts {
  id: number
  sourceId: number | null
  sourceType: string | null
  sourceDescription: string | null
  fundDirection: string | null
  counterpartyAccount: string | null
  amount: string | number | null
  currency: string | null
  matchingDate: string | null
  status: string | null
  declaredBy: string | null
  declaredAt: string | null
  actions: unknown
}

/** 候选流水（`Facts.Statement` 的投影）；方向与安排相同/相反由界面标注，净额仍归后端判。 */
export interface MatchCandidate {
  id: number
  bankRef: string | null
  counterpartyAccount: string | null
  counterpartyName: string | null
  amount: string | number | null
  currency: string | null
  fundDirection: string | null
  occurredAt: string | null
}

export interface MatchEditor {
  taskId: number
  arrangementId: number
  sessionId: string
  asOf: string | null
  arrangement: ArrangementFacts
  /** 候选读不到（安排未声明／无权限）时 `{ ok: false }`；不能冒充「没有候选」。 */
  candidates: Pool<MatchCandidate>
}

export async function fetchMatchEditor(arrangementId: number, sessionId: string): Promise<MatchEditor> {
  const body = await request<{ ok: boolean; editor: MatchEditor }>(
    `/rmb/workspace/arrangements/${arrangementId}/match?sessionId=${encodeURIComponent(sessionId)}`,
  )
  const editor = body?.editor
  if (editor === undefined || typeof editor.arrangement?.id !== 'number') {
    throw new WorkspaceApiError(502, 'contract', '流水匹配编辑器响应缺少 editor 或 arrangement')
  }
  return { ...editor, candidates: assertPool<MatchCandidate>(editor.candidates) }
}

/**
 * 在工作台内完成一次落锤（走助手通道，不碰页面通道）。
 *
 * 第一次调用可能只拿到待确认摘要；带 `confirmationId`（Host 发的一次性句柄）再调一次才真正执行。
 * `sessionId` 必填：host 用它核对「这条会话绑定的就是 taskId」，不匹配直接 409。
 * `statementIds` 只对人工匹配（`matchManual`）有意义：选中的流水组，形状由 host 校验。
 */
export async function confirmTask(input: {
  taskId: number
  sessionId: string
  action: string
  comment?: string
  confirmationId?: string
  statementIds?: number[]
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
