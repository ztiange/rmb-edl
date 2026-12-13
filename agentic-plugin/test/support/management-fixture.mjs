// 纯本机管理数据桩；不连接真实数据库或令牌。
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

export async function managementFixture() {
  const token = randomUUID()
  const me = {
    accountId: 'test-manager',
    employeeId: null,
    scopes: ['read', 'management.read'],
  }
  const employees = [
    {
      employeeId: '00101',
      name: '张三',
      status: 'onjob',
      accountBound: true,
      costCenters: [{ code: 'CC-RD', name: '研发中心' }],
      accountNo: 'SHOULD-NOT-LEAVE',
      accountName: 'SHOULD-NOT-LEAVE',
      boundAccountId: 'SHOULD-NOT-LEAVE',
    },
    {
      employeeId: '00102',
      name: '张四',
      status: 'onjob',
      accountBound: false,
      costCenters: [],
    },
    {
      employeeId: 'E2001',
      name: '李四',
      status: 'resigned',
      accountBound: false,
      costCenters: [],
    },
  ]
  const duties = [
    {
      code: 'financeApproval',
      label: '财务审批',
      assigneeEmployeeId: '00101',
      assigneeName: '张三',
      assignedAt: '2026-12-13T10:00:00Z',
    },
    {
      code: 'cashier',
      label: '出纳',
      assigneeEmployeeId: null,
      assigneeName: null,
      assignedAt: null,
    },
  ]
  const roles = [
    { code: 'auditor', name: '审核员', status: 'active' },
    { code: 'legacy-admin', name: '旧版管理员', status: 'disabled' },
  ]
  const roleDetails = {
    auditor: {
      code: 'auditor',
      name: '审核员',
      status: 'active',
      grants: [
        {
          resourceCode: 'accessctl',
          resourceName: '访问控制',
          actionCode: 'configure',
          actionName: '配置角色与授权',
          status: 'disabled',
        },
      ],
      members: ['auditor-a', 'auditor-b'],
    },
    'legacy-admin': {
      code: 'legacy-admin',
      name: '旧版管理员',
      status: 'disabled',
      grants: [],
      members: [],
    },
  }
  const requests = []
  const state = { denyManagement: false, wrongEmployeeId: null, wrongRoleCode: null, graphErrors: null }
  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost')
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    if (req.headers.authorization !== 'Bearer ' + token) return send(401, { message: 'secret ' + token })
    requests.push({ path: req.url, method: req.method, id: req.headers['x-request-id'] })
    if (pathname === '/api/agent/me') return send(200, me)
    if (pathname === '/api/agent/graphql') {
      if (state.denyManagement) return send(403, { code: 'FORBIDDEN', message: 'denied' })
      if (state.graphErrors) return send(200, { errors: state.graphErrors })
      let body = ''
      for await (const chunk of req) body += chunk
      const { query } = JSON.parse(body)
      if (query.includes('myRoles')) {
        return send(200, { data: { myRoles: [{ code: 'auditor', name: '审核员', status: 'active' }] } })
      }
      return send(200, {
        data: {
          employees: {
            asOf: new Date().toISOString(),
            page: 0,
            size: 20,
            total: 1,
            items: [{
              employeeId: '00101',
              name: '张三',
              status: 'onjob',
              accountBound: true,
              assignedRoles: [
                { code: 'auditor', name: '审核员', status: 'active' },
                { code: 'legacy-admin', name: '旧版管理员', status: 'disabled' },
              ],
            }],
          },
        },
      })
    }
    if (pathname.startsWith('/api/agent/organization/') || pathname.startsWith('/api/agent/accessctl/')) {
      if (state.denyManagement) return send(403, { code: 'FORBIDDEN', message: 'denied' })
      if (pathname === '/api/agent/organization/employees') {
        const page = Number(searchParams.get('page') ?? 0)
        const size = Number(searchParams.get('size') ?? 20)
        const employeeId = searchParams.get('employeeId')
        const name = searchParams.get('name')
        const status = searchParams.get('status')
        const filtered = employees.filter(item =>
          (!employeeId || item.employeeId === employeeId)
          && (!name || item.name.includes(name))
          && (!status || item.status === status))
        return send(200, {
          asOf: new Date().toISOString(),
          page,
          size,
          total: filtered.length,
          items: filtered.slice(page * size, (page + 1) * size),
        })
      }
      if (pathname.startsWith('/api/agent/organization/employees/')) {
        const requested = decodeURIComponent(pathname.split('/').at(-1))
        const employee = employees.find(item => item.employeeId === requested)
        if (!employee) return send(404, { code: 'EMPLOYEE_NOT_FOUND', message: 'not found' })
        return send(200, {
          asOf: new Date().toISOString(),
          employee: { ...employee, employeeId: state.wrongEmployeeId ?? employee.employeeId },
        })
      }
      if (pathname === '/api/agent/organization/duties') {
        return send(200, { asOf: new Date().toISOString(), total: duties.length, items: duties })
      }
      if (pathname === '/api/agent/accessctl/roles') {
        const page = Number(searchParams.get('page') ?? 0)
        const size = Number(searchParams.get('size') ?? 20)
        const info = searchParams.get('info')
        const filtered = roles.filter(item =>
          !info || item.code.includes(info) || item.name.includes(info))
        return send(200, {
          asOf: new Date().toISOString(),
          page,
          size,
          total: filtered.length,
          items: filtered.slice(page * size, (page + 1) * size),
        })
      }
      if (pathname.startsWith('/api/agent/accessctl/roles/')) {
        const requested = decodeURIComponent(pathname.split('/').at(-1))
        const role = roleDetails[requested]
        if (!role) return send(404, { code: 'ROLE_NOT_FOUND', message: 'not found' })
        return send(200, {
          asOf: new Date().toISOString(),
          role: { ...role, code: state.wrongRoleCode ?? role.code },
        })
      }
    }
    return send(404, { code: 'NOT_FOUND', message: 'not found' })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const env = {
    RMB_DSH_ACTOR: 'manager-actor',
    RMB_AGENT_ACCOUNT: me.accountId,
    RMB_AGENT_TOKEN: token,
    RMB_AGENT_BASE: 'http://127.0.0.1:' + server.address().port,
  }
  return { env, requests, me, employees, duties, roles, roleDetails, state, close: () => server.close() }
}
