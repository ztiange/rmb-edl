// 可选集成测试，加载与 DSH 同一套 Agentic UI 运行时。只使用本地模拟业务 API。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fixture } from './capabilities/advance/fixture.mjs'
import { managementFixture } from './support/management-fixture.mjs'
import createApplication from '../lib/application.js'

const root = resolve(process.env.AGENTIC_UI_ROOT || '../../agentic-ui')
const { createRuntime } = await import(root + '/src/runtime.ts')
const { createTestHostPort } = await import(root + '/src/testing/host.ts')
const { createDemoDomain } = await import(root + '/workspace/compose.ts')

function mountSession(t) {
  // 与 workspace/dsh 一样从宿主获取身份，绝不能用插件待校验的配置充当身份来源。
  const runtime = createRuntime({ host: createTestHostPort(), namespace: 'rmb-test',
    applications: [createApplication()], identity: createDemoDomain().identity })
  t.after(runtime.mount())
  return runtime
}

test('DSH 演示宿主与管理员账号分开绑定，错配时在发请求前拒绝', async t => {
  const api = await managementFixture()
  t.after(api.close)
  Object.assign(process.env, api.env, { RMB_DSH_ACTOR: api.me.accountId })
  const runtime = mountSession(t)
  const session = await runtime.openFree({ context: {}, skills: [], tools: runtime.toolSpecs().map(s => s.name) })
  const run = (tool, args = {}) => runtime.executeTool(tool, args, session)
  const ui = runtime.workspaceFor(session)

  for (const id of ['rmb_employees', 'rmb_ui_organization_employee_list', 'rmb_duties', 'rmb_roles']) {
    const result = await run(id)
    assert.equal(result.status, 'error')
    assert.match(result.message, /RMB_DSH_ACTOR/)
  }
  assert.equal(api.requests.length, 0)
  assert.equal(await ui.current(), null)

  process.env.RMB_DSH_ACTOR = 'E1001'
  const employees = await run('rmb_employees')
  assert.equal(employees.status, 'ok')
  assert.equal(employees.data.total, api.employees.length)
  assert.equal(await ui.current(), null)
  for (const [id, args, surface] of [
    ['rmb_ui_organization_employee_list', {}, 'rmb.organization.employee.list'],
    ['rmb_ui_organization_employee_detail', { employeeId: '00101' }, 'rmb.organization.employee.detail'],
    ['rmb_ui_organization_duty_list', {}, 'rmb.organization.duty.list'],
    ['rmb_ui_accessctl_role_list', {}, 'rmb.accessctl.role.list'],
    ['rmb_ui_accessctl_role_detail', { code: 'auditor' }, 'rmb.accessctl.role.detail'],
  ]) {
    const result = await run(id, args)
    assert.equal(result.status, 'ok', result.message)
    assert.equal(result.data.status, 'dispatched')
    assert.equal((await ui.current()).surface, surface)
  }
  assert.match((await run('rmb_applications')).message, /未关联员工/)
  api.me.accountId = 'another-account'
  assert.match((await run('rmb_employees')).message, /账号不符/)
  assert.equal(api.requests.at(-1).path, '/api/agent/me')
  assert.ok(api.requests.every(req => req.method === 'GET'))
})

test('会话隔离、建议采用与忽略、界面提交及重复请求', async t => {
  const api = await fixture()
  Object.assign(process.env, api.env)
  t.after(api.close)
  const runtime = mountSession(t)
  const open = tools => runtime.openFree({ context: {}, skills: [], tools })
  const text = await open(runtime.toolSpecs().filter(s => s.kind === 'read').map(s => s.name))
  const visual = await open(runtime.toolSpecs().map(s => s.name))
  const agent = runtime.agentFor(visual)
  const ui = runtime.workspaceFor(visual)
  const textTools = runtime.toolSpecs().filter(s => s.kind === 'read').map(s => s.name).sort()
  const surfaceTools = runtime.toolSpecs().filter(s => s.kind === 'surface')
  const viewTools = surfaceTools.filter(s => s.surfaceId !== 'rmb.application.new').map(s => s.name).sort()
  const formTools = surfaceTools.filter(s => s.surfaceId === 'rmb.application.new').map(s => s.name).sort()
  assert.deepEqual(textTools, [
    'rmb_application',
    'rmb_applications',
    'rmb_describe',
    'rmb_duties',
    'rmb_employee',
    'rmb_employees',
    'rmb_query',
    'rmb_role',
    'rmb_roles',
  ])
  assert.deepEqual(viewTools, [
    'rmb_ui_accessctl_role_detail',
    'rmb_ui_accessctl_role_list',
    'rmb_ui_application_detail',
    'rmb_ui_application_list',
    'rmb_ui_organization_duty_list',
    'rmb_ui_organization_employee_detail',
    'rmb_ui_organization_employee_list',
  ])
  assert.deepEqual(formTools, ['rmb_ui_application_new'])
  const call = { toolId: 'rmb_ui_application_new', args: { draft: { purpose: '参展', amount: '520.00' } } }
  assert.equal((await runtime.agentFor(text).invoke(call)).state, 'rejected')
  assert.equal((await agent.invoke(call)).state, 'dispatched')
  const detailCall = {
    toolId: 'rmb_ui_organization_employee_detail',
    args: { employeeId: '00101' },
  }
  assert.equal((await runtime.agentFor(text).invoke(detailCall)).state, 'rejected')
  assert.equal((await agent.invoke(detailCall)).state, 'dispatched')
  const employeeView = await ui.current()
  assert.equal(employeeView.surface, 'rmb.organization.employee.detail')
  assert.equal(employeeView.target.view, 'rmb.organization.employee.detail')
  assert.equal(employeeView.target.params.employeeId, '00101')
  assert.equal(employeeView.target.params.costCenters[0].code, 'C01')
  assert.equal((await runtime.workspaceFor(text).current()), null)
  await ui.back()
  const first = (await ui.current()).form
  assert.deepEqual(first.draft, {})
  await ui.settle(first.proposal.proposalId, 'dismissed')
  assert.deepEqual((await ui.current()).form.draft, {})
  await ui.edit(first, { costCenter: 'C01' })
  const again = await agent.invoke(call)
  assert.equal(again.state, 'proposed')
  await ui.settle(again.proposalId, 'accepted')
  const { draft, generation, draftVersion, actions } = (await ui.current()).form
  assert.deepEqual(draft, { ...call.args.draft, costCenter: 'C01' })
  assert.equal(await runtime.workspaceFor(text).current(), null)
  assert.equal(api.items.length, 0)
  const request = { generation, draftVersion, actionId: actions[0].actionId, fields: draft, submissionId: 'rmb-session-1' }
  await assert.rejects(ui.submit({ ...request, draftVersion: first.draftVersion }))
  assert.equal(api.items.length, 0)
  const saved = await ui.submit(request)
  assert.equal(saved.state, 'committed')
  assert.deepEqual(await ui.submit(request), saved)
  assert.equal(api.items.length, 1)
  const query = await runtime.agentFor(text).invoke({ toolId: 'rmb_applications', args: {} })
  assert.deepEqual(query.data.items, [saved.data])
})
