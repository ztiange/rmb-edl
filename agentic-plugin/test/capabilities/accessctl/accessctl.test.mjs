import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import createApplication from '../../../lib/application.js'
import groups from '../../../lib/renderers.js'
import { managementFixture } from '../../support/management-fixture.mjs'

let backend, capability, tools
const ctx = { actorId: 'manager-actor' }

beforeEach(async () => {
  backend = await managementFixture()
  Object.assign(process.env, backend.env)
  const app = createApplication()
  capability = app.capabilities.find(item => item.id === 'rmb_accessctl')
  assert.ok(capability, '缺少访问控制能力')
  tools = Object.fromEntries(capability.tools.map(tool => [tool.id, tool]))
})

afterEach(() => backend.close())

test('角色能力只有查询与 View，列表保留停用角色并按角色码筛选', async () => {
  assert.deepEqual(Object.keys(tools).sort(), [
    'rmb_role',
    'rmb_roles',
    'rmb_ui_accessctl_role_detail',
    'rmb_ui_accessctl_role_list',
  ])
  assert.equal(tools.rmb_roles.resolver, tools.rmb_ui_accessctl_role_list.resolver)
  assert.equal(tools.rmb_role.resolver, tools.rmb_ui_accessctl_role_detail.resolver)
  const surfaces = Object.values(tools).flatMap(tool => tool.surface ? [tool.surface] : [])
  assert.deepEqual(surfaces.map(surface => surface.kind), ['view', 'view'])
  assert.deepEqual(groups.rmb_accessctl.map(renderer => renderer.id).sort(),
    surfaces.map(surface => surface.rendererId).sort())

  const list = tools.rmb_roles.resolver
  const disabled = await list.resolve(list.input.parse({ info: 'legacy' }), ctx)
  assert.equal(disabled.data.items[0].code, 'legacy-admin')
  assert.equal(disabled.data.items[0].status, 'disabled')
})

test('角色详情分别保留角色状态与授权状态，成员标识不进入模型摘要', async () => {
  const detail = tools.rmb_role
  const result = await detail.resolver.resolve({ code: 'auditor' }, ctx)
  assert.equal(result.data.status, 'active')
  assert.equal(result.data.grants[0].status, 'disabled')
  assert.deepEqual(result.data.members, ['auditor-a', 'auditor-b'])
  assert.deepEqual(detail.toAgent(result.data), {
    asOf: result.data.asOf,
    code: 'auditor',
    name: '审核员',
    status: 'active',
    grantCount: 1,
    memberCount: 2,
  })
  assert.equal(JSON.stringify(detail.toAgent(result.data)).includes('auditor-a'), false)

  backend.state.wrongRoleCode = 'other-role'
  await assert.rejects(detail.resolver.resolve({ code: 'auditor' }, ctx), /角色码与请求不符/)
})

test('后端 RBAC 拒绝映射为安全提示，查询与界面都不提供写入口', async () => {
  backend.state.denyManagement = true
  await assert.rejects(tools.rmb_roles.resolver.resolve({}, ctx), /无此操作权限/)
  backend.state.denyManagement = false
  await tools.rmb_roles.resolver.resolve({}, ctx)
  await tools.rmb_role.resolver.resolve({ code: 'legacy-admin' }, ctx)
  assert.equal(backend.requests.every(request => request.method === 'GET' && request.id), true)
  assert.deepEqual(Object.values(tools).filter(tool => tool.surface).flatMap(tool =>
    tool.surface.actions ?? []), [])
})
