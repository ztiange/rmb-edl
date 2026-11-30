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

  async function call(method, path, { body, requestId } = {}) {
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
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
    }
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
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

  const idOf = (id) => encodeURIComponent(id)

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

    // 读：任务驱动入口与各角色事实
    work: (requestId) => call('GET', '/api/agent/work', { requestId }),
    approvals: (requestId) => call('GET', '/api/agent/approvals', { requestId }),
    approval: (id, requestId) => call('GET', `/api/agent/approvals/${idOf(id)}`, { requestId }),
    arrangements: (requestId) => call('GET', '/api/agent/arrangements', { requestId }),
    arrangement: (id, requestId) => call('GET', `/api/agent/arrangements/${idOf(id)}`, { requestId }),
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
    submitFiling: (id, requestId) => call('POST', `/api/agent/filings/${idOf(id)}/submit`, { requestId }),
    abandonFiling: (id, reason, requestId) =>
      call('POST', `/api/agent/filings/${idOf(id)}/abandon`, { body: { reason }, requestId }),

    // 写：消费登记与收票（UC-02-01 / UC-16-01）
    createEntry: (body, requestId) => call('POST', '/api/agent/entries', { body, requestId }),
    editEntry: (id, body, requestId) => call('PUT', `/api/agent/entries/${idOf(id)}`, { body, requestId }),
    voidEntry: (id, reason, requestId) =>
      call('POST', `/api/agent/entries/${idOf(id)}/void`, { body: { reason }, requestId }),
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
    submitAdvanceFiling: (id, requestId) =>
      call('POST', `/api/agent/advance-filings/${idOf(id)}/submit`, { requestId }),
    abandonAdvanceFiling: (id, reason, requestId) =>
      call('POST', `/api/agent/advance-filings/${idOf(id)}/abandon`, { body: { reason }, requestId }),

    // 写/读：银行流水导入（UC-13-01）
    previewStatements: (body, requestId) => call('POST', '/api/agent/statements/preview', { body, requestId }),
    importStatements: (body, requestId) => call('POST', '/api/agent/statements/import', { body, requestId }),
    statementBatches: (requestId) => call('GET', '/api/agent/statements/batches', { requestId }),

    // 写：员工侧（建草稿、改稿属于提议；提交属于确认）
    createApplication: (body, requestId) => call('POST', '/api/agent/applications', { body, requestId }),
    updateApplication: (id, body, requestId) =>
      call('PUT', `/api/agent/applications/${idOf(id)}`, { body, requestId }),
    submitApplication: (id, requestId) =>
      call('POST', `/api/agent/applications/${idOf(id)}/submit`, { requestId }),
    reviseApplication: (id, body, requestId) =>
      call('POST', `/api/agent/applications/${idOf(id)}/revise`, { body, requestId }),
    abandonApplication: (id, reason, requestId) =>
      call('POST', `/api/agent/applications/${idOf(id)}/abandon`, { body: { reason }, requestId }),

    // 写：审批
    approve: (id, comment, requestId) =>
      call('POST', `/api/agent/approvals/${idOf(id)}/approve`, { body: { comment }, requestId }),
    reject: (id, comment, requestId) =>
      call('POST', `/api/agent/approvals/${idOf(id)}/reject`, { body: { comment }, requestId }),

    // 写：出纳与资金执行
    declare: (id, requestId) =>
      call('POST', `/api/agent/arrangements/${idOf(id)}/declare`, { requestId }),
    matchAuto: (arrangementId, requestId) =>
      call('POST', '/api/agent/matches/auto', { body: { arrangementId }, requestId }),
    matchManual: (arrangementId, statementIds, requestId) =>
      call('POST', '/api/agent/matches/manual', { body: { arrangementId, statementIds }, requestId }),
    releaseMatch: (id, requestId) =>
      call('POST', `/api/agent/matches/${idOf(id)}/release`, { requestId }),
  }
}
