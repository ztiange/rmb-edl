/**
 * 助手通道的 HTTP 客户端。
 *
 * 只有一件事要做对：每次调用都带员工签发的 Bearer 令牌。
 * 客户端不保存账号密码，也不做任何权限提升——权限由服务端按令牌代表的账号判定。
 */

const DEFAULT_BASE = 'http://127.0.0.1:8082'

export class AgentApiError extends Error {
  constructor(status, code, message, data) {
    super(message ?? `请求失败（${status}）`)
    this.status = status
    this.code = code
    this.data = data
  }
}

export function createAgentClient(options = {}) {
  const base = (options.base ?? process.env.RMB_AGENT_BASE ?? DEFAULT_BASE).replace(/\/$/, '')
  const token = options.token ?? process.env.RMB_AGENT_TOKEN

  /**
   * 一次后端调用。
   * @param {'GET'|'POST'|'PUT'|'DELETE'} method HTTP 方法
   * @param {string} path 路径（以 / 开头）
   * @param {{ body?: unknown, form?: FormData, requestId?: string, confirmId?: string }} [options]
   * @returns {Promise<any>}
   */
  async function call(method, path, { body, form, requestId, confirmId } = {}) {
    if (!token) {
      throw new AgentApiError(401, 'AGENT_TOKEN_REQUIRED', '未配置 RMB_AGENT_TOKEN：请在系统「助手接入」页签发令牌')
    }
    const headers = {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
    }
    if (requestId) {
      // 与审计的 requestId 对齐：会话 id + 工具调用 id
      headers['x-request-id'] = requestId
    }
    if (confirmId) {
      // 会话内确认：把员工看过的待确认凭据带回来，服务端据此放行这一次落锤
      headers['x-rmb-confirm'] = confirmId
    }
    // multipart 由 fetch 自己带 boundary，不能手写 content-type
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
    }
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    })
    const text = await response.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = { raw: text }
    }
    if (!response.ok) {
      throw new AgentApiError(response.status, data?.code ?? 'UNKNOWN', data?.message, data)
    }
    return data
  }

  /**
   * 上传文件：multipart，文件名保留员工上传时的原名；解析、分类、留存都由服务端做。
   * @param {string} path 上传端点
   * @param {{ fileName: string, bytes: Uint8Array }} file 原件
   * @param {{ requestId?: string, confirmId?: string }} [options]
   * @returns {Promise<any>}
   */
  function upload(path, { fileName, bytes }, { requestId, confirmId } = {}) {
    const form = new FormData()
    form.append('file', new Blob([bytes]), fileName)
    return call('POST', path, { form, requestId, confirmId })
  }

  const idOf = (id) => encodeURIComponent(id)
  const queryOf = (values = {}) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
    }
    const text = query.toString()
    return text ? '?' + text : ''
  }

  return {
    base,

    // 读：身份与员工侧事实
    me: (requestId) => call('GET', '/api/agent/me', { requestId }),
    applications: ({ page = 0, size = 20 } = {}, requestId) =>
      call('GET', `/api/agent/applications?page=${page}&size=${size}`, { requestId }),
    application: (id, requestId) =>
      call('GET', `/api/agent/applications/${idOf(id)}`, { requestId }),
    options: (requestId) => call('GET', '/api/agent/applications/options', { requestId }),
    company: (requestId) => call('GET', '/api/agent/company', { requestId }),

    // 读：组织与访问控制管理事实（需 read + management.read，并由后端复核 RBAC）
    // 泛化查询：只读 GraphQL（TECH-20261213-01）。errors 一律按失败抛出，不解释为空结果。
    graphql: async (query, variables, requestId) => {
      const data = await call('POST', '/api/agent/graphql', {
        body: variables === undefined ? { query } : { query, variables },
        requestId,
      })
      if (data?.errors?.length) {
        const first = data.errors[0]
        throw new AgentApiError(200, first?.extensions?.code ?? 'QUERY_FAILED',
          first?.message ?? '查询失败', data)
      }
      return data.data
    },
    employees: (filters = {}, requestId) =>
      call('GET', `/api/agent/organization/employees${queryOf(filters)}`, { requestId }),
    employee: (employeeId, requestId) =>
      call('GET', `/api/agent/organization/employees/${idOf(employeeId)}`, { requestId }),
    duties: (requestId) => call('GET', '/api/agent/organization/duties', { requestId }),
    roles: (filters = {}, requestId) =>
      call('GET', `/api/agent/accessctl/roles${queryOf(filters)}`, { requestId }),
    role: (code, requestId) =>
      call('GET', `/api/agent/accessctl/roles/${idOf(code)}`, { requestId }),

    // 读：统一任务清单与按 taskId 的详情入口（任务壳与业务详情分开）
    work: (requestId) => call('GET', '/api/agent/work', { requestId }),
    task: (taskId, requestId) => call('GET', `/api/agent/work/${idOf(taskId)}`, { requestId }),

    // 读：任务指向的业务对象，均按 id 单条读；清单只有 work 一个来源
    approval: (id, requestId) => call('GET', `/api/agent/approvals/${idOf(id)}`, { requestId }),
    filingApproval: (id, requestId) => call('GET', `/api/agent/filing-approvals/${idOf(id)}`, { requestId }),
    filingApprovalFiling: (id, requestId) =>
      call('GET', `/api/agent/filing-approvals/${idOf(id)}/filing`, { requestId }),
    arrangement: (id, requestId) => call('GET', `/api/agent/arrangements/${idOf(id)}`, { requestId }),
    advanceSettlement: (id, requestId) =>
      call('GET', `/api/agent/advance-settlements/${idOf(id)}`, { requestId }),
    candidates: (arrangementId, requestId) =>
      call('GET', `/api/agent/arrangements/${idOf(arrangementId)}/candidates`, { requestId }),
    activeMatches: (requestId) => call('GET', '/api/agent/matches/active', { requestId }),

    // 读：直报填报（UC-02-03）与可引用的消费主张 / 票据
    filings: ({ page = 0, size = 20 } = {}, requestId) =>
      call('GET', `/api/agent/filings?page=${page}&size=${size}`, { requestId }),
    filing: (id, requestId) => call('GET', `/api/agent/filings/${idOf(id)}`, { requestId }),
    filingOptions: (requestId) => call('GET', '/api/agent/filings/options', { requestId }),
    entries: (requestId) => call('GET', '/api/agent/entries', { requestId }),
    invoices: (requestId) => call('GET', '/api/agent/invoices', { requestId }),

    // 写：直报填报（保存属于提议；提交属于确认）
    createFiling: (body, requestId) => call('POST', '/api/agent/filings', { body, requestId }),
    saveFiling: (id, body, requestId) => call('PUT', `/api/agent/filings/${idOf(id)}`, { body, requestId }),
    selectFilingEvidence: (filingId, invoiceId, requestId) =>
      call('POST', `/api/agent/filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}/select`, { requestId }),
    pairFilingEvidence: (filingId, lineId, invoiceId, requestId) =>
      call('POST', `/api/agent/filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}/pair/${idOf(lineId)}`,
        { requestId }),
    unpairFilingEvidence: (filingId, lineId, invoiceId, requestId) =>
      call('POST', `/api/agent/filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}/unpair/${idOf(lineId)}`,
        { requestId }),
    removeFilingEvidence: (filingId, invoiceId, requestId) =>
      call('DELETE', `/api/agent/filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}`, { requestId }),
    submitFiling: (id, confirmId, requestId) =>
      call('POST', `/api/agent/filings/${idOf(id)}/submit`, { requestId, confirmId }),
    abandonFiling: (id, reason, requestId) =>
      call('POST', `/api/agent/filings/${idOf(id)}/abandon`, { body: { reason }, requestId }),

    // 写：消费登记与收票（UC-02-01 / UC-16-01）
    createEntry: (body, requestId) => call('POST', '/api/agent/entries', { body, requestId }),
    editEntry: (id, body, requestId) => call('PUT', `/api/agent/entries/${idOf(id)}`, { body, requestId }),
    voidEntry: (id, reason, confirmId, requestId) =>
      call('POST', `/api/agent/entries/${idOf(id)}/void`, { body: { reason }, requestId, confirmId }),
    receiveInvoice: (body, requestId) => call('POST', '/api/agent/invoices', { body, requestId }),
    recheckInvoice: (id, body, requestId) =>
      call('POST', `/api/agent/invoices/${idOf(id)}/recheck`, { body, requestId }),

    // 读：备用金填报（UC-02-02）
    advanceFilings: ({ page = 0, size = 20 } = {}, requestId) =>
      call('GET', `/api/agent/advance-filings?page=${page}&size=${size}`, { requestId }),
    advanceFiling: (id, requestId) => call('GET', `/api/agent/advance-filings/${idOf(id)}`, { requestId }),
    advanceFilingOptions: (requestId) => call('GET', '/api/agent/advance-filings/options', { requestId }),

    // 写：备用金填报
    createAdvanceFiling: (body, requestId) => call('POST', '/api/agent/advance-filings', { body, requestId }),
    saveAdvanceFiling: (id, body, requestId) =>
      call('PUT', `/api/agent/advance-filings/${idOf(id)}`, { body, requestId }),
    selectAdvanceFilingEvidence: (filingId, invoiceId, requestId) =>
      call('POST', `/api/agent/advance-filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}/select`,
        { requestId }),
    pairAdvanceFilingEvidence: (filingId, lineId, invoiceId, requestId) =>
      call('POST',
        `/api/agent/advance-filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}/pair/${idOf(lineId)}`,
        { requestId }),
    unpairAdvanceFilingEvidence: (filingId, lineId, invoiceId, requestId) =>
      call('POST',
        `/api/agent/advance-filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}/unpair/${idOf(lineId)}`,
        { requestId }),
    removeAdvanceFilingEvidence: (filingId, invoiceId, requestId) =>
      call('DELETE', `/api/agent/advance-filings/${idOf(filingId)}/evidences/${idOf(invoiceId)}`, { requestId }),
    submitAdvanceFiling: (id, confirmId, requestId) =>
      call('POST', `/api/agent/advance-filings/${idOf(id)}/submit`, { requestId, confirmId }),
    abandonAdvanceFiling: (id, reason, requestId) =>
      call('POST', `/api/agent/advance-filings/${idOf(id)}/abandon`, { body: { reason }, requestId }),

    // 写/读：银行流水导入（UC-13-01）
    // 流水文件：助手把员工本机的原件原样上传，解析与留存都在服务端（UC-13-01 §7.1）
    previewStatements: (file, requestId) =>
      upload('/api/agent/statements/preview', file, { requestId }),
    importStatements: (file, confirmId, requestId) =>
      upload('/api/agent/statements/import', file, { requestId, confirmId }),
    statementBatches: (requestId) => call('GET', '/api/agent/statements/batches', { requestId }),

    // 写/读：发票记录批量导入（UC-16-01 V7、REV-EXP-59）
    // 清单文件原样上传，行由服务端从文件读出；整批原子入库或整批拒绝
    previewInvoices: (file, requestId) =>
      upload('/api/agent/invoices/import/preview', file, { requestId }),
    importInvoices: (file, confirmId, requestId) =>
      upload('/api/agent/invoices/import', file, { requestId, confirmId }),
    invoiceBatches: (requestId) => call('GET', '/api/agent/invoices/batches', { requestId }),

    // 写：员工侧（建草稿、改稿属于提议；提交属于确认）
    createApplication: (body, requestId) => call('POST', '/api/agent/applications', { body, requestId }),
    updateApplication: (id, body, requestId) =>
      call('PUT', `/api/agent/applications/${idOf(id)}`, { body, requestId }),
    submitApplication: (id, confirmId, requestId) =>
      call('POST', `/api/agent/applications/${idOf(id)}/submit`, { requestId, confirmId }),
    reviseApplication: (id, body, requestId) =>
      call('POST', `/api/agent/applications/${idOf(id)}/revise`, { body, requestId }),
    abandonApplication: (id, reason, requestId) =>
      call('POST', `/api/agent/applications/${idOf(id)}/abandon`, { body: { reason }, requestId }),

    // 写：审批（备用金申请审批走 /approvals，报销审批走 /filing-approvals）
    approve: (id, comment, confirmId, requestId) =>
      call('POST', `/api/agent/approvals/${idOf(id)}/approve`, { body: { comment }, requestId, confirmId }),
    reject: (id, comment, confirmId, requestId) =>
      call('POST', `/api/agent/approvals/${idOf(id)}/reject`, { body: { comment }, requestId, confirmId }),
    approveFiling: (id, comment, confirmId, requestId) =>
      call('POST', `/api/agent/filing-approvals/${idOf(id)}/approve`, { body: { comment }, requestId, confirmId }),
    rejectFiling: (id, comment, confirmId, requestId) =>
      call('POST', `/api/agent/filing-approvals/${idOf(id)}/reject`, { body: { comment }, requestId, confirmId }),

    // 写：出纳与资金执行
    declare: (id, confirmId, requestId) =>
      call('POST', `/api/agent/arrangements/${idOf(id)}/declare`, { requestId, confirmId }),
    // 写：借款人发起备用金退款结清（金额由服务端按余额生成，客户端不传金额）
    initiateRefund: (applicationId, confirmId, requestId) =>
      call('POST', `/api/agent/advance-settlements/${idOf(applicationId)}/refund`, { requestId, confirmId }),
    // 写：借款人声明备用金退款已办理（发起与声明归本人，出纳不代声明）
    declareRefund: (applicationId, confirmId, requestId) =>
      call('POST', `/api/agent/advance-settlements/${idOf(applicationId)}/declare`, { requestId, confirmId }),
    matchAuto: (arrangementId, confirmId, requestId) =>
      call('POST', '/api/agent/matches/auto', { body: { arrangementId }, requestId, confirmId }),
    matchManual: (arrangementId, statementIds, confirmId, requestId) =>
      call('POST', '/api/agent/matches/manual', { body: { arrangementId, statementIds }, requestId, confirmId }),
    releaseMatch: (id, confirmId, requestId) =>
      call('POST', `/api/agent/matches/${idOf(id)}/release`, { requestId, confirmId }),
  }
}
