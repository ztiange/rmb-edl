/**
 * 表单填入值的归一（不需要浏览器、不依赖 DSH 运行时）。
 *
 * 锁定的是「助手/员工说的名称不能被当成编码塞进下拉项」：下拉项的值是编码，
 * 名称命不中就如实回报不填，而不是让下拉显示成空、再把名称存进草稿。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClientModule } from './support/store-harness.mjs'

const { resolveFieldValue } = loadClientModule('object-form.js')

const OPTIONS = {
  employeeId: 'E1001',
  employeeName: '张三',
  receivingAccountNo: '62220001',
  receivingAccountName: '张三',
  costCenters: [
    { code: 'CC-RD-PLATFORM', name: '研发中心-平台组' },
    { code: 'CC-FN-TAX', name: '财务-税务组' },
  ],
  singleLimit: '10000.00',
  outstandingCountLimit: 3,
  outstandingAmountLimit: '30000.00',
}

const COST_CENTER = {
  key: 'costCenter',
  label: '费用归属',
  kind: 'select',
  required: true,
  options: 'costCenters',
}
const PURPOSE = { key: 'purpose', label: '公务事由', kind: 'text', required: true }

test('助手给编码：原样填入', () => {
  assert.equal(resolveFieldValue(COST_CENTER, OPTIONS, 'CC-RD-PLATFORM'), 'CC-RD-PLATFORM')
})

test('助手给名称：归一成候选里的编码', () => {
  assert.equal(resolveFieldValue(COST_CENTER, OPTIONS, '研发中心-平台组'), 'CC-RD-PLATFORM')
})

test('候选里没有的值：不填（返回 null），不猜也不硬填', () => {
  assert.equal(resolveFieldValue(COST_CENTER, OPTIONS, '市场部'), null)
})

test('没有候选清单的字段：原样透传（读不到候选时如实手填）', () => {
  assert.equal(resolveFieldValue(COST_CENTER, null, '研发中心-平台组'), '研发中心-平台组')
  assert.equal(resolveFieldValue(PURPOSE, OPTIONS, '客户拜访差旅'), '客户拜访差旅')
})
