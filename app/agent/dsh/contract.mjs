#!/usr/bin/env node
/**
 * 插件契约冒烟（不调模型、不连服务端）：验证 7 个工具确实被注册、
 * 参数 schema 合法、rmb_act 的 action 枚举覆盖服务端能办的动作、能力限制清单包含全部工具。
 *
 * 用法：node contract.mjs
 * 退出码 0 表示契约成立；非 0 时打印对不上的那一项。
 */
import { apply } from './index.js'

const EXPECTED_TOOLS = [
  'rmb_me',
  'rmb_applications',
  'rmb_application',
  'rmb_options',
  'rmb_work',
  'rmb_read',
  'rmb_act',
]

const EXPECTED_ACTIONS = [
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
  'selectAdvanceFilingEvidence',
  'pairAdvanceFilingEvidence',
  'unpairAdvanceFilingEvidence',
  'removeAdvanceFilingEvidence',
  'submitAdvanceFiling',
  'abandonAdvanceFiling',
  'importStatements',
]

const EXPECTED_READ_OBJECTS = [
  'approval',
  'filingApproval',
  'filingApprovalFiling',
  'arrangement',
  'candidates',
  'matches',
  'filing',
  'advanceFiling',
  'advanceSettlement',
  'entries',
  'invoices',
  'statementBatches',
  'company',
]

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

const tools = new Map()
const sections = []
let restricted = null

const ctx = {
  effect: (fn) => fn(),
  tools: { register: (tool) => tools.set(tool.name, tool) },
  systemPrompt: { section: (section) => sections.push(section) },
  on: (event, handler) => {
    if (event !== 'agent/created') return
    handler({
      agent: {
        ctx: {
          effect: (fn) => fn(),
          tools: { restrict: (spec) => { restricted = spec } },
        },
      },
    })
  },
}

apply(ctx)

// 1. 工具集合与顺序无关，但必须恰好是这 7 个
const names = [...tools.keys()].sort()
assert(JSON.stringify(names) === JSON.stringify([...EXPECTED_TOOLS].sort()),
  `工具集合不符：${names.join(',')}`)

// 2. 每个工具都有描述、对象型参数、输出 schema 与 execute
for (const [name, tool] of tools) {
  assert(typeof tool.description === 'string' && tool.description.length > 10, `${name} 缺少描述`)
  assert(tool.parameters?.type === 'object', `${name} 的 parameters 应为 object`)
  assert(tool.parameters.required !== undefined || Object.keys(tool.parameters.properties ?? {}).length === 0,
    `${name} 的 parameters 缺 required`)
  assert(tool.output?.schema && typeof tool.output.render === 'function', `${name} 缺少 output schema/render`)
  assert(typeof tool.execute === 'function', `${name} 缺少 execute`)
}

// 3. rmb_act 的动作枚举必须与服务端实现的动作一一对应
const actEnum = tools.get('rmb_act').parameters.properties.action.enum
assert(JSON.stringify(actEnum) === JSON.stringify(EXPECTED_ACTIONS),
  `rmb_act 的动作枚举不符：${actEnum.join(',')}`)

// 4. rmb_read 的对象枚举
const readEnum = tools.get('rmb_read').parameters.properties.objectType.enum
assert(JSON.stringify(readEnum) === JSON.stringify(EXPECTED_READ_OBJECTS),
  `rmb_read 的对象枚举不符：${readEnum.join(',')}`)

// 5. 能力限制清单必须覆盖全部工具（漏一个就等于该工具对会话不可见）
assert(restricted !== null, '未注册工具限制')
for (const name of EXPECTED_TOOLS) {
  assert(restricted.allow.includes(name), `限制清单漏了 ${name}`)
}
assert(restricted.allow.length === EXPECTED_TOOLS.length,
  `限制清单多了未知工具：${restricted.allow.join(',')}`)

// 6. 提示段只有一段，且把 skill 拼进去了
assert(sections.length === 1, `提示段应有且只有 1 个，实际 ${sections.length}`)
const prompt = sections[0].text()
assert(prompt.includes('rmb_work'), '提示段应提到 rmb_work')
assert(prompt.includes('## 1. 领域模型'), '提示段应拼入 skill 的领域模型段')
assert(!/你没有写能力/.test(prompt), '提示段仍写着「没有写能力」，与写侧不符')

console.log(JSON.stringify({
  ok: true,
  tools: names,
  actions: actEnum.length,
  readObjects: readEnum.length,
  promptChars: prompt.length,
}, null, 2))
