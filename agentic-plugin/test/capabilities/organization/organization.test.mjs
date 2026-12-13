import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import createApplication from '../../../lib/application.js'
import groups from '../../../lib/renderers.js'
import { managementFixture } from '../../support/management-fixture.mjs'

let backend, capability, tools
const ctx = { actorId: 'manager-actor' }

beforeEach(async () => {
  backend = await managementFixture()
  Object.assign(process.env, backend.env)
  const app = createApplication()
  capability = app.capabilities.find(item => item.id === 'rmb_organization')
  assert.ok(capability, '缺少组织管理能力')
  tools = Object.fromEntries(capability.tools.map(tool => [tool.id, tool]))
})

afterEach(() => backend.close())

test('组织能力提供三个纯查询与三个只读 View，并共用 Resolver', () => {
  assert.deepEqual(Object.keys(tools).sort(), [
    'rmb_duties',
    'rmb_employee',
    'rmb_employees',
    'rmb_ui_organization_duty_list',
    'rmb_ui_organization_employee_detail',
    'rmb_ui_organization_employee_list',
  ])
  for (const queryId of ['rmb_employees', 'rmb_employee', 'rmb_duties'])
    assert.equal(tools[queryId].surface, undefined)
  assert.equal(tools.rmb_employees.resolver, tools.rmb_ui_organization_employee_list.resolver)
  assert.equal(tools.rmb_employee.resolver, tools.rmb_ui_organization_employee_detail.resolver)
  assert.equal(tools.rmb_duties.resolver, tools.rmb_ui_organization_duty_list.resolver)
  const surfaces = Object.values(tools).flatMap(tool => tool.surface ? [tool.surface] : [])
  assert.deepEqual(surfaces.map(surface => surface.kind), ['view', 'view', 'view'])
  assert.ok(surfaces.every(surface => surface.actions === undefined))
  assert.deepEqual(groups.rmb_organization.map(renderer => renderer.id).sort(),
    surfaces.map(surface => surface.rendererId).sort())
})

test('管理账号无员工身份也能筛选列表并按工号打开详情，敏感字段不进浏览器', async () => {
  const list = tools.rmb_employees
  const filter = list.resolver.input.parse({ name: '张', status: 'onjob', page: 0, size: 1 })
  const { data } = await list.resolver.resolve(filter, ctx)
  assert.equal(data.total, 2)
  assert.equal(data.items.length, 1)
  assert.equal(data.items[0].employeeId, '00101')
  assert.equal(JSON.stringify(data).includes('SHOULD-NOT-LEAVE'), false)

  const detail = tools.rmb_employee
  const employee = await detail.resolver.resolve({ employeeId: '00101' }, ctx)
  assert.equal(employee.data.employeeId, '00101')
  assert.equal(employee.data.costCenters[0].code, 'CC-RD')
  assert.equal(JSON.stringify(employee.data).includes('SHOULD-NOT-LEAVE'), false)
  assert.equal(JSON.stringify(detail.toAgent(employee.data)).includes('SHOULD-NOT-LEAVE'), false)
  for (const path of ['client', 'renderers'])
    assert.doesNotMatch(await readFile(new URL('../../../lib/' + path + '.js', import.meta.url), 'utf8'),
      /RMB_AGENT_TOKEN|Bearer |\/api\/agent\//)
})

test('同名员工保留候选，不为姓名自动选定详情；请求工号不符时拒绝展示', async () => {
  backend.employees[1].name = backend.employees[0].name
  const list = tools.rmb_employees.resolver
  const candidates = await list.resolve(list.input.parse({ name: '张三' }), ctx)
  assert.deepEqual(candidates.data.items.map(e => e.employeeId), ['00101', '00102'])
  assert.equal(backend.requests.some(req => req.path.includes('/employees/')), false)

  const detail = tools.rmb_employee.resolver
  let requestsBefore = backend.requests.length
  assert.throws(() => detail.input.parse({ employeeId: '   ' }))
  assert.equal(backend.requests.length, requestsBefore)

  backend.state.wrongEmployeeId = '00199'
  await assert.rejects(detail.resolve({ employeeId: '00101' }, ctx), /工号与请求不符/)
})

test('缺少实例配置和令牌失效可区分，拒绝时不返回凭据或员工资料', async () => {
  const query = () => tools.rmb_employees.resolver.resolve({}, ctx)
  process.env.RMB_AGENT_ACCOUNT = ' '
  await assert.rejects(query(), /未配置 RMB 业务账号/)
  process.env.RMB_AGENT_ACCOUNT = backend.env.RMB_AGENT_ACCOUNT
  delete process.env.RMB_AGENT_TOKEN
  await assert.rejects(query(), /未配置助手令牌/)
  assert.equal(backend.requests.length, 0)
  process.env.RMB_AGENT_TOKEN = 'expired'
  await assert.rejects(query(), e => e.message.includes('令牌失效') && !e.message.includes(backend.env.RMB_AGENT_TOKEN))
})

test('职责未指定与角色无管理 Scope 的拒绝均明确表达', async () => {
  const duties = tools.rmb_duties.resolver
  const { data } = await duties.resolve({}, ctx)
  assert.equal(data.items[1].code, 'cashier')
  assert.equal(data.items[1].assigneeEmployeeId, null)

  backend.me.scopes = ['read']
  await assert.rejects(tools.rmb_employees.resolver.resolve({}, ctx), /管理读取/)
})

test('管理查询只调用 GET，不包含员工管理写工具', async () => {
  await tools.rmb_employees.resolver.resolve({}, ctx)
  await tools.rmb_employee.resolver.resolve({ employeeId: '00101' }, ctx)
  await tools.rmb_duties.resolver.resolve({}, ctx)
  assert.equal(backend.requests.every(request => request.method === 'GET' && request.id), true)
  assert.deepEqual(Object.keys(tools).filter(key => /create|update|resign|assign/.test(key)), [])
})
