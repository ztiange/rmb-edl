/**
 * 模型侧写通道已撤除（design/agent-driven/form-collaboration-design.md §4.5、F10）。
 *
 * 锁定的是这条边界本身：写动作在工具边界就被拒绝——不调后端、不发确认句柄、
 * 不接受 confirm 重试。助手通道开着 `confirm-in-chat` 也不改变这一点：
 * 落锤只能由员工在工作台里按（`POST /rmb/workspace/confirm`）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'

/** 写动作清单：落锤与持久写都在内，含「带 confirm 句柄重试」这种旧旁路。 */
const WRITE_ACTIONS = [
  'createApplication',
  'updateApplication',
  'submitApplication',
  'reviseApplication',
  'abandonApplication',
  'approve',
  'reject',
  'approveFiling',
  'rejectFiling',
  'declare',
  'declareRefund',
  'matchAuto',
  'matchManual',
  'releaseMatch',
  'createFiling',
  'saveFiling',
  'selectFilingEvidence',
  'pairFilingEvidence',
  'unpairFilingEvidence',
  'removeFilingEvidence',
  'submitFiling',
  'abandonFiling',
  'createEntry',
  'editEntry',
  'voidEntry',
  'receiveInvoice',
  'recheckInvoice',
  'createAdvanceFiling',
  'saveAdvanceFiling',
  'submitAdvanceFiling',
  'initiateRefund',
  'importStatements',
  // 服务端短名同样不能成为旁路
  'update',
  'submit',
  'revise',
  'abandon',
  'release',
]

function registerTools() {
  const tools = new Map()
  apply({
    // 工作台 host 面不挂载：没有 webServer/connection 等服务时 mountWorkspace 什么都不做
    inject: () => {},
    effect: (fn) => fn(),
    tools: { register: (tool) => tools.set(tool.name, tool) },
    systemPrompt: { section: () => {} },
    on: () => {},
  })
  return tools
}

const tools = registerTools()
const act = tools.get('rmb_act')

test('rmb_act 的动作面只剩只读预览', () => {
  assert.deepEqual(act.parameters.properties.action.enum, ['previewStatements'])
  assert.equal(act.parameters.properties.confirm, undefined, 'confirm 参数必须撤掉')
})

test('写动作在工具边界被拒，且一次都不打后端', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new Error('模型侧写动作不该打到后端')
  }
  try {
    for (const action of WRITE_ACTIONS) {
      const result = await act.execute({ action, approvalId: '1', comment: '事由需要详细一些' }, {})
      assert.equal(result.status, 'unsupported', `${action} 应被拒绝，实际 ${result.status}`)
      assert.equal(result.data.reason, 'model-write-not-allowed')
    }
    // 旧旁路：带上一次调用返回的确认句柄重试，同样不许落锤
    const retry = await act.execute({ action: 'reject', approvalId: '1', comment: 'x', confirm: 'cfh_x' }, {})
    assert.equal(retry.status, 'unsupported')
    assert.equal(calls, 0, '写动作不应产生任何后端调用')
  } finally {
    globalThis.fetch = original
  }
})

test('空动作与未知动作同样被拒，不落到默认分支之外', async () => {
  assert.equal((await act.execute({}, {})).status, 'unsupported')
  assert.equal((await act.execute({ action: '不存在的动作' }, {})).status, 'unsupported')
})

test('界面工具：每个登记界面一个工具，旧的三个手写工具不再存在', () => {
  for (const name of ['rmb_open', 'rmb_propose_form', 'rmb_propose_action']) {
    assert.equal(tools.has(name), false, `${name} 应已被登记生成的工具取代`)
  }
  assert.deepEqual(
    [...tools.keys()].filter((name) => name.startsWith('rmb_ui_')).sort(),
    [
      'rmb_ui_application_detail',
      'rmb_ui_application_edit',
      'rmb_ui_application_list',
      'rmb_ui_application_new',
      'rmb_ui_entry_intake',
      'rmb_ui_filing_editor',
      'rmb_ui_invoice_intake',
      'rmb_ui_invoices_import',
      'rmb_ui_match_editor',
      'rmb_ui_statements_import',
      'rmb_ui_task_detail',
    ],
  )
})

test('界面工具：只给导航参数与草稿，没有任何落锤参数', () => {
  for (const [name, tool] of tools) {
    if (!name.startsWith('rmb_ui_')) continue
    assert.equal(tool.parameters.additionalProperties, false)
    assert.equal(tool.parameters.properties.confirm, undefined, `${name} 不能带确认句柄`)
    assert.equal(tool.parameters.properties.objectId, undefined, `${name} 不能让模型指定对象 id`)
    assert.equal(tool.parameters.properties.comment, undefined, `${name} 的意见只能进 draft`)
  }
  const detail = tools.get('rmb_ui_task_detail').parameters
  assert.deepEqual(detail.properties.draft.properties.action.enum, [
    'approve',
    'reject',
    'approveFiling',
    'rejectFiling',
    'submit',
    'declare',
    'submitAdvanceFiling',
    'initiateRefund',
    'declareRefund',
    'abandon',
    'abandonAdvanceFiling',
  ])
  assert.deepEqual(detail.properties.draft.required, ['action'])
  const match = tools.get('rmb_ui_match_editor').parameters
  assert.deepEqual(match.properties.draft.properties.action.enum, ['matchAuto', 'matchManual'])
  assert.equal(match.properties.draft.properties.statementIds.type, 'array')
  const edit = tools.get('rmb_ui_application_edit').parameters
  assert.deepEqual(Object.keys(edit.properties.draft.properties), ['purpose', 'costCenter', 'amount'])
  assert.equal(tools.get('rmb_ui_application_list').parameters.properties.draft, undefined, '只读面不收草稿')
})

test('界面工具：没有工作台时如实说不可用，且一次都不打后端', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new Error('界面工具不该打到后端')
  }
  try {
    const opened = await tools.get('rmb_ui_task_detail').execute({}, { agent: { session: { id: 'session-1' } } })
    assert.equal(opened.status, 'unavailable')
    const proposed = await tools.get('rmb_ui_task_detail').execute(
      { draft: { action: 'reject', text: '事由需要详细一些' } },
      { agent: { session: { id: 'session-1' } } },
    )
    assert.equal(proposed.status, 'unavailable')
    const anonymous = await tools.get('rmb_ui_application_list').execute({}, {})
    assert.equal(anonymous.status, 'unavailable')
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = original
  }
})
