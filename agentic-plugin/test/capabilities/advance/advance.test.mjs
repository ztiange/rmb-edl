import assert from 'node:assert/strict'
import { test, beforeEach, afterEach } from 'node:test'
import { readFile } from 'node:fs/promises'
import createApplication from '../../../lib/application.js'
import groups from '../../../lib/renderers.js'
import { fixture } from './fixture.mjs'

let backend, tools, form, action
const ctx = { actorId: 'E1001' }
const material = { purpose: '上海客户会议', costCenter: 'C01', amount: '3500.50' }
beforeEach(async () => {
  backend = await fixture()
  Object.assign(process.env, backend.env)
  const app = createApplication()
  assert.equal(app.id, 'rmb_edl')
  const capability = app.capabilities.find(c => c.id === 'rmb_advance')
  assert.ok(capability, '缺少备用金能力')
  tools = Object.fromEntries(capability.tools.map(tool => [tool.id, tool]))
  form = tools.rmb_ui_application_new
  action = form.surface.actions[0]
})
afterEach(() => backend.close())

const open = () => form.resolver.resolve({}, ctx)
const save = (binding, values = material) => action.executor.execute(action.inputFrom(values), {
  ...ctx, actionId: action.id, targetRef: binding.targetRef,
  expectedRevision: binding.revision, submissionId: 'test-submission',
})

test('备用金的三个界面由同一能力提供，保存动作仅挂在新建表单上', () => {
  const surfaces = Object.values(tools).flatMap(t => t.surface ? [t.surface] : [])
  assert.deepEqual(surfaces.map(s => s.id).sort(),
    ['rmb.application.detail', 'rmb.application.list', 'rmb.application.new'])
  assert.deepEqual(groups.rmb_advance.map(r => r.id).sort(), surfaces.map(s => s.rendererId).sort())
  assert.deepEqual(surfaces.filter(s => s.kind === 'form'), [form.surface])
  assert.deepEqual(form.surface.actions.map(a => a.id), ['rmb_create_advance_draft'])
})

test('查询与界面共用 resolver，文字工具没有业务写入入口，浏览器没有令牌客户端', async () => {
  assert.equal(tools.rmb_applications.resolver, tools.rmb_ui_application_list.resolver)
  assert.equal(tools.rmb_application.resolver, tools.rmb_ui_application_detail.resolver)
  assert.deepEqual(Object.keys(tools).sort(), ['rmb_application', 'rmb_applications',
    'rmb_ui_application_detail', 'rmb_ui_application_list', 'rmb_ui_application_new'])
  for (const path of ['client', 'renderers']) assert.doesNotMatch(await readFile(
    new URL('../../../lib/' + path + '.js', import.meta.url), 'utf8'), /RMB_AGENT_TOKEN|Bearer |\/api\/agent\//)
})
test('打开表单只读费控资料，原始账号和凭据不进入界面与模型', async () => {
  const { data, binding } = await open()
  assert.equal(data.accountSuffix, '•••• 3456')
  assert.deepEqual(binding.offers[0].writable, Object.keys(material))
  assert.equal(backend.requests.every(r => r.method === 'GET' && r.id), true)
  assert.ok(!JSON.stringify(data).includes(backend.options.receivingAccountNo))
  assert.ok(!JSON.stringify(data).includes(backend.env.RMB_AGENT_TOKEN))
  assert.equal(form.toAgent(data).accountSuffix, undefined)
  assert.throws(() => form.resolver.input.parse({ draft: material }))
  await assert.rejects(async () => form.resolver.resolve({}, { ...ctx, entryRef: 'task-7' }), /任务/)
})
test('员工保存业务草稿后，列表及详情均可回读申请，未调用提交审批', async () => {
  const list = tools.rmb_applications.resolver, detail = tools.rmb_application.resolver
  assert.deepEqual((await list.resolve(list.input.parse({}), ctx)).data.items, [])
  const { binding } = await open()
  const result = await save(binding)
  assert.equal(result.state, 'committed')
  assert.equal(result.data.status, 'draft')
  const { data } = await list.resolve(list.input.parse({}), ctx)
  assert.deepEqual(data.items, [result.data])
  const record = await detail.resolve({ applicationId: result.data.id }, ctx)
  assert.deepEqual(record.data, result.data)
  assert.equal(record.data.receivingAccountNo, undefined)
  assert.deepEqual(backend.requests.filter(r => r.method === 'POST'),
    [{ path: '/api/agent/applications', method: 'POST', id: 'test-submission' }])
  for (const tool of Object.values(tools).filter(t => t.surface)) {
    const args = tool === form ? {} : tool === tools.rmb_ui_application_detail ? { applicationId: 1 } : {}
    const { data } = await tool.resolver.resolve(tool.resolver.input.parse(args), ctx)
    const renderer = groups.rmb_advance.find(r => r.id === tool.surface.rendererId)
    assert.deepEqual(renderer.schema.parse(data), data)
  }
})
test('只读令牌不获得动作，授权撤回后旧表单无法保存', async () => {
  const { binding } = await open()
  backend.me.scopes = ['read']
  assert.deepEqual((await open()).binding.offers, [])
  assert.equal((await save(binding)).state, 'rejected')
  assert.equal(backend.items.length, 0)
})
test('跨会话身份、失效令牌和错误账号均拒绝，错误不泄漏原始响应', async () => {
  await assert.rejects(form.resolver.resolve({}, { actorId: 'other' }), /绑定/)
  assert.equal(backend.requests.length, 0)
  process.env.RMB_AGENT_TOKEN = 'expired'
  await assert.rejects(open(), e => e.message.includes('失效') && !e.message.includes(backend.env.RMB_AGENT_TOKEN))
  process.env.RMB_AGENT_TOKEN = backend.env.RMB_AGENT_TOKEN
  backend.me.accountId = 'other'
  await assert.rejects(open(), /账号不符/)
})
test('拒绝非白名单、无效金额和不可用的费用归属，收款资料变化后须重新核对', async () => {
  const { binding } = await open()
  assert.throws(() => action.inputFrom({ ...material, employeeId: 'other' }))
  assert.throws(() => action.inputFrom({ purpose: '' }))
  for (const amount of ['1.333', '-100', '2e4', '0.00']) {
    assert.equal((await save(binding, { ...material, amount })).state, 'rejected')
  }
  assert.equal((await save(binding, { ...material, costCenter: 'unknown' })).state, 'rejected')
  assert.equal((await save({ ...binding, targetRef: 'other' })).state, 'rejected')
  backend.options.receivingAccountNo = '987600003456'
  assert.equal((await save(binding)).state, 'conflict')
  assert.equal(backend.items.length, 0)
})
