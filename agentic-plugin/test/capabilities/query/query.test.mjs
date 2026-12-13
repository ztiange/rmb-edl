import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import createApplication from '../../../lib/application.js'
import { managementFixture } from '../../support/management-fixture.mjs'

let backend, tools
const ctx = { actorId: 'manager-actor' }

beforeEach(async () => {
  backend = await managementFixture()
  Object.assign(process.env, backend.env)
  const app = createApplication()
  const capability = app.capabilities.find(item => item.id === 'rmb_query')
  assert.ok(capability, '缺少泛化查询能力')
  tools = Object.fromEntries(capability.tools.map(tool => [tool.id, tool]))
})

afterEach(() => backend.close())

test('查询能力只有 describe 与 query 两个只读工具，不注册界面或写通道', async () => {
  assert.deepEqual(Object.keys(tools).sort(), ['rmb_describe', 'rmb_query'])
  assert.deepEqual(Object.values(tools).flatMap(tool => tool.surface ? [tool.surface] : []), [])
})

test('describe 返回概念目录与口径提醒，不发业务请求', async () => {
  const before = backend.requests.length
  const overview = await tools.rmb_describe.resolver.resolve({}, ctx)
  assert.match(overview.data.text, /assignedRoles/)
  assert.match(overview.data.text, /含停用/)
  const employee = await tools.rmb_describe.resolver.resolve({ concept: 'Employee' }, ctx)
  assert.match(employee.data.text, /employeeId/)
  const unknown = await tools.rmb_describe.resolver.resolve({ concept: 'Salary' }, ctx)
  assert.match(unknown.data.text, /没有登记/)
  assert.equal(backend.requests.length, before)
})

test('query 执行组合式查询并原样返回事实，errors 按失败处理', async () => {
  const result = await tools.rmb_query.resolver.resolve({
    query: '{ employees(name: "张三") { items { employeeId assignedRoles { code status } } } }',
  }, ctx)
  const data = JSON.parse(result.data.data)
  assert.equal(data.employees.items[0].assignedRoles[1].status, 'disabled')
  const call = backend.requests.at(-1)
  assert.equal(call.path, '/api/agent/graphql')
  assert.equal(call.method, 'POST')

  backend.state.graphErrors = [{ message: '无此操作权限', extensions: { code: 'FORBIDDEN' } }]
  await assert.rejects(tools.rmb_query.resolver.resolve({ query: '{ duties { code } }' }, ctx),
    /无此操作权限/)
})

test('本人角色查询走 myRoles，令牌失效时明确拒绝', async () => {
  const result = await tools.rmb_query.resolver.resolve({ query: '{ myRoles { code status } }' }, ctx)
  assert.equal(JSON.parse(result.data.data).myRoles[0].code, 'auditor')

  process.env.RMB_AGENT_TOKEN = 'revoked-token'
  await assert.rejects(tools.rmb_query.resolver.resolve({ query: '{ myRoles { code } }' }, ctx),
    /令牌失效/)
})
