#!/usr/bin/env node
/**
 * 插件契约冒烟（不调模型、不连服务端）：验证工具确实被注册、参数 schema 合法、
 * rmb_act 的动作面只剩只读预览（模型没有写通道）、界面工具由登记派生且不带任何落锤参数、
 * 能力限制清单包含全部工具。
 *
 * 用法：node contract.mjs
 * 退出码 0 表示契约成立；非 0 时打印对不上的那一项。
 */
import { apply, shellApprovalDecision } from './index.js'
import { uiToolSpecs } from './lib/workspace/surfaces.mjs'

const UI_TOOL_NAMES = uiToolSpecs().map((spec) => spec.name)

const EXPECTED_TOOLS = [
  'rmb_me',
  'rmb_applications',
  'rmb_application',
  'rmb_options',
  'rmb_work',
  'rmb_read',
  'rmb_act',
  'rmb_read_file',
  ...UI_TOOL_NAMES,
]

/** 读文件工具之外的 DSH 原生工具：只读文件工具 + 看图 + 每次都要批准的 bash。 */
const EXPECTED_DSH_TOOLS = ['read', 'glob', 'grep', 'read_image', 'bash']

/** 被登记生成的界面工具取代的三个手写工具：不能再出现在工具面上。 */
const RETIRED_TOOLS = ['rmb_open', 'rmb_propose_form', 'rmb_propose_action']

/** 模型侧唯一允许的动作：只读试算。写动作的拒绝由 test/model-write-path.test.mjs 锁。 */
const EXPECTED_ACTIONS = ['previewStatements']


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
  // 工作台 host 面不挂载：没有 webServer/connection 等服务时 mountWorkspace 什么都不做
  inject: () => {},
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

// 1. 工具集合与顺序无关，但必须恰好是登记的这些
const names = [...tools.keys()].sort()
assert(JSON.stringify(names) === JSON.stringify([...EXPECTED_TOOLS].sort()),
  `工具集合不符：${names.join(',')}`)
for (const name of RETIRED_TOOLS) {
  assert(!tools.has(name), `${name} 应已被登记生成的界面工具取代`)
}

// 2. 每个工具都有描述、对象型参数、输出 schema 与 execute
for (const [name, tool] of tools) {
  assert(typeof tool.description === 'string' && tool.description.length > 10, `${name} 缺少描述`)
  assert(tool.parameters?.type === 'object', `${name} 的 parameters 应为 object`)
  assert(tool.parameters.required !== undefined || Object.keys(tool.parameters.properties ?? {}).length === 0,
    `${name} 的 parameters 缺 required`)
  assert(tool.output?.schema && typeof tool.output.render === 'function', `${name} 缺少 output schema/render`)
  assert(typeof tool.execute === 'function', `${name} 缺少 execute`)
}

// 3. rmb_act 的动作面只剩只读预览，且没有 confirm 参数（模型侧写通道已撤除）
const actParams = tools.get('rmb_act').parameters.properties
assert(JSON.stringify(actParams.action.enum) === JSON.stringify(EXPECTED_ACTIONS),
  `rmb_act 的动作枚举不符：${actParams.action.enum.join(',')}`)
assert(actParams.confirm === undefined, 'rmb_act 不应再有 confirm 参数')

// 3.1 界面工具：入参由登记派生，只有导航参数与草稿，没有任何落锤参数（写仍只能由员工在工作台里按）
for (const spec of uiToolSpecs()) {
  const params = tools.get(spec.name).parameters
  assert(JSON.stringify(params) === JSON.stringify(spec.parameters),
    `${spec.name} 的入参应与登记一致（登记是唯一来源）`)
  assert(params.properties.confirm === undefined, `${spec.name} 不应有 confirm 参数`)
  assert(params.properties.objectId === undefined, `${spec.name} 不应让模型指定对象 id`)
  assert(params.properties.comment === undefined, `${spec.name} 的意见只能进 draft`)
  if (spec.surface.draft === null) {
    assert(params.properties.draft === undefined, `${spec.name} 是只读面，不应收草稿`)
  }
}
const taskDetail = tools.get('rmb_ui_task_detail').parameters.properties.draft.properties
assert(taskDetail.action.enum.includes('reject') && taskDetail.action.enum.includes('submit'),
  '任务详情面应同时收审批与提交类动作')
assert(taskDetail.text?.type === 'string', '任务详情面的草稿应有 text（审批意见 / 作废原因）')
assert(taskDetail.statementIds === undefined, '任务详情面不收流水：匹配建议归匹配编辑器')

// 4. rmb_read 的对象枚举
const readEnum = tools.get('rmb_read').parameters.properties.objectType.enum
assert(JSON.stringify(readEnum) === JSON.stringify(EXPECTED_READ_OBJECTS),
  `rmb_read 的对象枚举不符：${readEnum.join(',')}`)

// 4.1 rmb_work 必须支持「不传参列清单、传 taskId 读详情」
const workParams = tools.get('rmb_work').parameters
assert(workParams.properties?.taskId, 'rmb_work 应支持 taskId 参数')
assert((workParams.required ?? []).length === 0, 'rmb_work 的 taskId 应为可选')

// 4.2 待办清单只有 rmb_work 一个来源：rmb_read 的分类对象缺 id 时必须直接报错，不许回落到列表
for (const objectType of ['approval', 'filingApproval', 'arrangement', 'advanceSettlement']) {
  const result = await tools.get('rmb_read').execute({ objectType })
  assert(result.status === 'error', `rmb_read(${objectType}) 缺 id 时应报错，实际 ${result.status}`)
}
const missingId = await tools.get('rmb_read').execute({ objectType: 'candidates' })
assert(missingId.status === 'error', 'rmb_read(candidates) 缺 id 时应报错')

// 5. 能力限制清单必须覆盖全部工具（漏一个就等于该工具对会话不可见）
assert(restricted !== null, '未注册工具限制')
for (const name of EXPECTED_TOOLS) {
  assert(restricted.allow.includes(name), `限制清单漏了 ${name}`)
}
for (const name of EXPECTED_DSH_TOOLS) {
  assert(restricted.allow.includes(name), `限制清单漏了 ${name}`)
}
// 业务工具与只读 DSH 工具之外一个都不给（没有写文件、没有别的 shell 旁路）
const unexpected = restricted.allow.filter(
  (name) => !EXPECTED_TOOLS.includes(name) && !EXPECTED_DSH_TOOLS.includes(name))
assert(unexpected.length === 0, `限制清单多了未知工具：${unexpected.join(',')}`)

// 5.1 读文件工具：只收路径与读取参数，不能写；未配置工作区时如实报 unavailable
const fileTool = tools.get('rmb_read_file')
assert(JSON.stringify(fileTool.parameters.required) === JSON.stringify(['path']),
  'rmb_read_file 只要求 path')
for (const forbidden of ['content', 'write', 'mkdir', 'confirm']) {
  assert(fileTool.parameters.properties[forbidden] === undefined, `rmb_read_file 不应有 ${forbidden} 参数`)
}
// 契约冒烟不依赖启动配置：临时摘掉工作区变量，验证「未配置 → 不冒充读到」
const savedWorkspace = process.env.RMB_WORKSPACE_DIR
delete process.env.RMB_WORKSPACE_DIR
try {
  const unconfigured = await fileTool.execute({ path: 'a.txt' })
  assert(unconfigured.status === 'unavailable', `未配置工作区时 rmb_read_file 应 unavailable，实际 ${unconfigured.status}`)
  assert(unconfigured.data.code === 'workspace-not-configured', '应带出 workspace-not-configured')
} finally {
  if (savedWorkspace === undefined) delete process.env.RMB_WORKSPACE_DIR
  else process.env.RMB_WORKSPACE_DIR = savedWorkspace
}

// 5.2 bash 人工门：bash 一律 ask（每次批准），其余工具不拦
const ask = shellApprovalDecision({ name: 'bash', arguments: { command: 'ls invoices' } })
assert(ask?.kind === 'ask' && ask.reason.includes('ls invoices'), 'bash 应返回 ask 并带上命令')
assert(typeof ask.displayReason.en === 'string' && typeof ask.displayReason.zh === 'string',
  'ask 决定应带 displayReason（多语言）')
assert(shellApprovalDecision({ name: 'read', arguments: { path: 'a.txt' } }) === null, 'read 不该被拦')
assert(shellApprovalDecision({ name: 'rmb_read', arguments: {} }) === null, '业务工具不该被拦')

// 6. 提示段只有一段，且把 skill 拼进去了
assert(sections.length === 1, `提示段应有且只有 1 个，实际 ${sections.length}`)
const prompt = sections[0].text()
assert(prompt.includes('rmb_work'), '提示段应提到 rmb_work')
assert(prompt.includes('## 1. 领域模型'), '提示段应拼入 skill 的领域模型段')
assert(prompt.includes('助手没有写通道'), '提示段应写明助手没有写通道')
assert(prompt.includes('把任务转给 UI'), '提示段应说明把任务转给 UI 的口径')
assert(prompt.includes('### 工作区与文件'), '提示段应向模型交代工作区与文件工具')
assert(prompt.includes('rmb_read_file') && prompt.includes('read_image') && prompt.includes('bash'),
  '提示段应列出读文件 / 看图 / bash')
for (const name of UI_TOOL_NAMES) {
  assert(prompt.includes(name), `提示段应列出界面工具 ${name}`)
}
for (const name of RETIRED_TOOLS) {
  assert(!prompt.includes(name), `提示段仍在提已撤掉的 ${name}`)
}
assert(!/confirm 重试/.test(prompt), '提示段仍在教模型带 confirm 重试落锤')

console.log(JSON.stringify({
  ok: true,
  tools: names,
  actions: actParams.action.enum.length,
  readObjects: readEnum.length,
  promptChars: prompt.length,
}, null, 2))
