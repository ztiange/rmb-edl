/**
 * 会话 ↔ 任务的上下文：把「这条会话绑定的是哪个任务」变成模型能看见的一段 prompt。
 *
 * 为什么要单独一层：
 * - 稳定身份（taskId／任务类型／办理对象）来自**持久绑定**，会话恢复、进程重启后都还能重建；
 * - 动态事实（申请人、金额、状态、可办动作）来自**上次读取**的快照，只在内存里，带 `asOf`；
 * - prompt provider 是同步契约（见 dsh-system-prompt 的 `text(context)`），所以事实必须在
 *   select 时预先读好放进这里，provider 只做同步查表——不能在里面 await 后端。
 *
 * 没绑定任务的会话返回空串：菜单页的会话不该带着上一条任务的上下文（V10）。
 */

/** 事实快照里值得写进 prompt 的字段（其余业务字段留给工具按需读）。 */
const FACT_KEYS = [
  'applicantId',
  'applicantName',
  'employeeName',
  'purpose',
  'costCenterName',
  'amount',
  'currency',
  'status',
  'outcome',
  'roundNo',
  'dutyCode',
  'submittedAt',
  'decidedAt',
  'fundDirection',
  'counterpartyName',
]

/**
 * 建一个会话上下文缓存。
 * @returns {TaskContextStore}
 */
export function createTaskContextStore() {
  /** @type {Map<string, TaskContext>} */
  const bySession = new Map()
  return {
    /**
     * 记下「这条会话现在代表哪个任务、读了什么事实」。
     * @param {string} sessionId
     * @param {TaskContext} context
     */
    remember(sessionId, context) {
      bySession.set(sessionId, context)
    },
    /** @param {string} sessionId */
    of(sessionId) {
      return bySession.get(sessionId)
    },
    /** @param {string} sessionId */
    forget(sessionId) {
      bySession.delete(sessionId)
    },
    get size() {
      return bySession.size
    },
  }
}

/**
 * 取出「可办动作」数组。
 *
 * 后端有两种形状：`detail.actions` 直接是数组（部分对象），或 `detail.actions = { actions, blockedReason }`
 * （Facts.Approval 把 Actions 记录嵌在字段里）。两种都支持，别只看一种。
 * @param {unknown} detail
 * @returns {Array<{ action?: string, label?: string, requiresConfirmation?: boolean }>}
 */
export function actionsOf(detail) {
  if (detail === null || typeof detail !== 'object') return []
  const value = /** @type {Record<string, unknown>} */ (detail).actions
  if (Array.isArray(value)) return value
  if (value !== null && typeof value === 'object') {
    const nested = /** @type {Record<string, unknown>} */ (value).actions
    if (Array.isArray(nested)) return nested
  }
  return []
}

/**
 * 从后端详情里抽出要写进 prompt 的事实（只取标量，不猜业务语义）。
 * @param {import('./contract.mjs').WireTaskDetail} detail
 * @param {number} [now]
 * @returns {TaskContext}
 */
export function contextOf(detail, now = Date.now()) {
  const facts = detail.detail !== null && typeof detail.detail === 'object'
    ? /** @type {Record<string, unknown>} */ (detail.detail)
    : {}
  /** @type {Record<string, string|number>} */
  const picked = {}
  for (const key of FACT_KEYS) {
    const value = facts[key]
    if (typeof value === 'string' && value !== '') picked[key] = value
    else if (typeof value === 'number') picked[key] = value
  }
  const actions = actionsOf(facts)
    .map((action) => (action !== null && typeof action === 'object' ? action.action : null))
    .filter((name) => typeof name === 'string')
  return {
    taskId: detail.task.taskId,
    taskType: detail.task.taskType,
    taskName: detail.task.taskName,
    objectType: detail.objectType,
    objectId: detail.objectId,
    asOf: detail.asOf,
    blockedReason: detail.blockedReason,
    actions,
    facts: picked,
    readAt: new Date(now).toISOString(),
  }
}

/**
 * 渲染注入给模型的任务段。
 *
 * 两种情况分开写，因为它们的可信度不同：
 * - 有事实快照：写明读取时间与「写之前要复核」；
 * - 只有绑定（进程重启后还没 select 过）：只给身份，明确说事实未加载，不要把空当没有。
 * @param {import('./contract.mjs').BindingRecord} binding 持久绑定
 * @param {TaskContext|undefined} context 内存事实快照
 * @returns {string} prompt 段；未绑定时由调用方返回空串
 */
export function renderTaskSection(binding, context) {
  const lines = [
    '### 当前任务（工作台绑定，不是从对话里猜的）',
    `用户在左侧选中的就是这条任务；他说「这条」「当前这条任务」时指的都是它。`,
    `- taskId ${binding.taskId} · ${context?.taskName ?? binding.label}（${context?.taskType ?? '类型未知'}）`,
  ]
  if (context?.objectType) {
    lines.push(`- 办理对象：${context.objectType} #${context.objectId ?? '?'}`)
  }
  lines.push(`- 绑定指纹：${binding.fingerprint}`)

  if (context === undefined) {
    lines.push(
      '- 事实还没读：本次进程里这条会话尚未选择任务（或刚重启）。要回答事实问题，先调 rmb_work 读 taskId ' +
        `${binding.taskId}，不要凭记忆或空结果下结论。`,
    )
    return lines.join('\n')
  }

  const pairs = Object.entries(context.facts).map(([key, value]) => `${key}=${value}`)
  lines.push(
    `- 后端事实（读取于 ${context.asOf || context.readAt}，来自 ${context.objectType ?? '详情'}）：` +
      (pairs.length > 0 ? pairs.join('；') : '该对象没有可展示的标量事实'),
  )
  lines.push(`- 读取时可办动作：${context.actions.length > 0 ? context.actions.join(' / ') : '无（见 blockedReason）'}`)
  if (context.blockedReason) lines.push(`- 阻断原因：${context.blockedReason}`)
  lines.push(
    '- 这是**上次读取**的快照，可能已经变化：写入前用 rmb_work / rmb_read 复核，不要把这些值当提交依据。',
  )
  return lines.join('\n')
}

/**
 * @typedef {object} TaskContext
 * @property {number} taskId
 * @property {string} taskType
 * @property {string} taskName
 * @property {string|null} objectType
 * @property {number|null} objectId
 * @property {string} asOf
 * @property {string|null} blockedReason
 * @property {string[]} actions
 * @property {Record<string, string|number>} facts
 * @property {string} readAt
 */

/**
 * @typedef {object} TaskContextStore
 * @property {(sessionId: string, context: TaskContext) => void} remember
 * @property {(sessionId: string) => (TaskContext|undefined)} of
 * @property {(sessionId: string) => void} forget
 * @property {number} size
 */
