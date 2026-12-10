/**
 * 工作台的业务写动作：**全部走助手通道**（app/agent），不碰页面通道（app/web）。
 *
 * 为什么必须分开：
 * - agent-driven 的工作台是**另一个应用**，它的后端是助手通道；页面通道是员工用的传统 Web，
 *   两者各有自己的入口、会话与部署。工作台去借页面通道的登录态，等于把两个应用焊在一起，
 *   也多出第二个身份来源——这正是上一版做错的地方。
 * - 工作台的身份就是**实例的助手令牌**（员工自己签发、host 从环境读），不再需要额外登录。
 *
 * 落锤（提交/批准/驳回/声明）按助手通道自己的确认档位走：
 * - `in-chat`：第一次调用返回 428 + 服务端生成的确认摘要，工作台把摘要摆给员工看，
 *   员工点头后带 `X-RMB-Confirm` 重试同一请求；
 * - `direct`（仅开发）：直接落锤，需要令牌带 confirm 能力；
 * - `page`：助手通道拒绝（403 CONFIRM_CHANNEL_REQUIRED），工作台只能给「去页面通道」的出口。
 *
 * 诚实说明：`in-chat` **不是人机证明**——令牌持有者看得到 proposalId 并能重试。它保证的是
 * 「提交什么被显式展示」和「每次落锤都有可审计的确认凭据」。模型拿不到这条通道：写动作在模型
 * 工具面已被硬拒绝（`rmb_act` 只剩只读预览），确认凭据仓也只服务浏览器这条路。真正的人证要等
 * D11 的代理身份（agentToken + confirmationHandle），或留在页面通道。
 */
import { AgentApiError } from '../api.mjs'
import { WorkspaceError } from './contract.mjs'

/** 动作 → 助手通道的调用；参数统一在这里归一，路由层不再判断端点。 */
const CONFIRM_CALLS = {
  approve: (client, objectId, comment, credential, requestId) => client.approve(objectId, comment, credential, requestId),
  reject: (client, objectId, comment, credential, requestId) => client.reject(objectId, comment, credential, requestId),
  approveFiling: (client, objectId, comment, credential, requestId) =>
    client.approveFiling(objectId, comment, credential, requestId),
  rejectFiling: (client, objectId, comment, credential, requestId) =>
    client.rejectFiling(objectId, comment, credential, requestId),
  declare: (client, objectId, _comment, credential, requestId) => client.declare(objectId, credential, requestId),
  submit: (client, objectId, _comment, credential, requestId) =>
    client.submitApplication(objectId, credential, requestId),
  // 报销填报的提交：与备用金申请提交同档（服务端生成摘要，员工点头后带凭据重试）
  submitAdvanceFiling: (client, objectId, _comment, credential, requestId) =>
    client.submitAdvanceFiling(objectId, credential, requestId),
  // 结清/退款（UC-01-03）：发起与声明退款都已办理。objectId 是备用金申请 id（工作台任务详情给的也是它）
  initiateRefund: (client, objectId, _comment, credential, requestId) =>
    client.initiateRefund(objectId, credential, requestId),
  declareRefund: (client, objectId, _comment, credential, requestId) =>
    client.declareRefund(objectId, credential, requestId),
  // 流水匹配（UC-13-02）：自动按候选组匹配；人工带选中流水，净额由后端判
  matchAuto: (client, objectId, _comment, credential, requestId) => client.matchAuto(objectId, credential, requestId),
  matchManual: (client, objectId, _comment, credential, requestId, extra) =>
    client.matchManual(objectId, extra?.statementIds ?? [], credential, requestId),
}

/**
 * 建业务写通道。
 * @param {{ client: () => any, requestId: (prefix: string) => string, confirmations?: ReturnType<typeof import('./confirmations.mjs').createConfirmationVault>, logger?: { warn: (message: string) => void } }} options
 */
export function createWriteChannel({ client, requestId, confirmations, logger }) {
  /**
   * 执行一次落锤。
   *
   * `confirmationId` 是 Host 发出的一次性句柄，不是后端 proposalId：
   * 真正的确认凭据只在 Host 内存里，这里取出后注入助手通道，浏览器看不到。
   * `statementIds` 只对 `matchManual` 有意义（人工匹配的流水组），由路由层按形状校验后传入；
   * 其余动作忽略它。净额与可用性由后端判，这里不预判。
   * @param {{ action: string, objectId: number, sessionId: string, comment?: string, confirmationId?: string, statementIds?: number[] }} request
   * @returns {Promise<{ ok: true, action: string, objectId: number, data: unknown, needConfirmation?: undefined } | { ok: false, needConfirmation: true, confirmation: unknown, action?: undefined, objectId?: undefined }>}
   */
  async function confirm({ action, objectId, sessionId, comment, confirmationId, statementIds }) {
    const call = CONFIRM_CALLS[action]
    if (call === undefined) {
      throw new WorkspaceError(400, 'unsupported-action', `动作「${action}」不在工作台支持的落锤清单里`)
    }
    if (!Number.isSafeInteger(objectId) || objectId <= 0) {
      throw new WorkspaceError(400, 'bad-object-id', '落锤需要一个业务对象 id')
    }
    const credential = takeCredential(confirmationId, { sessionId, action, objectId })
    const api = client()
    try {
      const data = await call(api, objectId, comment ?? '', credential, requestId('workspace-confirm'), {
        statementIds,
      })
      return { ok: true, action, objectId, data }
    } catch (error) {
      // 428：需要先把服务端生成的摘要摆给员工看，再带确认句柄重试
      if (error instanceof AgentApiError && error.status === 428) {
        return {
          ok: false,
          needConfirmation: true,
          confirmation: stashConfirmation(error.data?.confirmation, { sessionId, action, objectId }),
        }
      }
      throw mapError(error)
    }
  }

  /**
   * 把浏览器带来的句柄换成真正的确认凭据；句柄无效／过期／对不上都拒绝。
   * @param {string|undefined} confirmationId
   * @param {{ sessionId: string, action: string, objectId?: number }} expect
   */
  function takeCredential(confirmationId, expect) {
    if (confirmationId === undefined || confirmationId === '') return undefined
    if (confirmations === undefined) {
      throw new WorkspaceError(409, 'confirmation-unavailable', '这个工作台没有启用确认凭据仓，请重新发起确认')
    }
    const taken = confirmations.take(confirmationId, expect)
    if (taken.ok === false) {
      const reasons = {
        missing: '没有拿到确认凭据，请重新发起确认',
        unknown: '确认已失效或已被使用，请重新发起确认',
        expired: '确认已过期，请重新发起确认',
        mismatch: '确认凭据与本次动作或对象不一致，请重新发起确认',
      }
      throw new WorkspaceError(409, 'confirmation-invalid', reasons[taken.reason] ?? reasons.unknown)
    }
    return taken.proposalId
  }

  /**
   * 摘要交给浏览器前必须摘掉 proposalId，换成 Host 句柄。
   * 后端凭据没有句柄可用时也不外泄，只返回安全摘要。
   * @param {any} confirmation
   * @param {{ sessionId: string, action: string, objectId?: number }} target
   */
  function stashConfirmation(confirmation, { sessionId, action, objectId }) {
    if (confirmation === null || typeof confirmation !== 'object') return confirmation
    const { proposalId, ...safe } = confirmation
    if (typeof proposalId !== 'string' || proposalId === '' || confirmations === undefined) {
      return { ...safe, confirmationId: null }
    }
    const confirmationId = confirmations.stash({
      sessionId,
      action,
      objectId,
      proposalId,
      expiresAt: typeof confirmation.expiresAt === 'string' ? confirmation.expiresAt : undefined,
    })
    return { ...safe, confirmationId }
  }

  /** 建草稿（提议，不需要确认）。 */
  async function createApplication(material) {
    return guard(() => client().createApplication(material, requestId('workspace-create')))
  }

  /** 改草稿 / 驳回后修订。 */
  async function updateApplication(applicationId, material, mode) {
    const api = client()
    return guard(() =>
      mode === 'revise'
        ? api.reviseApplication(applicationId, material, requestId('workspace-revise'))
        : api.updateApplication(applicationId, material, requestId('workspace-update')),
    )
  }

  /** 作废草稿：必须给原因。 */
  async function abandonApplication(applicationId, reason) {
    return guard(() => client().abandonApplication(applicationId, reason, requestId('workspace-abandon')))
  }

  /** 表单前置信息（费用归属、额度、收款账号）。 */
  async function options() {
    return guard(() => client().options(requestId('workspace-options')))
  }

  /*
   * 报销填报（advanceFiling）编辑器的读与写。
   *
   * 写全部是「提议」档（保存整单、选票、移出、作废），只有提交报销走上面的落锤清单。
   * 每次写都返回后端此刻的 `Facts.FilingDetail`，界面据此重置本地草稿——不靠猜。
   */

  /** 单张报销单事实（含明细行）。 */
  async function filing(orderId) {
    return guard(() => client().advanceFiling(orderId, requestId('workspace-filing')))
  }

  /** 本人名下已登记的消费主张（跨单；按 filingId 过滤是 host 的事）。 */
  async function entries() {
    return guard(() => client().entries(requestId('workspace-entries')))
  }

  /** 本人名下票据。 */
  async function invoices() {
    return guard(() => client().invoices(requestId('workspace-invoices')))
  }

  /** 公司抬头与税号（收票表单的默认购买方）。 */
  async function company() {
    return guard(() => client().company(requestId('workspace-company')))
  }

  /*
   * 收票（UC-16-01）与消费登记（UC-02-01）：都是「提议」档，不需要人机确认——
   * 但落库仍由员工在表单里按（host 只在收到表单提交时才调用这两个方法）。
   * 日期由路由层把 `yyyy-MM-dd` 归一成后端要的 ISO 瞬间，这里不猜时区。
   */

  /** 收票：验真并判定准入；被拒时后端给出原因。 */
  async function receiveInvoice(input) {
    return guard(() => client().receiveInvoice(input, requestId('workspace-invoice-receive')))
  }

  /** 纠正票面后重验：只对被拒票据有意义，后端会再判一次。 */
  async function recheckInvoice(invoiceId, input) {
    return guard(() => client().recheckInvoice(invoiceId, input, requestId('workspace-invoice-recheck')))
  }

  /** 在草稿报销单里登记一笔消费。 */
  async function createEntry(filingId, input) {
    return guard(() =>
      client().createEntry({ ...input, filingId }, requestId('workspace-entry-create')),
    )
  }

  /*
   * 流水导入（UC-13-01）：文件原件的解析归服务端。
   *
   * 试算只读、不建批次；导入是落锤，按助手通道的会话内确认走：首次 428 拿服务端摘要，
   * 人点头后带凭据重试。确认凭据绑定文件字节摘要——两次调用之间换了文件，后端会作废。
   */

  /** 试算分类：只读，不落库。 */
  async function previewStatements(file) {
    return guard(() => client().previewStatements(file, requestId('workspace-statements-preview')))
  }

  /**
   * 导入整批流水：首次返回待确认摘要，带确认句柄重试才落库。
   * @param {{ fileName: string, bytes: Uint8Array }} file
   * @param {{ sessionId: string, confirmationId?: string }} options
   */
  async function importStatements(file, { sessionId, confirmationId }) {
    const action = 'importStatements'
    const credential = takeCredential(confirmationId, { sessionId, action })
    try {
      const batch = await client().importStatements(file, credential, requestId('workspace-statements-import'))
      return { ok: true, batch }
    } catch (error) {
      if (error instanceof AgentApiError && error.status === 428) {
        return {
          ok: false,
          needConfirmation: true,
          confirmation: stashConfirmation(error.data?.confirmation, { sessionId, action }),
        }
      }
      throw mapError(error)
    }
  }

  /*
   * 发票记录批量导入（UC-16-01 V7、REV-EXP-59）：与流水导入同一档。
   *
   * 试算只读、不落库；导入是落锤，首次 428 拿服务端摘要，人点头后带凭据重试。
   * 确认凭据绑定文件字节摘要——两次调用之间换了文件，后端会作废。
   */

  /** 试算分类：只读，不落库。 */
  async function previewInvoices(file) {
    return guard(() => client().previewInvoices(file, requestId('workspace-invoices-preview')))
  }

  /**
   * 整批导入发票记录：首次返回待确认摘要，带确认句柄重试才落库。
   * @param {{ fileName: string, bytes: Uint8Array }} file
   * @param {{ sessionId: string, confirmationId?: string }} options
   */
  async function importInvoices(file, { sessionId, confirmationId }) {
    const action = 'importInvoices'
    const credential = takeCredential(confirmationId, { sessionId, action })
    try {
      const batch = await client().importInvoices(file, credential, requestId('workspace-invoices-import'))
      return { ok: true, batch }
    } catch (error) {
      if (error instanceof AgentApiError && error.status === 428) {
        return {
          ok: false,
          needConfirmation: true,
          confirmation: stashConfirmation(error.data?.confirmation, { sessionId, action }),
        }
      }
      throw mapError(error)
    }
  }

  /*
   * 结清/退款与流水匹配的读。
   *
   * 匹配编辑器要两份事实：资金安排（含方向、金额、状态）与候选流水。候选端点只在安排
   * **已声明**时可用（否则后端 400 ARRANGEMENT_NOT_DECLARED），路由层用 `pool()` 如实降级，
   * 不把「读不到候选」编成「没有候选」。
   *
   * 结清/退款（`advanceSettlement`）不需要额外读：任务详情里已有应退金额与收款账号。
   */

  /** 资金安排事实。 */
  async function arrangement(arrangementId) {
    return guard(() => client().arrangement(arrangementId, requestId('workspace-arrangement')))
  }

  /** 匹配候选流水（同对方账号、同基准日期、未被占用）。 */
  async function candidates(arrangementId) {
    return guard(() => client().candidates(arrangementId, requestId('workspace-candidates')))
  }

  /** 整单替换明细与行级配对。 */
  async function saveFilingLines(orderId, lines) {
    return guard(() => client().saveAdvanceFiling(orderId, { lines }, requestId('workspace-filing-save')))
  }

  /** 选入票据：草稿内选入并占用。 */
  async function selectFilingEvidence(orderId, invoiceId) {
    return guard(() =>
      client().selectAdvanceFilingEvidence(orderId, invoiceId, requestId('workspace-filing-select')),
    )
  }

  /** 移出票据：解除全部行级配对并释放占用。 */
  async function removeFilingEvidence(orderId, invoiceId) {
    return guard(() =>
      client().removeAdvanceFilingEvidence(orderId, invoiceId, requestId('workspace-filing-remove')),
    )
  }

  /** 作废报销草稿：释放全部征召占用并留痕。 */
  async function abandonFiling(orderId, reason) {
    return guard(() => client().abandonAdvanceFiling(orderId, reason, requestId('workspace-filing-abandon')))
  }

  async function guard(run) {
    try {
      return await run()
    } catch (error) {
      throw mapError(error)
    }
  }

  return {
    confirm,
    createApplication,
    updateApplication,
    abandonApplication,
    options,
    filing,
    entries,
    invoices,
    company,
    receiveInvoice,
    recheckInvoice,
    createEntry,
    previewStatements,
    importStatements,
    previewInvoices,
    importInvoices,
    arrangement,
    candidates,
    saveFilingLines,
    selectFilingEvidence,
    removeFilingEvidence,
    abandonFiling,
  }
}

/** 助手通道错误 → 工作台错误：保留拒绝原因，不把业务拒绝说成系统故障。 */
function mapError(error) {
  if (error instanceof WorkspaceError) return error
  if (error instanceof AgentApiError) {
    const message = error.message ?? `助手通道拒绝了这次请求（${error.status}）`
    if (error.status === 401) return new WorkspaceError(401, 'agent-token', message, error.data)
    if (error.status === 403) {
      // CONFIRM_CHANNEL_REQUIRED 是「确认只能在页面通道」：这是业务边界，不是故障
      const code = typeof error.code === 'string' ? error.code : 'forbidden'
      return new WorkspaceError(409, code === 'CONFIRM_CHANNEL_REQUIRED' ? 'confirm-page-required' : 'forbidden', message, error.data)
    }
    if (error.status === 404) return new WorkspaceError(404, 'not-found', message, error.data)
    if (error.status === 400) return new WorkspaceError(400, 'business-rejected', message, error.data)
    return new WorkspaceError(502, 'agent-error', message, { status: error.status, code: error.code })
  }
  return new WorkspaceError(502, 'agent-error', String(error?.message ?? error))
}
