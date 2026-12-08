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
  abandonFiling,
  acknowledgeNavigation,
  confirmTask,
  createApplication,
  fetchApplication,
  fetchApplications,
  fetchApplicationOptions,
  fetchFilingEditor,
  fetchFormSpecs,
  fetchMatchEditor,
  removeFilingEvidence,
  saveApplication,
  saveFilingLines,
  selectFilingEvidence,
  settleProposal,
  type FilingEditor,
  type FilingFacts,
  type FilingLineInput,
  type MatchEditor,
  type TaskChangedEvent,
  type ServerConfirmation,
  type DraftProposal,
  type ApplicationOptions,
  type ApplicationFacts,
  type FormSpec,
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
  /** 按对象类型的可编辑表单规格（host 拥有字段白名单）；读不到时为 null。 */
  formSpecs: FormSpec[] | null
  /** 表单规格读取失败的原因（与业务失败分开显示）。 */
  specError: string | null
  /** 正在编辑的表单：哪个对象类型、新建还是改稿/修订、对象 id。 */
  editing: { objectType: string; mode: 'new' | 'update' | 'revise'; objectId: number | null } | null
  /** 开表单时用的页面会话（没选任务时也能和助手说话）。 */
  pageSessionId: string | null
  /** 当前会话收到的填表建议；采用后才填进本地表单。 */
  proposal: DraftProposal | null
  /** 待填进表单的字段（助手提案 / 导航预填）：只填用户还没动过的项，不覆盖已改内容。 */
  pendingFill: Record<string, string> | null
  /** 正在被采用的提案：填入结果回来后才知道该不该收卡片。 */
  filling: DraftProposal | null
  /** 上一次填入的结果说明（填了哪些、保留了哪些）。 */
  fillNote: string | null
  /** 表单前置事实（费用归属、额度、收款账号），首次打开表单时读一次。 */
  applicationOptions: ApplicationOptions | null
  /** 报销填报编辑器：单据事实 + 候选消费 + 候选票据（后两者读不到时带原因）。 */
  filing: FilingState
  /** 流水匹配编辑器（UC-13-02）：安排事实 + 候选流水。 */
  match: MatchState
  /** 本人备用金申请列表（只读浏览，零业务写）。 */
  applications: ApplicationListState
  /** 单笔申请详情（只读浏览）；与列表独立，返回列表不重新请求。 */
  applicationDetail: ApplicationDetailState
  /** 按会话隔离的待发引用；键是会话 id，页面会话建好前暂存于待定键。 */
  references: Record<string, PendingReference[]>
}

/** 申请列表的一页：不存总数，翻页只看 hasMore。 */
export interface ApplicationListState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  page: number
  size: number
  hasMore: boolean
  asOf?: string
  items: ApplicationFacts[]
  error?: string
}

/** 单笔申请详情：读哪一笔、读到了什么，分开记。 */
export interface ApplicationDetailState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  applicationId: number | null
  asOf?: string
  application?: ApplicationFacts
  error?: string
}

/**
 * 尚未发送的实体引用：只带类型、稳定 id 和供人核对的标签。
 *
 * 列表下标、排序和同名文字都不能定位实体；标签也不作为事实上传——host 会按 id 重读。
 */
export interface PendingReference {
  objectType: 'expenseApplication'
  objectId: number
  label: string
}

/** 报销填报编辑器的浏览态。 */
export interface FilingState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  editor?: FilingEditor
  error?: string
  /** 明细草稿有未保存改动：此时提交必须先拦下，不能让员工以为保存过了。 */
  dirty: boolean
  /** 每次「整单重读」加一：编辑器据此把草稿行重置成后端事实。 */
  resetSeq: number
}

/** 流水匹配编辑器的浏览态。 */
export interface MatchState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  editor?: MatchEditor
  error?: string
  /** 每次重读加一：编辑器据此清空本地勾选的流水。 */
  resetSeq: number
}

const idleFiling: FilingState = { phase: 'idle', dirty: false, resetSeq: 0 }
const idleMatch: MatchState = { phase: 'idle', resetSeq: 0 }
const idleApplications: ApplicationListState = { phase: 'idle', page: 0, size: 20, hasMore: false, items: [] }
const idleApplicationDetail: ApplicationDetailState = { phase: 'idle', applicationId: null }

/** 页面会话还没建好时，先记在这个键下；会话建好后迁移到真实 id。 */
const PENDING_REFERENCE_SCOPE = '@pending'

/** 列表页大小上下限与 host 一致，避免前端先请求一个必被拒绝的页码。 */
const MIN_PAGE_SIZE = 1
const MAX_PAGE_SIZE = 200
const DEFAULT_PAGE_SIZE = 20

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
  formSpecs: null,
  specError: null,
  editing: null,
  applicationOptions: null,
  pageSessionId: null,
  proposal: null,
  pendingFill: null,
  filling: null,
  fillNote: null,
  filing: idleFiling,
  match: idleMatch,
  applications: idleApplications,
  applicationDetail: idleApplicationDetail,
  references: {},
}

/**
 * 极简可订阅 store：`getState` / `subscribe` 直接喂给 `useSyncExternalStore`。
 *
 * 选择序号（`seq`）是必要的：快速 A→B 时 A 的响应可能晚到，只有序号等于当前选择的
 * 结果才允许写状态（V02）。过期响应不写任何字段，也不释放别人持有的会话。
 */
export class WorkbenchStore {
  private state: WorkbenchState = initialState
  private listeners = new Set<Listener>()
  private seq = 0
  private filingSeq = 0
  private matchSeq = 0
  private applicationsSeq = 0
  private applicationDetailSeq = 0
  /** 已经应用过的导航指令：同一条 commandId 只应用一次（SSE 重放不能翻两次页）。 */
  private appliedCommands = new Set<string>()
  /** 正在执行的导航指令：重复投递不能同时执行两遍，结局由第一次执行统一回报。 */
  private navigationsInFlight = new Set<string>()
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
    await this.loadSpecs()
  }

  /** 表单规格：字段白名单在 host，客户端只渲染；读不到就如实记下原因，不假装有表单。 */
  private async loadSpecs(): Promise<void> {
    try {
      this.set({ formSpecs: await fetchFormSpecs(), specError: null })
    } catch (error) {
      this.set({ formSpecs: [], specError: messageOf(error) })
    }
  }

  /**
   * 在工作台内确认一次落锤。
   *
   * 不做乐观更新：成功后就重新读（host 也会通过 SSE 推一条），失败原样抛出给界面显示。
   * `statementIds` 只对人工匹配有意义；重试（带 confirmationId）时必须带同一组流水，
   * 否则第二次调用写进去的对象就不是人看过摘要的那一组。
   */
  async confirm(action: string, comment?: string, confirmationId?: string, statementIds?: number[]): Promise<void> {
    const taskId = this.state.selection.taskId
    if (taskId === null) throw new Error('没有选中的任务')
    const sessionId = this.state.sessionId
    if (sessionId === null) throw new Error('这条任务还没绑定会话：重新选中任务后再落锤')
    let result
    try {
      result = await confirmTask({ taskId, sessionId, action, comment, confirmationId, statementIds })
    } catch (error) {
      throw new Error(messageOf(error))
    }
    if (result.needConfirmation === true) {
      // 还没落锤：把服务端生成的摘要交给界面，员工点头后再带 confirmationId 调一次
      this.set({ confirmation: result.confirmation ?? null })
      return
    }
    this.set({ confirmation: null })
    await this.refreshDetail()
    await this.refreshTasks()
    // 落锤改的是单据状态（提交后不再是草稿）：编辑器要按后端事实重读
    await this.loadFilingEditor()
    await this.loadMatchEditor()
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
          objectType: String(event.objectType ?? ''),
          fields: event.fields ?? {},
        } })
        return
      }
      if (event.kind === 'navigate') {
        // 会话驱动导航：只认当前这条会话的请求，别把别的任务的跳转执行到这张页面上
        if (this.isStaleNavigation(event)) return
        void this.applyNavigation(event)
        return
      }
      if (event.kind === 'draft-proposal-settled') return
      const current = this.state.selection.taskId
      this.set({ refreshedAt: event.at })
      if (typeof event.taskId === 'number' && event.taskId === current) {
        void this.refreshDetail()
        // 别人（助手／工具）改了单据：编辑器整单重读。自己点的那几次写已经在返回值里
        // 拿到新事实了，再重读一遍会把本地还没保存的草稿行冲掉。
        if (event.origin !== 'workbench') {
          void this.loadFilingEditor()
          void this.loadMatchEditor()
        }
      }
      void this.refreshTasks()
      this.refreshBrowse()
    })
  }

  /**
   * 从页面通道回来（窗口重新获得焦点／标签页重新可见）时重取事实。
   * 跳转或关窗本身不是成功证据，所以不靠「回来」判断成败，只重新读。
   */
  private watchReturnToPage(): void {
    const refresh = (): void => {
      if (document.visibilityState === 'hidden') return
      // 令牌可能在后台过期/被撤销：状态也要重读，别等下一次操作失败才发现
      void this.refreshStatus()
      void this.refreshTasks()
      if (this.state.selection.taskId !== null) void this.refreshDetail()
      this.refreshBrowse()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
  }

  /** 已呈现的浏览视图重读当前页/当前笔；没打开就不预读。 */
  private refreshBrowse(): void {
    if (this.state.menu !== 'advances') return
    const list = this.state.applications
    if (list.phase === 'ready') void this.openApplications(list.page, list.size)
    const detail = this.state.applicationDetail
    if (detail.phase === 'ready' && detail.applicationId !== null) void this.openApplication(detail.applicationId)
  }

  /** SSE 可能重放：同一条 commandId 已处理过就不再执行。 */
  private isStaleNavigation(event: TaskChangedEvent): boolean {
    const current = this.state.sessionId ?? this.state.pageSessionId
    if (event.sessionId !== undefined && event.sessionId !== current) return true
    return typeof event.commandId === 'string' && this.appliedCommands.has(event.commandId)
  }

  /**
   * 回报导航的实际结局：加载成功 `applied`，失败 `unavailable`，目标不适用 `inactive`。
   *
   * 没有 commandId（旧 host）或回报失败都不回滚页面——页面已经呈现了，回执只是记账。
   */
  private async reportNavigation(
    event: TaskChangedEvent,
    status: 'applied' | 'inactive' | 'unavailable' | 'conflict',
  ): Promise<void> {
    const commandId = event.commandId
    if (typeof commandId !== 'string' || commandId === '') return
    this.navigationsInFlight.delete(commandId)
    if (this.appliedCommands.has(commandId)) return
    this.appliedCommands.add(commandId)
    while (this.appliedCommands.size > 200) {
      const oldest = this.appliedCommands.values().next().value
      if (oldest === undefined) break
      this.appliedCommands.delete(oldest)
    }
    const sessionId = event.sessionId ?? this.state.sessionId ?? this.state.pageSessionId
    if (sessionId === null) return
    try {
      await acknowledgeNavigation(
        commandId,
        sessionId,
        status,
        event.viewKey ?? null,
        event.params ?? null,
      )
    } catch {
      // Host 重启后命令已不在登记表里：页面照常可用，不把回执失败报给员工
    }
  }

  /** 切菜单；备用金菜单顺手加载第一页（浏览是只读，不建会话、不写业务）。 */
  async openMenu(menu: MenuId): Promise<void> {
    this.setMenu(menu)
    if (menu === 'advances') await this.openApplications(0)
  }

  /** 从任务上下文切进浏览页：当前不是「备用金 + 无任务」就先清掉选择。 */
  private enterBrowse(): void {
    if (this.state.menu === 'advances' && this.state.selection.taskId === null) return
    this.setMenu('advances')
  }

  /** 打开本人申请列表的一页；翻页失败保留旧页码但标错误。 */
  async openApplications(page = 0, size?: number): Promise<'applied' | 'superseded' | 'failed'> {
    this.enterBrowse()
    const safePage = Number.isSafeInteger(page) && page >= 0 ? page : 0
    const requested = Number.isSafeInteger(size) ? Number(size) : this.state.applications.size
    const safeSize =
      requested >= MIN_PAGE_SIZE && requested <= MAX_PAGE_SIZE ? requested : DEFAULT_PAGE_SIZE
    const seq = ++this.applicationsSeq
    this.set({
      applications: {
        ...this.state.applications,
        phase: 'loading',
        page: safePage,
        size: safeSize,
        error: undefined,
      },
    })
    try {
      const response = await fetchApplications(safePage, safeSize)
      if (seq !== this.applicationsSeq) return 'superseded'
      this.set({
        applications: {
          phase: 'ready',
          page: response.page,
          size: response.size,
          hasMore: response.hasMore,
          asOf: response.asOf,
          items: response.items,
        },
      })
      return 'applied'
    } catch (error) {
      if (seq !== this.applicationsSeq) return 'superseded'
      this.set({
        applications: {
          ...this.state.applications,
          phase: 'error',
          page: safePage,
          size: safeSize,
          error: messageOf(error),
        },
      })
      return 'failed'
    }
  }

  /** 打开单笔申请详情；列表留在背后，返回时不重新请求。 */
  async openApplication(applicationId: number): Promise<'applied' | 'superseded' | 'failed'> {
    if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
      throw new Error('打开申请详情需要正整数编号')
    }
    this.enterBrowse()
    const seq = ++this.applicationDetailSeq
    this.set({ applicationDetail: { phase: 'loading', applicationId } })
    try {
      const response = await fetchApplication(applicationId)
      if (seq !== this.applicationDetailSeq) return 'superseded'
      this.set({
        applicationDetail: {
          phase: 'ready',
          applicationId,
          asOf: response.asOf,
          application: response.application,
        },
      })
      return 'applied'
    } catch (error) {
      if (seq !== this.applicationDetailSeq) return 'superseded'
      this.set({
        applicationDetail: { phase: 'error', applicationId, error: messageOf(error) },
      })
      return 'failed'
    }
  }

  /** 从详情退回列表：只清详情态，列表页码与缓存不动。 */
  closeApplication(): void {
    this.applicationDetailSeq += 1
    this.set({ applicationDetail: idleApplicationDetail })
  }

  /** 当前会话的待发引用；页面会话还没建好时先看暂存键。 */
  currentReferences(): PendingReference[] {
    return this.state.references[this.referenceKey()] ?? []
  }

  private referenceKey(): string {
    return this.state.sessionId ?? this.state.pageSessionId ?? PENDING_REFERENCE_SCOPE
  }

  /** 加入/移出当前会话的提问引用；只改本地待发集合，不发送、不读业务。 */
  toggleReference(reference: PendingReference): void {
    const key = this.referenceKey()
    const current = this.state.references[key] ?? []
    const exists = current.some(
      (item) => item.objectType === reference.objectType && item.objectId === reference.objectId,
    )
    const next = exists
      ? current.filter(
          (item) => !(item.objectType === reference.objectType && item.objectId === reference.objectId),
        )
      : [...current, reference]
    const references = { ...this.state.references }
    if (next.length === 0) delete references[key]
    else references[key] = next
    this.set({ references })
  }

  removeReference(reference: PendingReference): void {
    const key = this.referenceKey()
    const current = this.state.references[key] ?? []
    const next = current.filter(
      (item) => !(item.objectType === reference.objectType && item.objectId === reference.objectId),
    )
    const references = { ...this.state.references }
    if (next.length === 0) delete references[key]
    else references[key] = next
    this.set({ references })
  }

  /**
   * 发送成功后只结算这一次发出去的引用；等待期间新选的保留，失败时全部保留。
   * 不能整桶清空：发送期间员工仍可继续挑选，那些没发出去的内容不属于本次结果。
   */
  settleSentReferences(sessionId: string, sent: PendingReference[]): void {
    const current = this.state.references[sessionId] ?? []
    const sentKeys = new Set(sent.map((item) => `${item.objectType}:${item.objectId}`))
    const next = current.filter((item) => !sentKeys.has(`${item.objectType}:${item.objectId}`))
    const references = { ...this.state.references }
    if (next.length === 0) delete references[sessionId]
    else references[sessionId] = next
    this.set({ references })
  }

  /**
   * 打开某个对象类型的新建表单。
   *
   * 不需要额外登录：工作台的身份就是实例的助手令牌，建草稿只用 propose 能力。
   */
  async startCreate(objectType: string): Promise<'applied' | 'inactive'> {
    const spec = this.requireSpec(objectType)
    if (!spec.creatable) throw new Error(`「${spec.title}」不能在工作台里新建`)
    const version = this.seq
    const taskId = this.state.selection.taskId
    await this.ensureOptionsFor(spec)
    // 等待前置事实期间切了任务：这次请求只属于原来的页面语境，不能再打开表单
    if (version !== this.seq || taskId !== this.state.selection.taskId) return 'inactive'
    this.set({ editing: { objectType, mode: 'new', objectId: null }, pendingFill: null, fillNote: null })
    return 'applied'
  }

  /**
   * 打开当前任务的「改草稿 / 驳回后修订」表单；表单类型由详情里的对象类型决定。
   * @param mode update | revise
   */
  async startEdit(mode: 'update' | 'revise'): Promise<'applied' | 'inactive'> {
    const detail = this.state.selection.detail
    const objectType = detail?.objectType ?? null
    const objectId = detail?.objectId ?? null
    if (objectType === null || objectId === null) throw new Error('这条任务没有可编辑的业务对象')
    const spec = this.requireSpec(objectType)
    const version = this.seq
    await this.ensureOptionsFor(spec)
    // 表单的初值来自当前详情；详情换过就不能再沿用这次预读，否则目标、初值会各说各话
    const current = this.state.selection.detail
    if (version !== this.seq || current?.objectId !== objectId || current?.objectType !== objectType) {
      return 'inactive'
    }
    this.set({ editing: { objectType, mode, objectId }, pendingFill: null, fillNote: null })
    return 'applied'
  }

  closeEditor(): void {
    this.set({ editing: null, pendingFill: null, fillNote: null })
  }

  private requireSpec(objectType: string): FormSpec {
    const spec = (this.state.formSpecs ?? []).find((item) => item.objectType === objectType)
    if (spec === undefined) throw new Error(`对象类型「${objectType}」没有可编辑表单`)
    return spec
  }

  /** 这张表单要用到前置事实（候选清单或只读项）才去读；读一次就缓存。 */
  private async ensureOptionsFor(spec: FormSpec): Promise<void> {
    const needed = spec.fields.some((field) => field.options !== undefined) || spec.statics.length > 0
    if (needed) await this.ensureOptions()
  }

  /** 表单前置事实：读一次就缓存；失败原样抛给界面。 */
  async ensureOptions(): Promise<ApplicationOptions> {
    if (this.state.applicationOptions !== null) return this.state.applicationOptions
    const options = await fetchApplicationOptions()
    this.set({ applicationOptions: options })
    return options
  }

  /**
   * 保存表单：写通道按对象类型分派（目前只有备用金申请有后端写契约），
   * 字段由 host 按同一份白名单再清洗一次。
   */
  async saveMaterial(material: Record<string, string>): Promise<void> {
    const editing = this.state.editing
    if (editing === null) throw new Error('没有正在编辑的表单')
    try {
      if (editing.objectType !== 'expenseApplication') {
        throw new Error(`对象类型「${editing.objectType}」还没有接入写通道`)
      }
      if (editing.mode === 'new') {
        await createApplication(material)
      } else {
        if (editing.objectId === null) throw new Error('没有正在编辑的对象')
        await saveApplication(editing.objectId, material, editing.mode)
      }
    } catch (error) {
      throw new Error(messageOf(error))
    }
    this.set({ editing: null })
    await this.refreshTasks()
    if (editing.mode !== 'new') await this.refreshDetail()
  }

  /** 作废草稿（V2）：必须写原因。 */
  async abandon(reason: string): Promise<void> {
    const detail = this.state.selection.detail
    const applicationId = detail?.objectId ?? null
    if (applicationId === null || detail?.objectType !== 'expenseApplication') {
      throw new Error('这条任务没有可作废的申请对象')
    }
    try {
      await abandonApplication(applicationId, reason)
    } catch (error) {
      throw new Error(messageOf(error))
    }
    await this.refreshTasks()
    await this.refreshDetail()
  }

  /* ---- 报销填报（advanceFiling）编辑器 ---- */

  /** 这条会话绑定的报销单与页面会话；不是填报任务就不给读写。 */
  private requireFilingTarget(): { orderId: number; sessionId: string } {
    const detail = this.state.selection.detail
    const sessionId = this.state.sessionId
    const orderId = detail?.objectId ?? null
    if (detail?.objectType !== 'advanceFiling' || orderId === null) {
      throw new Error('当前选中的任务不是报销填报')
    }
    if (sessionId === null) throw new Error('这条任务还没绑定会话：重新选中任务后再操作单据')
    return { orderId, sessionId }
  }

  /** 读一份编辑快照（单据事实 + 候选消费 + 候选票据）；整单重读，草稿行随之重置。 */
  async loadFilingEditor(): Promise<void> {
    const detail = this.state.selection.detail
    const sessionId = this.state.sessionId
    const orderId = detail?.objectId ?? null
    if (detail?.objectType !== 'advanceFiling' || orderId === null || sessionId === null) {
      this.filingSeq += 1
      this.set({ filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq } })
      return
    }
    const seq = ++this.filingSeq
    this.set({ filing: { ...this.state.filing, phase: 'loading', error: undefined } })
    try {
      const editor = await fetchFilingEditor(orderId, sessionId)
      if (seq !== this.filingSeq) return
      this.set({
        filing: { phase: 'ready', editor, error: undefined, dirty: false, resetSeq: this.state.filing.resetSeq + 1 },
      })
    } catch (error) {
      if (seq !== this.filingSeq) return
      this.set({
        filing: {
          phase: 'error',
          error: messageOf(error),
          dirty: false,
          resetSeq: this.state.filing.resetSeq,
        },
      })
    }
  }

  /** 写成功后把后端此刻的单据事实写回编辑器；reset 才会清掉本地草稿行。 */
  private applyFiling(filing: FilingFacts, mode: 'reset' | 'reconcile'): void {
    const editor = this.state.filing.editor
    if (editor === undefined) return
    this.set({
      filing: {
        phase: 'ready',
        editor: { ...editor, filing },
        error: undefined,
        dirty: mode === 'reset' ? false : this.state.filing.dirty,
        resetSeq: mode === 'reset' ? this.state.filing.resetSeq + 1 : this.state.filing.resetSeq,
      },
    })
  }

  /** 选入一张票据（会占用它）；行级配对不改，随「保存整单」一起写。 */
  async selectFilingEvidence(invoiceId: number): Promise<void> {
    const { orderId, sessionId } = this.requireFilingTarget()
    try {
      this.applyFiling(await selectFilingEvidence(orderId, sessionId, invoiceId), 'reconcile')
    } catch (error) {
      throw new Error(messageOf(error))
    }
  }

  /** 移出一张票据：后端会解除它的全部行级配对；本地草稿里对应的配对随之剔掉。 */
  async removeFilingEvidence(invoiceId: number): Promise<void> {
    const { orderId, sessionId } = this.requireFilingTarget()
    try {
      this.applyFiling(await removeFilingEvidence(orderId, sessionId, invoiceId), 'reconcile')
    } catch (error) {
      throw new Error(messageOf(error))
    }
  }

  /** 整单替换明细与行级配对；成功后草稿行按后端事实重置。 */
  async saveFilingLines(lines: FilingLineInput[]): Promise<void> {
    const { orderId, sessionId } = this.requireFilingTarget()
    try {
      this.applyFiling(await saveFilingLines(orderId, sessionId, lines), 'reset')
    } catch (error) {
      throw new Error(messageOf(error))
    }
  }

  /** 作废报销草稿：必须写原因；释放全部征召占用。 */
  async abandonFiling(reason: string): Promise<void> {
    const { orderId, sessionId } = this.requireFilingTarget()
    try {
      this.applyFiling(await abandonFiling(orderId, sessionId, reason), 'reset')
    } catch (error) {
      throw new Error(messageOf(error))
    }
    await this.refreshTasks()
    await this.refreshDetail()
  }

  /** 编辑器回报「明细草稿有未保存改动」。 */
  setFilingDirty(dirty: boolean): void {
    if (this.state.filing.dirty === dirty) return
    this.set({ filing: { ...this.state.filing, dirty } })
  }

  /* ---- 流水匹配（UC-13-02）编辑器 ---- */

  /**
   * 读一份匹配快照（安排事实 + 候选流水）。
   *
   * 只有「已声明、可匹配」的资金安排才有编辑器：待声明的任务只办 declare，候选端点也还不
   * 可用。每次重读都清空本地勾选——旧的候选可能已经不在清单里。
   */
  async loadMatchEditor(): Promise<void> {
    const detail = this.state.selection.detail
    const sessionId = this.state.sessionId
    const arrangementId = detail?.objectId ?? null
    const matching =
      detail?.objectType === 'fundArrangement' &&
      actionsOf(detail.detail).some((item) => item.action === 'matchAuto' || item.action === 'matchManual')
    if (!matching || arrangementId === null || sessionId === null) {
      this.matchSeq += 1
      this.set({ match: { ...idleMatch, resetSeq: this.state.match.resetSeq } })
      return
    }
    const seq = ++this.matchSeq
    this.set({ match: { ...this.state.match, phase: 'loading', error: undefined } })
    try {
      const editor = await fetchMatchEditor(arrangementId, sessionId)
      if (seq !== this.matchSeq) return
      this.set({
        match: { phase: 'ready', editor, error: undefined, resetSeq: this.state.match.resetSeq + 1 },
      })
    } catch (error) {
      if (seq !== this.matchSeq) return
      this.set({
        match: { phase: 'error', error: messageOf(error), resetSeq: this.state.match.resetSeq },
      })
    }
  }

  /**
   * 执行一次会话驱动的导航。
   *
   * 三条去处：开新建表单、开（当前或指定）草稿的修改表单、选中某条任务。
   * 带 form 就预填——和「打开修改」是同一张表单，之后可改可存。
   * 表单类型由 host 在事件里给出（`objectType`），客户端不自己猜。
   */
  async applyNavigation(event: TaskChangedEvent): Promise<void> {
    const form = event.form ?? null
    const commandId = typeof event.commandId === 'string' ? event.commandId : ''
    // 在接收时就登记：两条重复命令不能同时读两遍，后来者复用第一次执行的结局
    if (commandId !== '') {
      if (this.appliedCommands.has(commandId) || this.navigationsInFlight.has(commandId)) return
      this.navigationsInFlight.add(commandId)
    }
    try {
      if (event.viewKey === 'application.list') {
        const page = pageOf(event.params?.page)
        const size = sizeOf(event.params?.size, this.state.applications.size)
        // 列表导航要把详情收起来，否则页面还停在上一笔，不能报 applied
        this.closeApplication()
        await this.reportNavigation(event, loadStatus(await this.openApplications(page, size)))
        return
      }
      if (event.viewKey === 'application.detail') {
        const applicationId = event.params?.applicationId
        if (applicationId === undefined || !Number.isSafeInteger(applicationId) || applicationId <= 0) {
          this.sessionFailed('这条导航没有可打开的申请')
          await this.reportNavigation(event, 'unavailable')
          return
        }
        await this.reportNavigation(event, loadStatus(await this.openApplication(applicationId)))
        return
      }
      if (event.target === 'open-task' && typeof event.taskId === 'number') {
        // 选中失败不能回报 applied：回执要说明这次导航实际有没有落到目标上
        const outcome = await this.select(event.taskId)
        await this.reportNavigation(event, outcome === 'applied' ? 'applied' : outcome === 'failed' ? 'unavailable' : 'inactive')
        return
      }
      if (event.target === 'new-application') {
        const outcome = await this.startCreate(event.objectType ?? this.creatableType())
        if (outcome !== 'applied') {
          await this.reportNavigation(event, 'inactive')
          return
        }
        if (form !== null) this.set({ pendingFill: form })
        await this.reportNavigation(event, 'applied')
        return
      }
      if (event.target === 'edit-application') {
        // 指定了 taskId 就先切过去；否则用当前选中的草稿
        if (typeof event.taskId === 'number' && event.taskId !== this.state.selection.taskId) {
          const selected = await this.select(event.taskId)
          if (selected !== 'applied') {
            await this.reportNavigation(event, selected === 'failed' ? 'unavailable' : 'inactive')
            return
          }
        }
        const current = this.state.selection.detail
        const available: ActionInfo[] = current === undefined ? [] : actionsOf(current.detail)
        const mode: 'update' | 'revise' = available.some((item) => item.action === 'revise') ? 'revise' : 'update'
        if (!available.some((item) => item.action === 'update' || item.action === 'revise')) {
          this.sessionFailed('当前选中的任务不是可编辑的草稿，没法打开修改表单')
          await this.reportNavigation(event, 'inactive')
          return
        }
        const opened = await this.startEdit(mode)
        if (opened !== 'applied') {
          await this.reportNavigation(event, 'inactive')
          return
        }
        if (form !== null) this.set({ pendingFill: form })
        await this.reportNavigation(event, 'applied')
        return
      }
      await this.reportNavigation(event, 'inactive')
    } catch (error) {
      this.sessionFailed(messageOf(error))
      await this.reportNavigation(event, 'unavailable')
    }
  }

  /** 可新建的表单类型（host 规格里 `creatable` 的第一个）。 */
  private creatableType(): string {
    const spec = (this.state.formSpecs ?? []).find((item) => item.creatable)
    if (spec === undefined) throw new Error('工作台现在没有可新建的表单')
    return spec.objectType
  }

  /** 页面会话：开表单时创建一条不绑定任务的会话，用完留着（切回来还能接着聊）。 */
  setPageSession(sessionId: string): void {
    // 页面会话建好前选的引用，跟着迁到真实会话下；否则它们会留在暂存键里看不见
    const references = { ...this.state.references }
    const pending = references[PENDING_REFERENCE_SCOPE]
    if (pending !== undefined) {
      references[sessionId] = [...(references[sessionId] ?? []), ...pending]
      delete references[PENDING_REFERENCE_SCOPE]
    }
    this.set({ pageSessionId: sessionId, references })
  }

  /**
   * 采用提案：把建议字段交给表单，由表单决定填哪些（用户改过的项不覆盖）。
   *
   * 不在这里直接收卡片：填入结果由 `reportFill` 回报，一项都没填进去时卡片要留着，
   * 否则员工会以为建议已经生效。
   */
  async acceptProposal(): Promise<void> {
    const proposal = this.state.proposal
    if (proposal === null) return
    this.set({ pendingFill: proposal.fields, filling: proposal })
  }

  /** 表单回报这次填了哪些、保留了哪些。 */
  async reportFill(result: { applied: string[]; skipped: string[] }): Promise<void> {
    const proposal = this.state.filling
    this.set({ pendingFill: null, filling: null })
    if (result.applied.length === 0 && result.skipped.length === 0) return
    if (result.applied.length === 0) {
      this.set({ fillNote: '这几项你已经改过了，助手的建议没有可填的字段；卡片还留着，可以手动填或忽略。' })
      return
    }
    const kept = result.skipped.length > 0 ? `；保留你自己的修改：${result.skipped.join('、')}` : ''
    this.set({
      fillNote: `已填入：${result.applied.join('、')}${kept}`,
      proposal: proposal === null ? this.state.proposal : null,
    })
    if (proposal === null) return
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
    const previous = this.state.status
    this.set({ status: { ...this.state.status, phase: 'loading' } })
    try {
      const value = await fetchStatus()
      this.set({ status: { phase: 'ready', value } })
      // 同一页面换账号／换后端：旧范围的会话、引用与表单草稿都不能继续用
      const before = previous.phase === 'ready' ? previous.value : undefined
      if (
        before !== undefined &&
        (before.serverNamespace !== value.serverNamespace || before.accountId !== value.accountId)
      ) {
        this.resetScope()
      }
    } catch (error) {
      this.set({ status: { phase: 'error', error: messageOf(error) } })
    }
  }

  /** 当前选择代际：异步动作在 await 后用它确认目标没有被切走。 */
  selectionVersion(): number {
    return this.seq
  }

  /** 身份范围变化：清掉只属于旧范围的本地状态，不替后端判断权限。 */
  private resetScope(): void {
    this.seq += 1
    this.applicationsSeq += 1
    this.applicationDetailSeq += 1
    this.appliedCommands.clear()
    this.navigationsInFlight.clear()
    this.set({
      tasks: { phase: 'loading', items: [] },
      selection: { phase: 'idle', taskId: null },
      sessionId: null,
      pageSessionId: null,
      sessionError: null,
      refreshedAt: null,
      confirmation: null,
      proposal: null,
      pendingFill: null,
      filling: null,
      fillNote: null,
      editing: null,
      applicationOptions: null,
      applications: { ...idleApplications, size: this.state.applications.size },
      applicationDetail: idleApplicationDetail,
      references: {},
      filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
      match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
    })
    void this.refreshTasks()
  }

  async refreshTasks(): Promise<void> {
    this.set({ tasks: { ...this.state.tasks, phase: 'loading', error: undefined } })
    try {
      const response = await fetchTasks()
      this.set({ tasks: { phase: 'ready', items: response.items, asOf: response.asOf } })
      // 清单刷新后，选中项若已不在清单里就退回未选中——不凭旧详情假装任务还在
      const selected = this.state.selection.taskId
      if (selected !== null && !response.items.some((item) => item.taskId === selected)) {
        this.set({
          selection: { phase: 'idle', taskId: null },
          sessionId: null,
          confirmation: null,
          proposal: null,
          editing: null,
          pendingFill: null,
          filling: null,
          fillNote: null,
          filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
          match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
        })
      }
    } catch (error) {
      this.set({ tasks: { phase: 'error', items: [], error: messageOf(error) } })
    }
  }

  /**
   * 选择任务：一次请求拿到「详情 + 绑定 + 会话」，三者必然属于同一任务（V01）。
   * 不发送任何 prompt，也不在这里创建会话（会话由 host 的 ensure 建）。
   */
  async select(taskId: number): Promise<'applied' | 'inactive' | 'failed'> {
    const seq = ++this.seq
    // 切任务就是离开浏览页：迟到的列表/详情响应不再写状态，导航回执按已切走记 inactive
    this.applicationsSeq += 1
    this.applicationDetailSeq += 1
    this.set({
      menu: null,
      selection: { phase: 'selecting', taskId },
      sessionError: null,
      // 换任务就是换上下文：上一条任务的待确认摘要、填表建议、打开的表单都不能带到新任务上
      confirmation: null,
      proposal: null,
      editing: null,
      pendingFill: null,
      filling: null,
      fillNote: null,
      filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
      match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
    })
    try {
      const response = await selectTask(taskId)
      if (seq !== this.seq) return 'inactive'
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
      if (response.detail.objectType === 'advanceFiling') void this.loadFilingEditor()
      if (response.detail.objectType === 'fundArrangement') void this.loadMatchEditor()
      return 'applied'
    } catch (error) {
      if (seq !== this.seq) return 'inactive'
      this.set({ selection: { phase: 'error', taskId, error: messageOf(error) }, sessionId: null })
      return 'failed'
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
   * 切业务菜单：清掉当前任务选择、回到页面语境。
   *
   * 理由：菜单是「页面」，任务是「上下文」。如果留着任务会话而页面换成了菜单，
   * 右侧就成了隐藏的上一任务上下文——浏览页用页面会话，不让任务会话在页面背后继续代表某个任务。
   */
  setMenu(menu: MenuId): void {
    this.seq += 1
    this.applicationsSeq += 1
    this.applicationDetailSeq += 1
    this.set({
      menu,
      selection: { phase: 'idle', taskId: null },
      sessionId: null,
      sessionError: null,
      confirmation: null,
      proposal: null,
      editing: null,
      pendingFill: null,
      filling: null,
      fillNote: null,
      filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
      match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
      // 换页就退出详情；列表缓存留着，回来时先显示旧页再按第一页重读
      applicationDetail: idleApplicationDetail,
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

/** 一次浏览加载的结局 → 导航回执状态：被更新导航取代记 inactive，加载失败记 unavailable。 */
function loadStatus(result: 'applied' | 'superseded' | 'failed'): 'applied' | 'inactive' | 'unavailable' {
  if (result === 'applied') return 'applied'
  return result === 'failed' ? 'unavailable' : 'inactive'
}

/** 导航参数里的页码：非法值按第一页处理，不去赌 host 会不会拒绝。 */
function pageOf(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

/** 导航参数里的页大小：越界退回当前页大小。 */
function sizeOf(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return fallback
  return value >= MIN_PAGE_SIZE && value <= MAX_PAGE_SIZE ? value : fallback
}
