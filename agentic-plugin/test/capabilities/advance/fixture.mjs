// 纯本机测试夹具，不加载真实凭据或数据库。本文件不会打入插件。
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
export async function fixture() {
  const token = randomUUID()
  const me = { accountId: 'test-user', employeeId: 'TEST-01', scopes: ['read', 'management.read', 'propose'] }
  const options = { employeeId: me.employeeId, employeeName: '演示员工（模拟）',
    receivingAccountNo: '1234567890123456', singleLimit: '8000.00',
    costCenters: [{ code: 'C01', name: '市场部' }, { code: 'C02', name: '研发部' }] }
  const items = [], requests = []
  const employees = [
    {
      employeeId: '00101',
      name: '张三',
      status: 'onjob',
      accountBound: true,
      costCenters: [{ code: 'C01', name: '市场部' }],
    },
  ]
  const roles = [{ code: 'auditor', name: '审核员', status: 'active' }]
  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost')
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    if (req.headers.authorization !== 'Bearer ' + token) return send(401, { message: 'secret ' + token })
    requests.push({ path: req.url, method: req.method, id: req.headers['x-request-id'] })
    if (pathname === '/api/agent/me') return send(200, me)
    if (pathname === '/api/agent/organization/employees') {
      const page = Number(searchParams.get('page') ?? 0)
      const size = Number(searchParams.get('size') ?? 20)
      return send(200, { asOf: new Date().toISOString(), page, size, total: employees.length, items: employees })
    }
    if (pathname === '/api/agent/organization/employees/00101') {
      return send(200, { asOf: new Date().toISOString(), employee: employees[0] })
    }
    if (pathname === '/api/agent/organization/duties') {
      return send(200, {
        asOf: new Date().toISOString(),
        total: 2,
        items: [
          { code: 'financeApproval', label: '财务审批', assigneeEmployeeId: '00101',
            assigneeName: '张三', assignedAt: '2026-12-13T10:00:00Z' },
          { code: 'cashier', label: '出纳', assigneeEmployeeId: null,
            assigneeName: null, assignedAt: null },
        ],
      })
    }
    if (pathname === '/api/agent/accessctl/roles') {
      return send(200, { asOf: new Date().toISOString(), page: 0, size: 20, total: 1, items: roles })
    }
    if (pathname === '/api/agent/accessctl/roles/auditor') {
      return send(200, {
        asOf: new Date().toISOString(),
        role: {
          code: 'auditor', name: '审核员', status: 'active',
          grants: [{
            resourceCode: 'accessctl', resourceName: '访问控制', actionCode: 'configure',
            actionName: '配置角色与授权', status: 'active',
          }],
          members: ['auditor-a'],
        },
      })
    }
    if (pathname === '/api/agent/applications/options') return send(200, { ...options, asOf: new Date().toISOString() })
    if (pathname === '/api/agent/applications' && req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      const data = JSON.parse(body)
      const application = { ...data, id: items.length + 1, currency: 'CNY', status: 'draft',
        costCenterName: options.costCenters.find(c => c.code === data.costCenter)?.name,
        receivingAccountNo: options.receivingAccountNo }
      items.unshift(application)
      return send(200, { application })
    }
    if (pathname === '/api/agent/applications') {
      const page = Number(searchParams.get('page')), size = Number(searchParams.get('size'))
      return send(200, { page, size, hasMore: items.length > (page + 1) * size, items: items.slice(page * size, (page + 1) * size) })
    }
    const application = items.find(item => pathname === '/api/agent/applications/' + item.id)
    return application ? send(200, { application }) : send(404, {})
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const env = { RMB_DSH_ACTOR: 'E1001', RMB_AGENT_ACCOUNT: me.accountId, RMB_AGENT_TOKEN: token,
    RMB_AGENT_BASE: 'http://127.0.0.1:' + server.address().port }
  return { env, requests, items, me, options, close: () => server.close() }
}
