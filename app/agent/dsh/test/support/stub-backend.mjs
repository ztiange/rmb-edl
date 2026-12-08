/**
 * 助手通道的测试替身：只实现工作台用到的端点。
 *
 * 用途：`test/routes.test.mjs` 里当后端跑契约测试；也能独立进程跑
 * （`node test/support/stub-backend.mjs --port 8341`）给真实组合验证用。
 *
 * 它不是后端实现：任务、详情、动作都是固定数据；落锤端点故意返回 428（需要确认），
 * 用来验证工作台的「先给摘要、人点头再重试」这条链路。
 */
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'

export const STUB_TASKS = [
  {
    taskId: 101,
    taskType: 'advanceApproval',
    taskName: '张伟 · 差旅备用金 3,500',
    description: '备用金申请审批',
    status: 'processing',
    since: '2026-12-06T08:00:00Z',
    sourceKind: 'process',
    targetType: 'rmb.domain.authorder.ExpenseApplicationApproval',
    targetId: 9001,
    declaration: null,
  },
  {
    taskId: 102,
    taskType: 'advanceDraft',
    taskName: '备用金申请待提交',
    description: '备用金申请草稿待填写并提交',
    status: 'processing',
    since: '2026-12-06T09:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.authorder.AdvanceApplication',
    targetId: 9002,
    declaration: 'AdvanceDraftTask',
  },
  {
    taskId: 103,
    taskType: 'incomeTransfer',
    taskName: '未接入的任务类型',
    description: null,
    status: 'processing',
    since: '2026-12-06T10:00:00Z',
    sourceKind: 'case',
    targetType: null,
    targetId: null,
    declaration: null,
  },
  {
    taskId: 104,
    taskType: 'filingDraft',
    taskName: '备用金报销填报（草稿）',
    description: '引用已放款备用金整单填报消费与票据',
    status: 'processing',
    since: '2026-12-06T11:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.reimbursement.ReimbursementOrder',
    targetId: 9301,
    declaration: 'FilingDraftTask',
  },
  {
    taskId: 105,
    taskType: 'advanceBalance',
    taskName: '李四 · 备用金余额 1,200',
    description: '已放款备用金仍有余额，可继续报销或发起结清',
    status: 'processing',
    since: '2026-12-06T12:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.authorder.AdvanceApplication',
    targetId: 9402,
    declaration: 'AdvanceBalanceTask',
  },
  {
    taskId: 106,
    taskType: 'advanceRefund',
    taskName: '备用金退款待办理',
    description: '退款安排已发起，待借款人声明已办理',
    status: 'processing',
    since: '2026-12-06T13:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.fundexecution.FundArrangement',
    targetId: 9503,
    declaration: 'AdvanceRefundTask',
  },
  {
    taskId: 107,
    taskType: 'arrangementPending',
    taskName: '付款安排待声明',
    description: '出纳网银办理后声明已办理',
    status: 'processing',
    since: '2026-12-06T14:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.fundexecution.FundArrangement',
    targetId: 9501,
    declaration: 'ArrangementTask',
  },
  {
    taskId: 108,
    taskType: 'arrangementMatching',
    taskName: '付款安排待匹配流水',
    description: '已声明，待出纳核对到账流水',
    status: 'processing',
    since: '2026-12-06T15:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.fundexecution.FundArrangement',
    targetId: 9502,
    declaration: 'ArrangementTask',
  },
  {
    taskId: 109,
    taskType: 'arrangementPending',
    taskName: '退款安排待声明（出纳侧）',
    description: '退款须由借款员工本人在结清页声明，出纳不代声明',
    status: 'processing',
    since: '2026-12-06T16:00:00Z',
    sourceKind: 'case',
    targetType: 'rmb.domain.fundexecution.FundArrangement',
    targetId: 9503,
    declaration: 'ArrangementTask',
  },
]

/** 报销填报单号（任务 104 的办理对象）。 */
export const STUB_FILING_ID = 9301

/** 有余额的备用金申请（任务 105 的办理对象、任务 106 的结清来源）。 */
export const STUB_BALANCE_ID = 9402

/** 付款安排：待声明（任务 107）。 */
export const STUB_PENDING_ARRANGEMENT_ID = 9501

/** 付款安排：已声明、待匹配（任务 108），候选流水净额等于安排金额。 */
export const STUB_MATCHING_ARRANGEMENT_ID = 9502

/** 退款安排：借款员工待声明（任务 106、109）。 */
export const STUB_REFUND_ARRANGEMENT_ID = 9503

/** 消费明细：本单两条、别的单一条（验证 host 按 filingId 过滤）。 */
const ENTRIES = [
  {
    id: 8001,
    filingId: STUB_FILING_ID,
    occurredAt: '2026-12-02T10:00:00Z',
    amount: '300.00',
    currency: 'CNY',
    scene: '差旅',
    expenseType: 'travel',
    paymentMethod: 'card',
    actions: [],
  },
  {
    id: 8002,
    filingId: STUB_FILING_ID,
    occurredAt: '2026-12-03T10:00:00Z',
    amount: '200.00',
    currency: 'CNY',
    scene: '餐饮',
    expenseType: 'meal',
    paymentMethod: 'cash',
    actions: [],
  },
  {
    id: 8003,
    filingId: 9999,
    occurredAt: '2026-12-04T10:00:00Z',
    amount: '100.00',
    currency: 'CNY',
    scene: '办公',
    expenseType: 'office',
    paymentMethod: 'card',
    actions: [],
  },
]

/** 票据：一张可自由选入、一张被别的单占用、一张未准入、一张开局就选入本单。 */
const INVOICES = [
  {
    id: 7001,
    invoiceNo: 'INV-7001',
    invoiceCode: 'C1',
    issuedAt: '2026-12-01T00:00:00Z',
    faceAmount: '500.00',
    faceCurrency: 'CNY',
    status: 'admitted',
    rejectionReason: null,
    takenByOther: false,
    actions: [],
  },
  {
    id: 7002,
    invoiceNo: 'INV-7002',
    invoiceCode: 'C2',
    issuedAt: '2026-12-01T00:00:00Z',
    faceAmount: '400.00',
    faceCurrency: 'CNY',
    status: 'admitted',
    rejectionReason: null,
    takenByOther: true,
    actions: [],
  },
  {
    id: 7003,
    invoiceNo: 'INV-7003',
    invoiceCode: 'C3',
    issuedAt: '2026-12-01T00:00:00Z',
    faceAmount: '100.00',
    faceCurrency: 'CNY',
    status: 'rejected',
    rejectionReason: '抬头不符',
    takenByOther: false,
    actions: [],
  },
  {
    id: 7004,
    invoiceNo: 'INV-7004',
    invoiceCode: 'C4',
    issuedAt: '2026-12-01T00:00:00Z',
    faceAmount: '300.00',
    faceCurrency: 'CNY',
    status: 'admitted',
    rejectionReason: null,
    takenByOther: false,
    actions: [],
  },
]

/**
 * 待匹配安排的候选流水：同方向两笔、反方向一笔。
 * 净额 = 500.00 + 300.00 − 200.00 = 600.00，与安排金额相等（人工/自动匹配的主路径）。
 */
const STATEMENTS = [
  {
    id: 6001,
    bankRef: 'BK-6001',
    counterpartyAccount: '6228 4800 1234',
    counterpartyName: '张三',
    amount: '500.00',
    currency: 'CNY',
    fundDirection: 'payment',
    occurredAt: '2026-12-05T09:00:00Z',
  },
  {
    id: 6002,
    bankRef: 'BK-6002',
    counterpartyAccount: '6228 4800 1234',
    counterpartyName: '张三',
    amount: '300.00',
    currency: 'CNY',
    fundDirection: 'payment',
    occurredAt: '2026-12-05T10:00:00Z',
  },
  {
    id: 6003,
    bankRef: 'BK-6003',
    counterpartyAccount: '6228 4800 1234',
    counterpartyName: '张三',
    amount: '200.00',
    currency: 'CNY',
    fundDirection: 'refund',
    occurredAt: '2026-12-05T11:00:00Z',
  },
]

/** 待匹配安排的金额（净额须与它相等）。 */
const MATCH_AMOUNT = '600.00'

/** 有余额申请的退款金额（等于往来余额，由服务端按余额生成）。 */
const REFUND_AMOUNT = '1200.00'

/** 草稿期的报销填报可办动作（与后端 Actions.forFiling 同一档）。 */
const FILING_ACTIONS = [
  { action: 'selectAdvanceFilingEvidence', label: '选入票据', requiresConfirmation: false },
  { action: 'pairAdvanceFilingEvidence', label: '配对票据', requiresConfirmation: false },
  { action: 'unpairAdvanceFilingEvidence', label: '解除配对', requiresConfirmation: false },
  { action: 'removeAdvanceFilingEvidence', label: '移出票据', requiresConfirmation: false },
  { action: 'saveAdvanceFiling', label: '保存填报', requiresConfirmation: false },
  { action: 'submitAdvanceFiling', label: '提交报销', requiresConfirmation: true },
  { action: 'abandonAdvanceFiling', label: '作废', requiresConfirmation: false },
]

/** 审批类事实（Facts.Approval 的形状）。 */
const APPROVAL = {
  id: 9001,
  applicantId: 'E1001',
  applicantName: '张三',
  purpose: '差旅备用金',
  costCenter: 'CC-RD-PLATFORM',
  costCenterName: '研发中心-平台组',
  amount: '3500.00',
  currency: 'CNY',
  roundNo: 1,
  dutyCode: 'financeApproval',
  submittedAt: '2026-12-06T08:00:00Z',
  outcome: 'PENDING',
  decisionComment: null,
  decidedAt: null,
  actions: {
    actions: [
      { action: 'approve', label: '批准', requiresConfirmation: true },
      { action: 'reject', label: '驳回', requiresConfirmation: true },
    ],
    blockedReason: null,
  },
}

/** 草稿类事实（Facts.Application 的形状）。 */
const APPLICATION = {
  id: 9002,
  purpose: '客户拜访差旅',
  costCenter: 'CC-RD-PLATFORM',
  costCenterName: '研发中心-平台组',
  amount: '1500.00',
  currency: 'CNY',
  balance: null,
  status: 'draft',
  receivingAccountNo: '6222 0202 0000 1234',
  receivingAccountName: '张三',
  draftedAt: '2026-12-06T09:00:00Z',
  submittedAt: null,
  effectiveAt: null,
  approvalId: null,
  approvalOutcome: null,
  approvalComment: null,
  approvalDecidedAt: null,
  actions: {
    actions: [
      { action: 'update', label: '修改草稿', requiresConfirmation: false },
      { action: 'submit', label: '提交审批', requiresConfirmation: true },
      { action: 'abandon', label: '作废', requiresConfirmation: false },
    ],
    blockedReason: null,
  },
}

/**
 * 本人备用金申请（Facts.Application 的形状），按 id 倒序。
 * 两笔同名事由用来验证「按稳定 id 引用，而不是按列表下标或同名文字」。
 */
export const STUB_APPLICATIONS = [
  {
    ...APPLICATION,
    id: 9003,
    purpose: '上海展会差旅',
    amount: '4200.00',
    status: 'pending',
    submittedAt: '2026-12-05T09:00:00Z',
    actions: { actions: [], blockedReason: '已提交，等待审批' },
  },
  { ...APPLICATION },
]

/**
 * 起一个 stub 助手通道。
 * @param {{ token?: string|null, port?: number, confirmMode?: 'in-chat'|'direct'|'page', pools?: 'ok'|'forbidden', now?: () => string }} [options]
 */
export async function startStubBackend({
  token = 'agt_test_token',
  port = 0,
  confirmMode = 'in-chat',
  pools = 'ok',
  now = () => '2026-12-07T05:00:00Z',
} = {}) {
  /** @type {string[]} */
  const log = []
  /** @type {Map<string, {action: string, objectId: number}>} */
  const proposals = new Map()
  /** 报销填报的可变状态；用例开头用 reset() 复位，互不串。 */
  let filing = initialFiling()
  /** 资金侧的可变状态（声明 / 匹配 / 退款结清）；同样由 reset() 复位。 */
  let fund = initialFund()
  /** 人工匹配收到的请求体：测试据此确认 statementIds 原样到了后端。 */
  const manualBodies = []
  /** 模拟令牌过期／被撤销：置 false 后所有端点回 401。 */
  let tokenValid = true

  function initialFiling() {
    return {
      status: 'draft',
      abandonedAt: null,
      abandonReason: null,
      selected: [7004],
      lines: [{ id: 501, entryId: 8001, pairedInvoiceIds: [7004], reimburseAmount: '300.00' }],
      nextLineId: 502,
    }
  }

  function initialFund() {
    return { pendingDeclared: false, matchingMatched: false, refundInitiated: false, refundDeclared: false }
  }

  /** 余额申请事实：actions 随退款是否发起而变（与后端 Actions.forAdvanceBalance 同档）。 */
  function balanceApplication() {
    return {
      ...APPLICATION,
      id: STUB_BALANCE_ID,
      purpose: '客户拜访差旅',
      costCenter: 'CC-RD-PLATFORM',
      costCenterName: '研发中心-平台组',
      amount: REFUND_AMOUNT,
      currency: 'CNY',
      balance: REFUND_AMOUNT,
      status: 'disbursed',
      receivingAccountNo: '6222 0202 0000 1234',
      receivingAccountName: '李四',
      draftedAt: '2026-12-04T08:00:00Z',
      submittedAt: '2026-12-04T09:00:00Z',
      effectiveAt: '2026-12-04T12:00:00Z',
      approvalId: 9004,
      approvalOutcome: 'APPROVED',
      approvalComment: '同意',
      approvalDecidedAt: '2026-12-04T11:00:00Z',
      actions: fund.refundInitiated
        ? { actions: [], blockedReason: '已放款，当前有其他在办事项或结算安排' }
        : {
            actions: [
              { action: 'createAdvanceFiling', label: '继续报销', requiresConfirmation: false },
              { action: 'initiateRefund', label: '发起结清退款', requiresConfirmation: true },
            ],
            blockedReason: null,
          },
    }
  }

  /** 退款结清事实（Facts.RefundSettlement 的形状）；未发起时没有 declareRefund。 */
  function settlementSnapshot() {
    const actions = !fund.refundInitiated
      ? { actions: [], blockedReason: '尚未发起退款结清' }
      : fund.refundDeclared
        ? { actions: [], blockedReason: '退款安排已声明或已匹配' }
        : {
            actions: [{ action: 'declareRefund', label: '声明退款已办理', requiresConfirmation: true }],
            blockedReason: null,
          }
    return {
      applicationId: STUB_BALANCE_ID,
      applicantName: '李四',
      applicantEmployeeId: 'E1002',
      purpose: '客户拜访差旅',
      costCenter: 'CC-RD-PLATFORM',
      costCenterName: '研发中心-平台组',
      amount: REFUND_AMOUNT,
      currency: 'CNY',
      companyName: '示例科技有限公司',
      companyAccountNo: '1109 0100 8888 6666',
      requestedAt: fund.refundInitiated ? '2026-12-06T13:00:00Z' : null,
      actions,
    }
  }

  /** 资金安排事实（Facts.Arrangement 的形状）；未登记的安排返回 null。 */
  function arrangementFacts(id) {
    if (id === STUB_PENDING_ARRANGEMENT_ID) {
      const declared = fund.pendingDeclared
      return {
        id,
        sourceId: 9403,
        sourceType: 'rmb.domain.reimbursement.ReimbursementOrder',
        sourceDescription: '直报报销单 #9403',
        fundDirection: 'payment',
        counterpartyAccount: '6228 4800 1234',
        amount: '1500.00',
        currency: 'CNY',
        matchingDate: '2026-12-06',
        status: declared ? 'declared' : 'pending',
        declaredBy: declared ? '李四' : null,
        declaredAt: declared ? '2026-12-06T14:30:00Z' : null,
        actions: declared
          ? {
              actions: [
                { action: 'matchAuto', label: '自动匹配流水', requiresConfirmation: true },
                { action: 'matchManual', label: '人工匹配流水', requiresConfirmation: true },
              ],
              blockedReason: null,
            }
          : {
              actions: [{ action: 'declare', label: '声明已办理', requiresConfirmation: true }],
              blockedReason: null,
            },
      }
    }
    if (id === STUB_MATCHING_ARRANGEMENT_ID) {
      return {
        id,
        sourceId: STUB_BALANCE_ID,
        sourceType: 'rmb.domain.authorder.AdvanceApplication',
        sourceDescription: '备用金放款 · 申请 #9402',
        fundDirection: 'payment',
        counterpartyAccount: '6228 4800 1234',
        amount: MATCH_AMOUNT,
        currency: 'CNY',
        matchingDate: '2026-12-05',
        status: fund.matchingMatched ? 'matched' : 'declared',
        declaredBy: '李四',
        declaredAt: '2026-12-06T10:00:00Z',
        actions: fund.matchingMatched
          ? { actions: [], blockedReason: '已匹配；如需改配，先解除原匹配' }
          : {
              actions: [
                { action: 'matchAuto', label: '自动匹配流水', requiresConfirmation: true },
                { action: 'matchManual', label: '人工匹配流水', requiresConfirmation: true },
              ],
              blockedReason: null,
            },
      }
    }
    if (id === STUB_REFUND_ARRANGEMENT_ID) {
      return {
        id,
        sourceId: STUB_BALANCE_ID,
        sourceType: 'rmb.domain.authorder.AdvanceApplication',
        sourceDescription: '备用金退款 · 申请 #9402',
        fundDirection: 'refund',
        counterpartyAccount: '1109 0100 8888 6666',
        amount: REFUND_AMOUNT,
        currency: 'CNY',
        matchingDate: '2026-12-06',
        status: fund.refundDeclared ? 'declared' : 'pending',
        declaredBy: fund.refundDeclared ? '李四' : null,
        declaredAt: fund.refundDeclared ? '2026-12-06T17:00:00Z' : null,
        // 退款声明归借款员工本人，出纳侧不给 declare（与后端 Actions.forArrangement 一致）
        actions: { actions: [], blockedReason: '退款由借款员工本人在结清页声明，出纳不代声明' },
      }
    }
    return null
  }

  /** 净额（分）：同方向为正、反方向为负；不认识的流水返回 null。 */
  function netCentsOf(ids, direction) {
    let cents = 0
    for (const id of ids) {
      const statement = STATEMENTS.find((item) => item.id === id)
      if (statement === undefined) return null
      const own = Math.round(Number(statement.amount) * 100)
      cents += statement.fundDirection === direction ? own : -own
    }
    return cents
  }

  function matchSnapshot(groupId, arrangementId, ids, direction) {
    const cents = netCentsOf(ids, direction) ?? 0
    return {
      id: groupId,
      arrangementId,
      netAmount: (cents / 100).toFixed(2),
      currency: 'CNY',
      statements: STATEMENTS.filter((item) => ids.includes(item.id)),
      matchedBy: '李四',
      matchedAt: now(),
      actions: {
        actions: [{ action: 'release', label: '解除匹配', requiresConfirmation: true }],
        blockedReason: null,
      },
    }
  }

  function refOf(id) {
    const invoice = INVOICES.find((item) => item.id === id)
    return { id, invoiceNo: invoice?.invoiceNo ?? null, invoiceCode: invoice?.invoiceCode ?? null }
  }

  function filingActions() {
    if (filing.status !== 'draft') {
      return { actions: [], blockedReason: `报销单状态是 ${filing.status}，不能再改` }
    }
    return { actions: FILING_ACTIONS, blockedReason: null }
  }

  /** Facts.Filing 的形状（Facts.FilingDetail.filing）。 */
  function snapshot() {
    const paired = new Set()
    let total = 0
    for (const line of filing.lines) {
      total += Number(line.reimburseAmount)
      for (const id of line.pairedInvoiceIds) paired.add(id)
    }
    return {
      id: STUB_FILING_ID,
      purpose: '客户拜访差旅报销',
      costCenter: 'CC-RD-PLATFORM',
      costCenterName: '研发中心-平台组',
      status: filing.status,
      roundNo: 1,
      currency: 'CNY',
      receivingAccountNo: '6222 0202 0000 1234',
      receivingAccountName: '张三',
      reimburseTotal: total.toFixed(2),
      lineCount: filing.lines.length,
      submittedAt: filing.status === 'submitted' ? now() : null,
      effectiveAt: null,
      rejectedAt: null,
      rejectReason: null,
      abandonedAt: filing.abandonedAt,
      abandonReason: filing.abandonReason,
      selectedInvoices: filing.selected.map(refOf),
      unpairedInvoices: filing.selected.filter((id) => !paired.has(id)).map(refOf),
      lines: filing.lines.map((line) => {
        const entry = ENTRIES.find((item) => item.id === line.entryId)
        return {
          id: line.id,
          entryId: line.entryId,
          occurredAt: entry?.occurredAt ?? null,
          amount: entry?.amount ?? null,
          currency: entry?.currency ?? null,
          scene: entry?.scene ?? null,
          expenseType: entry?.expenseType ?? null,
          paymentMethod: entry?.paymentMethod ?? null,
          reimburseAmount: line.reimburseAmount,
          invoices: line.pairedInvoiceIds.map(refOf),
        }
      }),
      actions: filingActions(),
    }
  }

  /** Facts.EntryList.items：used = 已被某一行用掉。 */
  function entryFacts() {
    return ENTRIES.map((entry) => ({
      ...entry,
      used: filing.lines.some((line) => line.entryId === entry.id),
    }))
  }

  /** Facts.InvoiceList.items：occupied 含本单自己选中的（后端口径）。 */
  function invoiceFacts() {
    return INVOICES.map((invoice) => ({
      id: invoice.id,
      invoiceNo: invoice.invoiceNo,
      invoiceCode: invoice.invoiceCode,
      issuedAt: invoice.issuedAt,
      faceAmount: invoice.faceAmount,
      faceCurrency: invoice.faceCurrency,
      status: invoice.status,
      occupied: invoice.takenByOther || filing.selected.includes(invoice.id),
      rejectionReason: invoice.rejectionReason,
      actions: invoice.actions,
    }))
  }

  async function bodyOf(req) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const text = Buffer.concat(chunks).toString('utf8')
    if (text.trim() === '') return {}
    try {
      return JSON.parse(text)
    } catch {
      return {}
    }
  }

  /** 整单替换明细与行级配对（后端口径：先删后加，行 id 会变）。 */
  async function saveFiling(req, json) {
    const body = await bodyOf(req)
    const lines = Array.isArray(body.lines) ? body.lines : null
    if (lines === null) return json(400, { code: 'BAD_REQUEST', message: 'lines 必须是数组' })
    const seenEntries = new Set()
    const seenInvoices = new Set()
    const next = []
    for (const [index, raw] of lines.entries()) {
      const row = index + 1
      const entryId = Number(raw?.entryId)
      const entry = ENTRIES.find((item) => item.id === entryId && item.filingId === STUB_FILING_ID)
      if (entry === undefined) {
        return json(400, { code: 'ENTRY_NOT_FOUND', message: `第 ${row} 行的消费不在本单名下` })
      }
      if (seenEntries.has(entryId)) {
        return json(400, { code: 'ENTRY_REUSED', message: `消费 ${entryId} 被用了两次` })
      }
      seenEntries.add(entryId)
      const paired = Array.isArray(raw?.pairedInvoiceIds) ? raw.pairedInvoiceIds.map(Number) : []
      if (paired.length === 0) {
        return json(400, { code: 'LINE_REQUIRED', message: `第 ${row} 行至少要配一张票据` })
      }
      for (const invoiceId of paired) {
        if (!filing.selected.includes(invoiceId)) {
          return json(400, { code: 'INVOICE_NOT_SELECTED', message: `票据 ${invoiceId} 还没选入本单` })
        }
        if (seenInvoices.has(invoiceId)) {
          return json(400, { code: 'INVOICE_REUSED', message: `票据 ${invoiceId} 被配了两次` })
        }
        seenInvoices.add(invoiceId)
      }
      const given = raw?.reimburseAmount
      const amount = given === null || given === undefined || given === '' ? entry.amount : String(given)
      next.push({ id: filing.nextLineId++, entryId, pairedInvoiceIds: paired, reimburseAmount: amount })
    }
    filing.lines = next
    return json(200, { asOf: now(), filing: snapshot() })
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      try {
        res.statusCode = 500
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ code: 'STUB_ERROR', message: String(error?.message ?? error) }))
      } catch {
        // 响应已发出就算了
      }
    })
  })

  async function handle(req, res) {
    const url = new URL(String(req.url), 'http://localhost')
    const method = String(req.method ?? 'GET').toUpperCase()
    log.push(`${method} ${url.pathname}`)
    const json = (status, body) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(body))
    }
    const auth = req.headers.authorization
    if (token !== null && (!tokenValid || auth !== `Bearer ${token}`)) {
      return json(401, tokenValid
        ? { code: 'UNAUTHENTICATED', message: '令牌缺失或不匹配' }
        : { code: 'TOKEN_EXPIRED', message: '令牌已过期或被撤销' })
    }

    // in-chat 档第一次 428 + 摘要，带确认头重试才执行；direct 直接执行；page 一律拒绝
    const requireConfirm = (proposal, run) => {
      if (confirmMode === 'page') {
        return json(403, { code: 'CONFIRM_CHANNEL_REQUIRED', message: '确认须由员工在系统页面完成' })
      }
      if (confirmMode === 'direct') return run()
      const header = String(req.headers['x-rmb-confirm'] ?? '').trim()
      if (header === '') {
        const proposalId = `cfm_${proposals.size + 1}`
        proposals.set(proposalId, { action: proposal.action, objectId: proposal.objectId })
        return json(428, {
          code: 'CONFIRM_IN_CHAT_REQUIRED',
          message: '这一步需要员工确认',
          confirmation: {
            proposalId,
            ...proposal,
            expiresAt: new Date(Date.now() + 120_000).toISOString(),
            confirmHeader: 'X-RMB-Confirm',
          },
        })
      }
      if (!proposals.delete(header)) {
        return json(403, { code: 'CONFIRMATION_INVALID', message: '确认凭据无效或已用过' })
      }
      return run()
    }

    if (url.pathname === '/api/agent/me') {
      return json(200, {
        accountId: 'E1002', employeeId: 'E1002', employeeName: '李四',
        scopes: ['read', 'propose'], agentSessionId: 'dsh-1',
        tokenExpiresAt: '2099-01-01T00:00:00Z',
        confirmation: confirmMode === 'direct' ? 'direct' : confirmMode === 'in-chat' ? 'in-chat' : 'page',
        asOf: now(),
      })
    }
    if (url.pathname === '/api/agent/work') return json(200, { asOf: now(), items: STUB_TASKS })
    if (url.pathname === '/api/agent/applications/options') {
      return json(200, {
        asOf: now(), employeeId: 'E1001', employeeName: '张三',
        receivingAccountNo: '6222 0202 0000 1234', receivingAccountName: '张三',
        costCenters: [{ code: 'CC-RD-PLATFORM', name: '研发中心-平台组' }],
        singleLimit: '10000.00', outstandingCountLimit: 3, outstandingAmountLimit: '30000.00',
      })
    }
    // 本人申请列表：offset 分页，不返回总数，只看 hasMore（与后端同口径）
    if (url.pathname === '/api/agent/applications' && method === 'GET') {
      const page = Number(url.searchParams.get('page') ?? 0)
      const size = Number(url.searchParams.get('size') ?? 20)
      const safePage = Number.isSafeInteger(page) && page >= 0 ? page : 0
      const safeSize = Number.isSafeInteger(size) && size >= 1 ? Math.min(size, 200) : 20
      const start = safePage * safeSize
      const items = STUB_APPLICATIONS.slice(start, start + safeSize)
      return json(200, {
        asOf: now(),
        page: safePage,
        size: safeSize,
        hasMore: start + items.length < STUB_APPLICATIONS.length,
        items,
      })
    }
    if (url.pathname === '/api/agent/applications' && method === 'POST') {
      return json(200, { ...APPLICATION, id: 9100 })
    }
    const applicationMatch = url.pathname.match(/^\/api\/agent\/applications\/(\d+)$/)
    if (applicationMatch !== null && method === 'GET') {
      const id = Number(applicationMatch[1])
      const application = id === STUB_BALANCE_ID
        ? balanceApplication()
        : STUB_APPLICATIONS.find((item) => item.id === id)
      if (application === undefined) {
        return json(404, { code: 'APPLICATION_NOT_FOUND', message: '申请不存在或不在本人名下' })
      }
      return json(200, { asOf: now(), application })
    }
    if (applicationMatch !== null && (method === 'PUT')) return json(200, { ...APPLICATION, id: Number(applicationMatch[1]) })
    const abandonMatch = url.pathname.match(/^\/api\/agent\/applications\/(\d+)\/abandon$/)
    if (abandonMatch !== null && method === 'POST') {
      return json(200, { ...APPLICATION, id: Number(abandonMatch[1]), status: 'abandoned' })
    }

    // 候选池：读本人消费与票据（助手通道按 fileDirect 授权，备用金填报只持 fileAdvance 时会 403）
    if (url.pathname === '/api/agent/entries' && method === 'GET') {
      if (pools === 'forbidden') return json(403, { code: 'FORBIDDEN', message: '没有直报填报权限' })
      return json(200, { asOf: now(), items: entryFacts() })
    }
    if (url.pathname === '/api/agent/invoices' && method === 'GET') {
      if (pools === 'forbidden') return json(403, { code: 'FORBIDDEN', message: '没有直报填报权限' })
      return json(200, { asOf: now(), items: invoiceFacts() })
    }

    // 报销填报（advanceFiling）
    const filingPath = url.pathname.match(/^\/api\/agent\/advance-filings\/(\d+)$/)
    if (filingPath !== null) {
      if (Number(filingPath[1]) !== STUB_FILING_ID) {
        return json(404, { code: 'FILING_NOT_FOUND', message: '报销单不存在或不在本人名下' })
      }
      if (method === 'GET') return json(200, { asOf: now(), filing: snapshot() })
      if (method === 'PUT') return saveFiling(req, json)
      return json(405, { code: 'METHOD_NOT_ALLOWED', message: method })
    }
    const evidencePath = url.pathname.match(/^\/api\/agent\/advance-filings\/(\d+)\/evidences\/(\d+)(?:\/select)?$/)
    if (evidencePath !== null) {
      if (Number(evidencePath[1]) !== STUB_FILING_ID) {
        return json(404, { code: 'FILING_NOT_FOUND', message: '报销单不存在或不在本人名下' })
      }
      const invoiceId = Number(evidencePath[2])
      const invoice = INVOICES.find((item) => item.id === invoiceId)
      if (invoice === undefined) return json(404, { code: 'INVOICE_NOT_FOUND', message: '票据不存在' })
      const selecting = url.pathname.endsWith('/select')
      if (selecting && method === 'POST') {
        if (invoice.status !== 'admitted') {
          return json(400, { code: 'INVOICE_NOT_ADMITTED', message: '票据须已准入才能选入' })
        }
        if (invoice.takenByOther) {
          return json(400, { code: 'INVOICE_OCCUPIED', message: '票据已被其他报销单选入' })
        }
        if (filing.selected.includes(invoiceId)) {
          return json(400, { code: 'INVOICE_ALREADY_SELECTED', message: '票据已经在本单里' })
        }
        filing.selected = [...filing.selected, invoiceId]
        return json(200, { asOf: now(), filing: snapshot() })
      }
      if (!selecting && method === 'DELETE') {
        if (!filing.selected.includes(invoiceId)) {
          return json(400, { code: 'INVOICE_NOT_SELECTED', message: '票据不在本单里' })
        }
        filing.selected = filing.selected.filter((id) => id !== invoiceId)
        filing.lines = filing.lines.map((line) => ({
          ...line,
          pairedInvoiceIds: line.pairedInvoiceIds.filter((id) => id !== invoiceId),
        }))
        return json(200, { asOf: now(), filing: snapshot() })
      }
      return json(405, { code: 'METHOD_NOT_ALLOWED', message: method })
    }
    const filingAbandon = url.pathname.match(/^\/api\/agent\/advance-filings\/(\d+)\/abandon$/)
    if (filingAbandon !== null && method === 'POST') {
      const body = await bodyOf(req)
      const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
      if (reason === '') return json(400, { code: 'REASON_REQUIRED', message: '作废要写原因' })
      filing.status = 'abandoned'
      filing.abandonReason = reason
      filing.abandonedAt = now()
      return json(200, { asOf: now(), filing: snapshot() })
    }
    const filingSubmit = url.pathname.match(/^\/api\/agent\/advance-filings\/(\d+)\/submit$/)
    if (filingSubmit !== null && method === 'POST') {
      if (confirmMode === 'page') {
        return json(403, { code: 'CONFIRM_CHANNEL_REQUIRED', message: '确认须由员工在系统页面完成' })
      }
      if (confirmMode === 'direct') {
        filing.status = 'submitted'
        return json(200, { asOf: now(), filing: snapshot() })
      }
      const header = String(req.headers['x-rmb-confirm'] ?? '').trim()
      const current = snapshot()
      if (header === '') {
        const proposalId = `cfm_${proposals.size + 1}`
        proposals.set(proposalId, { action: 'submitAdvanceFiling', objectId: STUB_FILING_ID })
        return json(428, {
          code: 'CONFIRM_IN_CHAT_REQUIRED',
          message: '这一步需要员工确认',
          confirmation: {
            proposalId,
            action: 'submitAdvanceFiling',
            objectType: 'advanceFiling',
            objectId: STUB_FILING_ID,
            title: '提交备用金填报',
            items: [
              { label: '报销单', value: `#${STUB_FILING_ID}` },
              { label: '报销金额', value: `${current.reimburseTotal} ${current.currency}` },
              {
                label: '明细/票据',
                value: `${current.lineCount} 行 / 已选 ${current.selectedInvoices.length} 张（未配对 ${current.unpairedInvoices.length} 张）`,
              },
            ],
            expiresAt: new Date(Date.now() + 120_000).toISOString(),
            confirmHeader: 'X-RMB-Confirm',
          },
        })
      }
      if (!proposals.delete(header)) {
        return json(403, { code: 'CONFIRMATION_INVALID', message: '确认凭据无效或已用过' })
      }
      filing.status = 'submitted'
      return json(200, { asOf: now(), filing: snapshot() })
    }

    // ---- 结清/退款（UC-01-03）与流水匹配（UC-13-02）----
    const arrangementPath = url.pathname.match(/^\/api\/agent\/arrangements\/(\d+)$/)
    if (arrangementPath !== null && method === 'GET') {
      const facts = arrangementFacts(Number(arrangementPath[1]))
      if (facts === null) return json(404, { code: 'ARRANGEMENT_NOT_FOUND', message: '资金安排不存在' })
      return json(200, { asOf: now(), arrangement: facts })
    }
    const candidatesPath = url.pathname.match(/^\/api\/agent\/arrangements\/(\d+)\/candidates$/)
    if (candidatesPath !== null && method === 'GET') {
      const facts = arrangementFacts(Number(candidatesPath[1]))
      if (facts === null) return json(404, { code: 'ARRANGEMENT_NOT_FOUND', message: '资金安排不存在' })
      if (facts.status === 'pending') {
        return json(400, { code: 'ARRANGEMENT_NOT_DECLARED', message: '安排尚未声明已办理，不能发起匹配' })
      }
      // 退款安排的候选不展开：主路径是出纳核对付款流水
      return json(200, {
        asOf: now(),
        items: facts.fundDirection === 'payment' ? STATEMENTS.map((item) => ({ ...item })) : [],
      })
    }
    const arrangementDeclare = url.pathname.match(/^\/api\/agent\/arrangements\/(\d+)\/declare$/)
    if (arrangementDeclare !== null && method === 'POST') {
      const id = Number(arrangementDeclare[1])
      const facts = arrangementFacts(id)
      if (facts === null) return json(404, { code: 'ARRANGEMENT_NOT_FOUND', message: '资金安排不存在' })
      if (facts.fundDirection === 'refund') {
        return json(403, {
          code: 'REFUND_DECLARATION_BY_OWNER_ONLY',
          message: '退款办理声明须由借款员工本人在结清页办理，出纳不代声明',
        })
      }
      if (facts.status !== 'pending') {
        return json(400, { code: 'ARRANGEMENT_ALREADY_DECLARED', message: '安排已声明过' })
      }
      return requireConfirm(
        {
          action: 'declare',
          objectType: 'arrangement',
          objectId: id,
          title: '声明资金安排已办理',
          items: [
            { label: '资金安排', value: `#${id}` },
            { label: '方向', value: 'payment' },
            { label: '金额', value: `${facts.amount} ${facts.currency}` },
          ],
        },
        () => {
          fund.pendingDeclared = true
          return json(200, { asOf: now(), arrangement: arrangementFacts(id) })
        },
      )
    }
    if (url.pathname === '/api/agent/matches/auto' && method === 'POST') {
      const body = await bodyOf(req)
      const id = Number(body.arrangementId)
      const facts = arrangementFacts(id)
      if (facts === null) return json(404, { code: 'ARRANGEMENT_NOT_FOUND', message: '资金安排不存在' })
      if (facts.status === 'pending') {
        return json(400, { code: 'ARRANGEMENT_NOT_DECLARED', message: '安排尚未声明已办理，不能发起匹配' })
      }
      if (facts.status !== 'declared') {
        return json(400, { code: 'ARRANGEMENT_ALREADY_MATCHED', message: '安排已匹配' })
      }
      // 自动匹配：候选全选后净额必须正好等于安排金额，否则不产生部分匹配
      const ids = STATEMENTS.map((item) => item.id)
      if (netCentsOf(ids, facts.fundDirection) !== Math.round(Number(facts.amount) * 100)) {
        return json(400, { code: 'MATCH_NET_MISMATCH', message: '候选流水没有净额等于安排金额的组合' })
      }
      return requireConfirm(
        {
          action: 'matchAuto',
          objectType: 'arrangement',
          objectId: id,
          title: '自动匹配银行流水',
          items: [
            { label: '资金安排', value: `#${id}` },
            { label: '金额', value: `${facts.amount} ${facts.currency}` },
            { label: '匹配规则', value: '候选内按净额自动选取，不产生部分匹配' },
          ],
        },
        () => {
          if (id === STUB_MATCHING_ARRANGEMENT_ID) fund.matchingMatched = true
          return json(200, matchSnapshot(9601, id, ids, facts.fundDirection))
        },
      )
    }
    if (url.pathname === '/api/agent/matches/manual' && method === 'POST') {
      const body = await bodyOf(req)
      manualBodies.push(body)
      const id = Number(body.arrangementId)
      const facts = arrangementFacts(id)
      if (facts === null) return json(404, { code: 'ARRANGEMENT_NOT_FOUND', message: '资金安排不存在' })
      if (facts.status === 'pending') {
        return json(400, { code: 'ARRANGEMENT_NOT_DECLARED', message: '安排尚未声明已办理，不能发起匹配' })
      }
      if (facts.status !== 'declared') {
        return json(400, { code: 'ARRANGEMENT_ALREADY_MATCHED', message: '安排已匹配' })
      }
      const ids = Array.isArray(body.statementIds) ? body.statementIds.map(Number) : []
      if (ids.length === 0) return json(400, { code: 'STATEMENTS_REQUIRED', message: '请选择至少一笔流水' })
      const cents = netCentsOf(ids, facts.fundDirection)
      if (cents === null) {
        return json(400, { code: 'STATEMENT_NOT_FOUND', message: '所选流水不存在，请刷新后重试' })
      }
      if (cents !== Math.round(Number(facts.amount) * 100)) {
        return json(400, {
          code: 'MATCH_NET_MISMATCH',
          message: `净额 ${(cents / 100).toFixed(2)} 与安排金额 ${facts.amount} 不等`,
        })
      }
      return requireConfirm(
        {
          action: 'matchManual',
          objectType: 'arrangement',
          objectId: id,
          title: '人工匹配银行流水',
          items: [
            { label: '资金安排', value: `#${id}` },
            { label: '金额', value: `${facts.amount} ${facts.currency}` },
            { label: '选中流水', value: `${ids.length} 笔` },
          ],
        },
        () => {
          if (id === STUB_MATCHING_ARRANGEMENT_ID) fund.matchingMatched = true
          return json(200, matchSnapshot(9602, id, ids, facts.fundDirection))
        },
      )
    }
    const refundInitiate = url.pathname.match(/^\/api\/agent\/advance-settlements\/(\d+)\/refund$/)
    if (refundInitiate !== null && method === 'POST') {
      const id = Number(refundInitiate[1])
      if (id !== STUB_BALANCE_ID) {
        return json(404, { code: 'APPLICATION_NOT_FOUND', message: '备用金申请不存在或不在本人名下' })
      }
      if (fund.refundInitiated) {
        return json(400, { code: 'REFUND_ARRANGEMENT_EXISTS', message: '该申请已有退款安排，请完成声明与匹配后再发起' })
      }
      return requireConfirm(
        {
          action: 'initiateRefund',
          objectType: 'advanceSettlement',
          objectId: id,
          title: '发起备用金结清退款',
          items: [
            { label: '备用金申请', value: `#${id}` },
            { label: '应退金额', value: `${REFUND_AMOUNT} CNY` },
          ],
        },
        () => {
          fund.refundInitiated = true
          return json(200, { asOf: now(), settlement: settlementSnapshot() })
        },
      )
    }
    const refundDeclare = url.pathname.match(/^\/api\/agent\/advance-settlements\/(\d+)\/declare$/)
    if (refundDeclare !== null && method === 'POST') {
      const id = Number(refundDeclare[1])
      if (id !== STUB_BALANCE_ID) {
        return json(404, { code: 'APPLICATION_NOT_FOUND', message: '备用金申请不存在或不在本人名下' })
      }
      if (!fund.refundInitiated) {
        return json(404, { code: 'REFUND_ARRANGEMENT_NOT_FOUND', message: '尚未发起退款结清，不能声明已办理' })
      }
      if (fund.refundDeclared) {
        return json(400, { code: 'REFUND_ARRANGEMENT_DECLARED', message: '退款安排已声明或已匹配，不能重复声明' })
      }
      return requireConfirm(
        {
          action: 'declareRefund',
          objectType: 'advanceSettlement',
          objectId: id,
          title: '声明备用金退款已办理',
          items: [
            { label: '备用金申请', value: `#${id}` },
            { label: '应退金额', value: `${REFUND_AMOUNT} CNY` },
            { label: '收款公司账号', value: '1109 0100 8888 6666' },
          ],
        },
        () => {
          fund.refundDeclared = true
          return json(200, { asOf: now(), settlement: settlementSnapshot() })
        },
      )
    }

    const detail = url.pathname.match(/^\/api\/agent\/work\/(\d+)$/)
    if (detail !== null) {
      const task = STUB_TASKS.find((item) => item.taskId === Number(detail[1]))
      if (task === undefined) return json(404, { code: 'TASK_NOT_FOUND', message: '任务不存在、已结束或不在本人名下' })
      if (task.taskId === 103) {
        return json(200, { asOf: now(), task, objectType: null, objectId: null, detail: null, blockedReason: '该任务类型暂未提供详情与办理入口' })
      }
      if (task.taskId === 104) {
        return json(200, {
          asOf: now(),
          task,
          objectType: 'advanceFiling',
          objectId: STUB_FILING_ID,
          detail: snapshot(),
          blockedReason: null,
        })
      }
      if (task.taskId === 105) {
        return json(200, {
          asOf: now(),
          task,
          objectType: 'advanceBalance',
          objectId: STUB_BALANCE_ID,
          detail: balanceApplication(),
          blockedReason: null,
        })
      }
      if (task.taskId === 106) {
        return json(200, {
          asOf: now(),
          task,
          objectType: 'advanceSettlement',
          objectId: STUB_BALANCE_ID,
          detail: settlementSnapshot(),
          blockedReason: null,
        })
      }
      if (task.taskId === 107 || task.taskId === 108 || task.taskId === 109) {
        return json(200, {
          asOf: now(),
          task,
          objectType: 'fundArrangement',
          objectId: task.targetId,
          detail: arrangementFacts(task.targetId),
          blockedReason: null,
        })
      }
      const isDraft = task.taskId === 102
      return json(200, {
        asOf: now(),
        task,
        objectType: isDraft ? 'expenseApplication' : 'advanceApproval',
        objectId: task.targetId,
        detail: isDraft ? APPLICATION : APPROVAL,
        blockedReason: null,
      })
    }

    // 落锤：in-chat 档第一次返回 428 + 摘要，带确认头重试才执行；direct 直接执行；page 一律拒绝
    const confirmable = url.pathname.match(/^\/api\/agent\/(approvals|filing-approvals)\/(\d+)\/(approve|reject)$/)
    const submitMatch = url.pathname.match(/^\/api\/agent\/applications\/(\d+)\/submit$/)
    if (confirmable !== null || submitMatch !== null) {
      if (confirmMode === 'page') {
        return json(403, { code: 'CONFIRM_CHANNEL_REQUIRED', message: '确认须由员工在系统页面完成' })
      }
      if (confirmMode === 'direct') {
        return json(200, { asOf: now(), task: STUB_TASKS[0], objectType: 'advanceApproval', objectId: 9001, detail: APPROVAL, blockedReason: null })
      }
      const header = String(req.headers['x-rmb-confirm'] ?? '').trim()
      if (header === '') {
        const proposalId = `cfm_${proposals.size + 1}`
        proposals.set(proposalId, { action: confirmable?.[3] ?? 'submit', objectId: 9001 })
        return json(428, {
          code: 'CONFIRM_IN_CHAT_REQUIRED',
          message: '这一步需要员工确认',
          confirmation: {
            proposalId,
            action: confirmable?.[3] ?? 'submit',
            objectType: 'approval',
            objectId: 9001,
            title: '批准备用金申请',
            items: [
              { label: '审批单', value: '#9001' },
              { label: '申请人', value: '张三（E1001）' },
              { label: '申请金额', value: '3500.00 CNY' },
            ],
            expiresAt: new Date(Date.now() + 120_000).toISOString(),
            confirmHeader: 'X-RMB-Confirm',
          },
        })
      }
      if (!proposals.delete(header)) {
        return json(403, { code: 'CONFIRMATION_INVALID', message: '确认凭据无效或已用过' })
      }
      return json(200, { asOf: now(), task: STUB_TASKS[0], objectType: 'advanceApproval', objectId: 9001, detail: APPROVAL, blockedReason: null })
    }

    return json(404, { code: 'NOT_FOUND', message: url.pathname })
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const bound = server.address().port
  return {
    port: bound,
    url: `http://127.0.0.1:${bound}`,
    log,
    /** 把报销填报与资金侧状态复位成开局（用例之间互不串）。 */
    reset: () => {
      filing = initialFiling()
      fund = initialFund()
      manualBodies.length = 0
      proposals.clear()
      tokenValid = true
    },
    /** 让令牌失效（过期／撤销）；再用 reset() 恢复。 */
    expire: () => {
      tokenValid = false
    },
    /** 人工匹配收到的请求体（一次 428 + 一次重试各记一条）。 */
    manualBodies,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argPort = Number(process.argv[process.argv.indexOf('--port') + 1])
  const stub = await startStubBackend({ port: Number.isSafeInteger(argPort) ? argPort : 8341 })
  process.stdout.write(`stub-agent-backend listening on ${stub.url}\n`)
}
