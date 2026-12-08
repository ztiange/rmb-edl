/**
 * 工作台的 client 状态：一份 store，两个座位（左栏与主面板）共用。
 *
 * 为什么要有它：`sidebar` 与 `main` 是两个独立的 slot entry，各有自己的 React 树。
 * 若各自 `useState`，左栏选中的任务和中央显示的任务就是两份状态（P1 骨架即如此）。
 * 这里把「导航／清单／选择」收敛成一份可订阅状态，两个座位都从它读。
 *
 * 四类状态仍按 plan §3.1 分离：这里只有「当前导航与选中」「业务详情缓存」「未保存草稿」
 * 的浏览态；任务与会话的绑定在 host，业务事实在后端。
 */
import { actionsOf, type ActionInfo } from './renderers'
import {
  abandonApplication,
  confirmTask,
  createApplication,
  fetchApplicationOptions,
  saveApplication,
  settleProposal,
  type ApplicationMaterial,
  type TaskChangedEvent,
  type ServerConfirmation,
  type DraftProposal,
  type ApplicationOptions,
  fetchStatus,
  fetchTaskDetail,
  fetchTasks,
  selectTask,
  subscribeTaskEvents,
  type ConfirmEntry,
  type StatusResponse,
  type WireTask,
  type WireTaskDetail,
  type BindingRecord,
} from './api'

export type MenuId = 'overview' | 'reports' | 'advances'

export interface StatusState {
  phase: 'loading' | 'ready' | 'error'
  value?: StatusResponse
  error?: string
}

export interface TaskListState {
  phase: 'loading' | 'ready' | 'error'
  items: WireTask[]
  asOf?: string
  error?: string
}

export interface SelectionState {
  phase: 'idle' | 'selecting' | 'ready' | 'error'
  taskId: number | null
  detail?: WireTaskDetail
  binding?: BindingRecord
  reused?: boolean
  error?: string
  /** 人类确认入口（首轮 Web 跳转）；没有可办动作时为 null。 */
  confirm?: ConfirmEntry | null
}

export interface WorkbenchState {
  /** 当前业务菜单；选中任务后为 null（菜单高亮不该和任务详情同时亮着）。 */
  menu: MenuId | null
  status: StatusState
  tasks: TaskListState
  selection: SelectionState
  /** 右侧会话列要显示的会话；切换任务时它总是绑定里的默认会话。 */
  sessionId: string | null
  /** 会话列是否被用户收起（窄屏省地方）。 */
  chatCollapsed: boolean
  /** 会话列自身的失败（retain 失败等），与业务失败分开显示。 */
  sessionError: string | null
  /** 最近一次「事实被外部改写」的时间（写成功后由 host 推来）。 */
  refreshedAt: string | null
  /** 最后一次落锤拿到的服务端待确认摘要（还没执行）。 */
  confirmation: ServerConfirmation | null
  /** 备用金申请表单：关闭 / 新建 / 改某张草稿。 */
  editing: { mode: 'new' | 'update' | 'revise'; applicationId: number | null } | null
  /** 开表单时用的页面会话（没选任务时也能和助手说话）。 */
  pageSessionId: string | null
  /** 当前会话收到的填表建议；采用后才填进本地表单。 */
  proposal: DraftProposal | null
  /** 采用提案后交给表单的初值（覆盖详情里的原值）。 */
  editorSeed: { purpose?: string; costCenter?: string; amount?: string } | null
  /** 表单重挂载计数：seed 变了要强制表单按新初值重建。 */
  editorKey: number
  /** 表单前置事实（费用归属、额度、收款账号），首次打开表单时读一次。 */
  applicationOptions: ApplicationOptions | null
}

type Listener = () => void

const initialState: WorkbenchState = {
  menu: 'overview',
  status: { phase: 'loading' },
  tasks: { phase: 'loading', items: [] },
  selection: { phase: 'idle', taskId: null },
  sessionId: null,
  chatCollapsed: false,
  sessionError: null,
  refreshedAt: null,
  confirmation: null,
  editing: null,
  applicationOptions: null,
  pageSessionId: null,
  proposal: null,
  editorSeed: null,
  editorKey: 0,
}

/**
 * 极简可订阅 store：`getState` / `subscribe` 直接喂给 `useSyncExternalStore`。
 *
 * 选择序号（`seq`）是必要的：快速 A→B 时 A 的响应可能晚到，只有序号等于当前选择的
 * 结果才允许写状态（V02）。过期响应不写任何字段，也不释放别人持有的会话。
 */
class WorkbenchStore {
  private state: WorkbenchState = initialState
  private listeners = new Set<Listener>()
  private seq = 0
  private booted = false

  getState = (): WorkbenchState => this.state

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  private set(patch: Partial<WorkbenchState>): void {
    this.state = { ...this.state, ...patch }
    this.emit()
  }

  /** 首次挂载：读 host 状态与任务清单。重复调用直接返回（两个座位都会挂载）。 */
  async boot(): Promise<void> {
    if (this.booted) return
    this.booted = true
    this.watchServerChanges()
    this.watchReturnToPage()
    await this.refreshStatus()
    await this.refreshTasks()
  }

  /**
   * 在工作台内确认一次落锤。
   *
   * 不做乐观更新：成功后就重新读（host 也会通过 SSE 推一条），失败原样抛出给界面显示。
   */
  async confirm(action: string, comment?: string, confirmId?: string): Promise<void> {
    const taskId = this.state.selection.taskId
    if (taskId === null) throw new Error('没有选中的任务')
    let result
    try {
      result = await confirmTask({ taskId, action, comment, confirmId })
    } catch (error) {
      throw new Error(messageOf(error))
    }
    if (result.needConfirmation === true) {
      // 还没落锤：把服务端生成的摘要交给界面，员工点头后再带 confirmId 调一次
      this.set({ confirmation: result.confirmation ?? null })
      return
    }
    this.set({ confirmation: null })
    await this.refreshDetail()
    await this.refreshTasks()
  }

  /**
   * 订阅 host 的写变化通知：**后端成功**之后才发，不是模型说「办完了」。
   * 命中的是当前任务就重读详情，顺手刷新清单。
   */
  private watchServerChanges(): void {
    subscribeTaskEvents((event) => {
      if (event.kind === 'draft-proposal') {
        // 只认当前这条会话的提案：别的会话（别的任务）的建议不该填进这张表
        const current = this.state.sessionId ?? this.state.pageSessionId
        if (event.sessionId !== undefined && event.sessionId !== current) return
        this.set({ proposal: {
          sessionId: String(event.sessionId ?? ''),
          proposalId: String(event.proposalId ?? ''),
          fields: (event.fields ?? {}) as DraftProposal['fields'],
        } })
        return
      }
      if (event.kind === 'navigate') {
        // 会话驱动导航：只认当前这条会话的请求，别把别的任务的跳转执行到这张页面上
        const current = this.state.sessionId ?? this.state.pageSessionId
        if (event.sessionId !== undefined && event.sessionId !== current) return
        void this.applyNavigation(event)
        return
      }
      if (event.kind === 'task-changed') return
      const current = this.state.selection.taskId
      this.set({ refreshedAt: event.at })
      if (typeof event.taskId === 'number' && event.taskId === current) {
        void this.refreshDetail()
      }
      void this.refreshTasks()
    })
  }

  /**
   * 从页面通道回来（窗口重新获得焦点／标签页重新可见）时重取事实。
   * 跳转或关窗本身不是成功证据，所以不靠「回来」判断成败，只重新读。
   */
  private watchReturnToPage(): void {
    const refresh = (): void => {
      if (document.visibilityState === 'hidden') return
      void this.refreshTasks()
      if (this.state.selection.taskId !== null) void this.refreshDetail()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
  }

  /**
   * 打开「新建备用金申请」表单。
   *
   * 不需要额外登录：工作台的身份就是实例的助手令牌，建草稿只用 propose 能力。
   */
  async startNewApplication(): Promise<void> {
    await this.ensureOptions()
    this.set({ editing: { mode: 'new', applicationId: null } })
  }

  /**
   * 打开「改草稿 / 驳回后修订」表单。
   * @param mode update | revise
   * @param seed 助手提案里带来的初值（可选）
   */
  async startEditApplication(
    mode: 'update' | 'revise',
    seed?: { purpose?: string; costCenter?: string; amount?: string },
  ): Promise<void> {
    const applicationId = this.state.selection.detail?.objectId ?? null
    if (applicationId === null) throw new Error('这条任务没有可编辑的申请对象')
    await this.ensureOptions()
    this.set({
      editing: { mode, applicationId },
      editorSeed: seed ?? null,
      editorKey: this.state.editorKey + 1,
    })
  }

  closeEditor(): void {
    this.set({ editing: null, editorSeed: null })
  }

  /** 表单前置事实：读一次就缓存；失败原样抛给界面。 */
  async ensureOptions(): Promise<ApplicationOptions> {
    if (this.state.applicationOptions !== null) return this.state.applicationOptions
    const options = await fetchApplicationOptions()
    this.set({ applicationOptions: options })
    return options
  }

  /** 保存新建的草稿，然后刷新清单（新的 advanceDraft 任务会出现）。 */
  async saveNewApplication(material: ApplicationMaterial): Promise<void> {
    try {
      await createApplication(material)
    } catch (error) {
      throw new Error(messageOf(error))
    }
    this.set({ editing: null })
    await this.refreshTasks()
  }

  /** 保存对既有草稿的修改/修订。 */
  async saveApplicationChanges(material: ApplicationMaterial, mode: 'update' | 'revise'): Promise<void> {
    const applicationId = this.state.editing?.applicationId ?? null
    if (applicationId === null) throw new Error('没有正在编辑的申请')
    try {
      await saveApplication(applicationId, material, mode)
    } catch (error) {
      throw new Error(messageOf(error))
    }
    this.set({ editing: null })
    await this.refreshTasks()
    await this.refreshDetail()
  }

  /** 作废草稿（V2）：必须写原因。 */
  async abandon(reason: string): Promise<void> {
    const applicationId = this.state.selection.detail?.objectId ?? null
    if (applicationId === null) throw new Error('这条任务没有可作废的申请对象')
    try {
      await abandonApplication(applicationId, reason)
    } catch (error) {
      throw new Error(messageOf(error))
    }
    await this.refreshTasks()
    await this.refreshDetail()
  }

  /**
   * 执行一次会话驱动的导航。
   *
   * 三条去处：开新建表单、开（当前或指定）草稿的修改表单、选中某条任务。
   * 带 form 就预填——和「打开修改」是同一张表单，之后可改可存。
   */
  async applyNavigation(event: TaskChangedEvent): Promise<void> {
    const form = event.form ?? null
    try {
      if (event.target === 'open-task' && typeof event.taskId === 'number') {
        await this.select(event.taskId)
        return
      }
      if (event.target === 'new-application') {
        await this.startNewApplication()
        if (form !== null) this.set({ editorSeed: form, editorKey: this.state.editorKey + 1 })
        return
      }
      if (event.target === 'edit-application') {
        // 指定了 taskId 就先切过去；否则用当前选中的草稿
        if (typeof event.taskId === 'number' && event.taskId !== this.state.selection.taskId) {
          await this.select(event.taskId)
        }
        const current = this.state.selection.detail
        const available: ActionInfo[] = current === undefined ? [] : actionsOf(current.detail)
        const mode: 'update' | 'revise' = available.some((item) => item.action === 'revise') ? 'revise' : 'update'
        if (!available.some((item) => item.action === 'update' || item.action === 'revise')) {
          this.sessionFailed('当前选中的任务不是可编辑的草稿，没法打开修改表单')
          return
        }
        await this.startEditApplication(mode, form ?? undefined)
      }
    } catch (error) {
      this.sessionFailed(messageOf(error))
    }
  }

  /** 页面会话：开表单时创建一条不绑定任务的会话，用完留着（切回来还能接着聊）。 */
  setPageSession(sessionId: string): void {
    this.set({ pageSessionId: sessionId })
  }

  /**
   * 采用提案：填表在浏览器本地完成，这里只通知 host 收卡片。
   * 表单已经开着就按 seed 重建；没开就由界面先开表单（见面板的「打开修改并填入」）。
   */
  async acceptProposal(): Promise<void> {
    const proposal = this.state.proposal
    if (proposal === null) return
    this.set({
      proposal: null,
      editorSeed: proposal.fields,
      editorKey: this.state.editorKey + 1,
    })
    try {
      await settleProposal(proposal.sessionId, proposal.proposalId, 'accepted')
    } catch {
      // 通知失败不影响填表：卡片已经收了
    }
  }

  async dismissProposal(): Promise<void> {
    const proposal = this.state.proposal
    if (proposal === null) return
    this.set({ proposal: null })
    try {
      await settleProposal(proposal.sessionId, proposal.proposalId, 'dismissed')
    } catch {
      // 同上：本地收卡片即可
    }
  }

  /** 收起待确认摘要（员工放弃这次落锤）。 */
  closeConfirmation(): void {
    this.set({ confirmation: null })
  }

  /** 只重读当前任务的详情（保持选择、绑定与会话不变）。 */
  async refreshDetail(): Promise<void> {
    const taskId = this.state.selection.taskId
    if (taskId === null) return
    try {
      const detail = await fetchTaskDetail(taskId)
      if (this.state.selection.taskId !== taskId) return
      this.set({
        selection: { ...this.state.selection, phase: 'ready', detail, error: undefined },
      })
    } catch (error) {
      if (this.state.selection.taskId !== taskId) return
      this.set({ selection: { ...this.state.selection, error: messageOf(error) } })
    }
  }

  async refreshStatus(): Promise<void> {
    this.set({ status: { ...this.state.status, phase: 'loading' } })
    try {
      const value = await fetchStatus()
      this.set({ status: { phase: 'ready', value } })
    } catch (error) {
      this.set({ status: { phase: 'error', error: messageOf(error) } })
    }
  }

  async refreshTasks(): Promise<void> {
    this.set({ tasks: { ...this.state.tasks, phase: 'loading', error: undefined } })
    try {
      const response = await fetchTasks()
      this.set({ tasks: { phase: 'ready', items: response.items, asOf: response.asOf } })
      // 清单刷新后，选中项若已不在清单里就退回未选中——不凭旧详情假装任务还在
      const selected = this.state.selection.taskId
      if (selected !== null && !response.items.some((item) => item.taskId === selected)) {
        this.set({ selection: { phase: 'idle', taskId: null }, sessionId: null })
      }
    } catch (error) {
      this.set({ tasks: { phase: 'error', items: [], error: messageOf(error) } })
    }
  }

  /**
   * 选择任务：一次请求拿到「详情 + 绑定 + 会话」，三者必然属于同一任务（V01）。
   * 不发送任何 prompt，也不在这里创建会话（会话由 host 的 ensure 建）。
   */
  async select(taskId: number): Promise<void> {
    const seq = ++this.seq
    this.set({
      menu: null,
      selection: { phase: 'selecting', taskId },
      sessionError: null,
    })
    try {
      const response = await selectTask(taskId)
      if (seq !== this.seq) return
      this.set({
        selection: {
          phase: 'ready',
          taskId,
          detail: response.detail,
          binding: response.binding,
          reused: response.reused,
          confirm: response.confirm ?? null,
        },
        sessionId: response.binding.defaultSessionId,
      })
    } catch (error) {
      if (seq !== this.seq) return
      this.set({ selection: { phase: 'error', taskId, error: messageOf(error) }, sessionId: null })
    }
  }

  /** 右侧会话换成另一个（同一任务下的历史会话，或新建后由 host 记进绑定）。 */
  showSession(sessionId: string | null): void {
    this.set({ sessionId, sessionError: null })
  }

  /** 把 host 记账后的绑定写回选择态（新建会话后会话列表要更新）。 */
  updateBinding(binding: BindingRecord): void {
    if (this.state.selection.taskId !== binding.taskId) return
    this.set({ selection: { ...this.state.selection, binding } })
  }

  sessionFailed(message: string): void {
    this.set({ sessionError: message })
  }

  toggleChat(): void {
    this.set({ chatCollapsed: !this.state.chatCollapsed })
  }

  /**
   * 切业务菜单：清掉当前任务选择。
   *
   * 理由：菜单是「页面」，任务是「上下文」。页面会话还没实现（P4/V10），
   * 如果留着任务会话而页面换成了菜单，右侧就成了隐藏的上一任务上下文——
   * 宁可把选择清掉并显示「请选择任务」，也不让会话在页面背后继续代表某个任务。
   */
  setMenu(menu: MenuId): void {
    this.seq += 1
    this.set({
      menu,
      selection: { phase: 'idle', taskId: null },
      sessionId: null,
      sessionError: null,
    })
  }
}

export const workbench = new WorkbenchStore()

/** 任务类型的中文名；未知类型原样显示，不假装支持。 */
const TASK_TYPE_LABELS: Record<string, string> = {
  advanceApproval: '备用金审批',
  reimbursementApproval: '报销审批',
  advanceDraft: '备用金填报',
  advanceRevision: '备用金修订',
  advanceBalance: '备用金余额处理',
  advanceRefund: '备用金退款',
  filingDraft: '报销填报',
  filingRevision: '报销修订',
  arrangementPending: '资金安排（待声明）',
  arrangementMatching: '资金安排（待匹配）',
}

/**
 * 有结构化详情视图的任务类型（对应 renderers.tsx 里的对象类型）。
 * 不在这个表里的类型只保留在清单里并标注「暂未接入」——不把原始字段倒给用户。
 */
export const SUPPORTED_TASK_TYPES = [
  'advanceApproval',
  'reimbursementApproval',
  'arrangementPending',
  'arrangementMatching',
  'advanceDraft',
  'advanceRevision',
  'advanceBalance',
  'advanceRefund',
  'filingDraft',
  'filingRevision',
]

export function taskTypeLabel(taskType: string): string {
  return TASK_TYPE_LABELS[taskType] ?? taskType
}

export function isSupportedTask(task: WireTask): boolean {
  return SUPPORTED_TASK_TYPES.includes(task.taskType)
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return String(error)
}
