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
 * 起一个 stub 助手通道。
 * @param {{ token?: string|null, port?: number, confirmMode?: 'in-chat'|'direct'|'page', now?: () => string }} [options]
 */
export async function startStubBackend({ token = 'agt_test_token', port = 0, confirmMode = 'in-chat', now = () => '2026-12-07T05:00:00Z' } = {}) {
  /** @type {string[]} */
  const log = []
  /** @type {Map<string, {action: string, objectId: number}>} */
  const proposals = new Map()

  const server = createServer((req, res) => {
    const url = new URL(String(req.url), 'http://localhost')
    const method = String(req.method ?? 'GET').toUpperCase()
    log.push(`${method} ${url.pathname}`)
    const json = (status, body) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(body))
    }
    const auth = req.headers.authorization
    if (token !== null && auth !== `Bearer ${token}`) {
      return json(401, { code: 'UNAUTHENTICATED', message: '令牌缺失或不匹配' })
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
    if (url.pathname === '/api/agent/applications' && method === 'POST') {
      return json(200, { ...APPLICATION, id: 9100 })
    }
    const applicationMatch = url.pathname.match(/^\/api\/agent\/applications\/(\d+)$/)
    if (applicationMatch !== null && (method === 'PUT')) return json(200, { ...APPLICATION, id: Number(applicationMatch[1]) })
    const abandonMatch = url.pathname.match(/^\/api\/agent\/applications\/(\d+)\/abandon$/)
    if (abandonMatch !== null && method === 'POST') {
      return json(200, { ...APPLICATION, id: Number(abandonMatch[1]), status: 'abandoned' })
    }

    const detail = url.pathname.match(/^\/api\/agent\/work\/(\d+)$/)
    if (detail !== null) {
      const task = STUB_TASKS.find((item) => item.taskId === Number(detail[1]))
      if (task === undefined) return json(404, { code: 'TASK_NOT_FOUND', message: '任务不存在、已结束或不在本人名下' })
      if (task.taskId === 103) {
        return json(200, { asOf: now(), task, objectType: null, objectId: null, detail: null, blockedReason: '该任务类型暂未提供详情与办理入口' })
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
            expiresAt: '2026-12-07T05:02:00Z',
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
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const bound = server.address().port
  return {
    port: bound,
    url: `http://127.0.0.1:${bound}`,
    log,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argPort = Number(process.argv[process.argv.indexOf('--port') + 1])
  const stub = await startStubBackend({ port: Number.isSafeInteger(argPort) ? argPort : 8341 })
  process.stdout.write(`stub-agent-backend listening on ${stub.url}\n`)
}
