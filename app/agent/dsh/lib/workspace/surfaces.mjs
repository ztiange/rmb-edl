/**
 * 工作台界面注册表：助手能「把任务转给 UI」的面，全部在这里登记一次。
 *
 * 为什么要有这张表：助手原先靠三个手写工具（打开 / 填表建议 / 办理建议）猜界面，
 * 覆盖不全也没有可达条件——「帮我提交」「用这几笔匹配」这类话没有出口，模型只能在
 * 对话里描述步骤。新口径是**能导航的 UI 就是一种接口**：每个面登记成一个工具，
 * 工具名、入参、可推的草稿、可达条件全部从这张表派生，模型侧与 host 侧不再各写一份。
 *
 * 登记新面时的三条硬规矩：
 * 1. 打开（不带 draft）只做导航：不带草稿、不发任何业务写。
 * 2. 草稿（draft）只进界面本地状态：零业务写，员工可以改；落锤永远由人按。
 * 3. `lands` 必须写清「由人按什么才落锤」——SKILL 与工具描述都从这里取，别另写一套。
 *
 * 本模块是纯数据 + 派生函数：host（`routes.mjs`）用它做校验与派发，
 * 插件顶层（`index.js`）用它生成模型工具，`contract.mjs` 用它核对工具面。
 */
import { WorkspaceError } from './contract.mjs'
import { formSpecOf } from './forms.mjs'

/**
 * @typedef {{ action: string, text?: string, statementIds?: boolean }} SurfaceAction
 *   `text` 存在即表示这个动作收一段会进业务记录的文字（审批意见 / 作废原因）；
 *   给了就必填。`statementIds` 表示这个动作要带一组流水 id。
 * @typedef {{ name: string, type: 'number' | 'string', required?: boolean, description: string }} SurfaceParam
 * @typedef {{
 *   id: string,
 *   title: string,
 *   intent: string,
 *   kind: 'form' | 'view' | 'panel' | 'editor',
 *   target: 'new-application' | 'edit-application' | 'open-task' | 'applications' | 'application' | 'invoice-intake' | 'invoice-import' | 'statement-import' | 'organization-employees' | 'organization-employee' | 'organization-duties' | 'accessctl-roles' | 'accessctl-role',
 *   objectTypes: string[],
 *   taskTypes?: string[],
 *   params: SurfaceParam[],
 *   draft: null | { kind: 'fields' } | { kind: 'actions', actions: SurfaceAction[] },
 *   lands: string,
 * }} Surface
 */

/** 审批类动作的意见：会进业务记录，后端也要求非空。 */
const APPROVAL_TEXT = '审批意见'
/** 作废原因：留痕且不可再提交。 */
const ABANDON_TEXT = '作废原因'

/** @type {Surface[]} */
const LEGACY_SURFACES = [
  {
    id: 'application.new',
    title: '新建备用金申请',
    intent: '员工要申请一笔备用金、但还没有草稿（说「我要申请」「帮我填个申请」）。',
    kind: 'form',
    target: 'new-application',
    objectTypes: ['expenseApplication'],
    params: [],
    draft: { kind: 'fields' },
    lands: '表单里按「保存草稿」才落库；提交审批要另在任务里按「提交审批」。',
  },
  {
    id: 'application.edit',
    title: '修改 / 修订备用金申请',
    intent: '员工要改一张已存在的申请草稿，或被驳回后要按意见修订。',
    kind: 'form',
    target: 'edit-application',
    objectTypes: ['expenseApplication'],
    params: [
      {
        name: 'taskId',
        type: 'number',
        description: '要改的那条任务的 id；省略就用会话当前绑定的任务。',
      },
    ],
    draft: { kind: 'fields' },
    lands: '表单里按「保存修改」/「保存修订」才落库。',
  },
  {
    id: 'task.detail',
    title: '任务详情与办理面板',
    intent:
      '员工要看某条在办任务的详情，或要办它上面的动作（批准 / 驳回 / 提交 / 声明 / 发起退款 / 作废）。',
    kind: 'panel',
    target: 'open-task',
    objectTypes: [],
    params: [
      {
        name: 'taskId',
        type: 'number',
        description: '要打开的任务 id；省略就用会话当前绑定的任务。',
      },
    ],
    draft: {
      kind: 'actions',
      actions: [
        { action: 'approve', text: APPROVAL_TEXT },
        { action: 'reject', text: APPROVAL_TEXT },
        { action: 'approveFiling', text: APPROVAL_TEXT },
        { action: 'rejectFiling', text: APPROVAL_TEXT },
        { action: 'submit' },
        { action: 'declare' },
        { action: 'submitAdvanceFiling' },
        { action: 'initiateRefund' },
        { action: 'declareRefund' },
        { action: 'abandon', text: ABANDON_TEXT },
        { action: 'abandonAdvanceFiling', text: ABANDON_TEXT },
      ],
    },
    lands: '办理面板里由员工自己按（先看服务端摘要，再「确认并执行」）；作废在就地的原因框里按「确认作废」。',
  },
  {
    id: 'application.list',
    title: '我的备用金申请列表',
    intent: '员工要浏览本人名下的备用金申请（只读）。',
    kind: 'view',
    target: 'applications',
    objectTypes: ['expenseApplication'],
    params: [
      { name: 'page', type: 'number', description: '页码，从 0 开始；省略为第 0 页。' },
      { name: 'size', type: 'number', description: '每页条数，1–200；省略为 20。' },
    ],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
  {
    id: 'application.detail',
    title: '单笔备用金申请详情',
    intent: '员工要看某一笔申请的事实（金额、事由、状态）。',
    kind: 'view',
    target: 'application',
    objectTypes: ['expenseApplication'],
    params: [
      {
        name: 'applicationId',
        type: 'number',
        required: true,
        description: '要看的那笔申请的对象 id（正整数）。',
      },
    ],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
  {
    id: 'filing.editor',
    title: '报销填报编辑器',
    intent: '员工要填报销单：选票、配对票、保存整单。',
    kind: 'editor',
    target: 'open-task',
    objectTypes: ['advanceFiling'],
    params: [
      {
        name: 'taskId',
        type: 'number',
        description: '要打开的报销填报任务 id；省略就用会话当前绑定的任务。',
      },
    ],
    draft: null,
    lands: '编辑器里按「保存整单」才落库；提交报销在办理面板里按。',
  },
  {
    id: 'match.editor',
    title: '流水核对（匹配）编辑器',
    intent: '员工要把一笔资金安排和银行流水对上（自动匹配，或人工勾一组流水）。',
    kind: 'editor',
    target: 'open-task',
    objectTypes: ['fundArrangement'],
    params: [
      {
        name: 'taskId',
        type: 'number',
        description: '要打开的流水核对任务 id；省略就用会话当前绑定的任务。',
      },
    ],
    draft: {
      kind: 'actions',
      actions: [{ action: 'matchAuto' }, { action: 'matchManual', statementIds: true }],
    },
    lands: '编辑器里按「自动匹配」/「人工匹配」，先看服务端摘要，再「确认并执行」。',
  },
  {
    id: 'invoice.intake',
    title: '收票',
    intent: '员工拿到一张发票要验真收进票据池（说「这张票帮我收了」「发票抬头是这个」）。',
    kind: 'form',
    target: 'invoice-intake',
    objectTypes: ['invoice'],
    params: [],
    draft: { kind: 'fields' },
    lands: '表单里按「验真并收票」才落库；被拒票按票面纠正后再「重验」。',
  },
  {
    id: 'entry.intake',
    title: '登记消费',
    intent:
      '员工报销单草稿里要补一笔消费（说「这笔打车 88 帮我记上」）。' +
      '消费只能逐笔登记，没有文件批量导入面；清单文件不要当成消费导入。',
    kind: 'form',
    target: 'open-task',
    objectTypes: ['expenseEntry'],
    taskTypes: ['advanceFiling', 'directFiling'],
    params: [
      {
        name: 'taskId',
        type: 'number',
        description: '要登记消费的报销填报任务 id；省略就用会话当前绑定的任务。',
      },
    ],
    draft: { kind: 'fields' },
    lands: '表单里按「登记消费」才落库；消费一旦被报销单征召就不可改、不可作废。',
  },
  {
    id: 'invoices.import',
    title: '发票导入',
    intent:
      '员工要把发票记录清单文件批量导入票据池（说「把发票记录里的票都导进去」「这批票一起收」）。' +
      '文件须已在员工工作区里；导入由服务端解析原件，助手不整理成行。',
    kind: 'form',
    target: 'invoice-import',
    objectTypes: [],
    params: [
      {
        name: 'file',
        type: 'string',
        description:
          '工作区里的发票记录文件路径（.xls / .xlsx，相对工作区根目录）；省略就让员工在页面里自己填。',
      },
    ],
    draft: null,
    lands: '页面里按「读取并试算」不落库；按「导入整批」后，员工看过服务端摘要再按「确认导入」才整批原子入库或整批拒绝。',
  },
  {
    id: 'statements.import',
    title: '流水导入',
    intent:
      '出纳要把银行流水文件导进系统（说「把这几个月的流水导进去」「流水核对前先导入」）。' +
      '仅出纳可办理（fundexecution.importStatements）；报销经办没有该权限，不要对非出纳发起。' +
      '文件须已在员工工作区里；导入由服务端解析原件，助手不整理成行。',
    kind: 'form',
    target: 'statement-import',
    objectTypes: [],
    params: [
      {
        name: 'file',
        type: 'string',
        description:
          '工作区里的流水文件路径（.xls / .xlsx，相对工作区根目录）；省略就让员工在页面里自己填。',
      },
    ],
    draft: null,
    lands: '页面里按「读取并试算」不落库；按「导入整批」后，员工看过服务端摘要再按「确认导入」才整批入库。',
  },
]

/**
 * Agentic UI 插件专用只读界面。旧工作台没有对应 renderer，不能注册成旧工作台入口。
 * @type {Surface[]}
 */
const AGENTIC_UI_SURFACES = [
  {
    id: 'organization.employee.list',
    title: '员工列表',
    intent:
      '管理员要按工号、姓名或在职状态查找员工。重名时只展示候选工号，不自动选定第一人。' +
      '列表只读，行不可点击。筛选、翻页或打开详情均通过会话办理，查看详情时请用户在会话中指定完整工号。',
    kind: 'view',
    target: 'organization-employees',
    objectTypes: [],
    params: [
      { name: 'employeeId', type: 'string', description: '按完整工号精确筛选；保留前导零。' },
      { name: 'name', type: 'string', description: '按姓名包含筛选。' },
      { name: 'status', type: 'string', description: '在职状态：onjob 或 resigned。' },
      { name: 'page', type: 'number', description: '页码，从 0 开始；省略为第 0 页。' },
      { name: 'size', type: 'number', description: '每页条数，1–100；省略为 20。' },
    ],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
  {
    id: 'organization.employee.detail',
    title: '员工详情',
    intent:
      '管理员已经明确员工工号，要查看该员工的档案、账号绑定状态和可选费用归属。',
    kind: 'view',
    target: 'organization-employee',
    objectTypes: [],
    params: [
      {
        name: 'employeeId',
        type: 'string',
        required: true,
        description: '要查看的完整工号，保留前导零。',
      },
    ],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
  {
    id: 'organization.duty.list',
    title: '流程职责列表',
    intent: '管理员要查看财务审批和出纳当前分别由谁承担；未指定项也保留展示。',
    kind: 'view',
    target: 'organization-duties',
    objectTypes: [],
    params: [],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
  {
    id: 'accessctl.role.list',
    title: '授权角色列表',
    intent:
      '管理员要按角色码或名称查找角色，停用角色也保留展示。' +
      '列表只读，行不可点击。筛选、翻页或打开详情均通过会话办理，查看详情时请用户在会话中指定完整角色码。',
    kind: 'view',
    target: 'accessctl-roles',
    objectTypes: [],
    params: [
      { name: 'info', type: 'string', description: '按角色码或名称包含筛选。' },
      { name: 'page', type: 'number', description: '页码，从 0 开始；省略为第 0 页。' },
      { name: 'size', type: 'number', description: '每页条数，1–100；省略为 20。' },
    ],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
  {
    id: 'accessctl.role.detail',
    title: '角色详情',
    intent:
      '管理员已经明确角色码，要分别查看角色状态、授权项状态和成员账号，不能从配置推断账号实际权限。',
    kind: 'view',
    target: 'accessctl-role',
    objectTypes: [],
    params: [
      { name: 'code', type: 'string', required: true, description: '要查看的完整角色码。' },
    ],
    draft: null,
    lands: '只读浏览，不落任何业务写。',
  },
]

/** 旧工作台支持的界面。 */
export const UI_SURFACES = LEGACY_SURFACES

/** 全部登记界面，包括仅供 Agentic UI 插件使用的只读界面。 */
export const ALL_UI_SURFACES = [...LEGACY_SURFACES, ...AGENTIC_UI_SURFACES]

/**
 * 按 id 取一个界面；没登记就拒绝——助手不能凭空发明界面。
 * @param {unknown} id
 * @returns {Surface}
 */
export function surfaceOf(id) {
  const key = typeof id === 'string' ? id.trim() : ''
  const surface = ALL_UI_SURFACES.find((item) => item.id === key)
  if (surface === undefined) {
    throw new WorkspaceError(
      400,
      'unknown-surface',
      `工作台没有登记「${key || '(空)'}」这个界面：${ALL_UI_SURFACES.map((item) => item.title).join('、')}`,
    )
  }
  return surface
}

/**
 * 界面 id → 模型工具名。
 * @param {Surface} surface
 * @returns {string}
 */
export function toolNameOf(surface) {
  return `rmb_ui_${surface.id.replace(/[.\-]/g, '_')}`
}

/**
 * 这个面用哪张表单：取 `objectTypes` 里第一个登记过规格的类型。
 * 任务适用类型（`taskTypes`）与表单对象类型可以不同——消费登记的表单是 `expenseEntry`，
 * 但只能挂在报销填报任务上。
 * @param {Surface} surface
 * @returns {import('./forms.mjs').FormSpec|null}
 */
export function formSpecOfSurface(surface) {
  for (const objectType of surface.objectTypes) {
    const spec = formSpecOf(objectType)
    if (spec !== null) return spec
  }
  return null
}

/**
 * 这个面能不能推草稿、推的是什么形状（host 校验与工具入参共用）。
 * @param {Surface} surface
 * @returns {{ fields: string[] | null, actions: SurfaceAction[] }}
 */
export function draftShapeOf(surface) {
  if (surface.draft === null) return { fields: null, actions: [] }
  if (surface.draft.kind === 'fields') {
    const spec = formSpecOfSurface(surface)
    return { fields: spec === null ? [] : spec.fields.map((field) => field.key), actions: [] }
  }
  return { fields: null, actions: surface.draft.actions }
}

/**
 * 界面 → 模型工具的入参 schema（`draft` 的形状由登记派生，不手写）。
 * @param {Surface} surface
 * @returns {Record<string, unknown>}
 */
export function parametersOf(surface) {
  /** @type {Record<string, unknown>} */
  const properties = {}
  /** @type {string[]} */
  const required = []
  for (const param of surface.params) {
    properties[param.name] = {
      type: param.type === 'string' ? 'string' : 'integer',
      description: param.description,
    }
    if (param.required === true) required.push(param.name)
  }
  const shape = draftShapeOf(surface)
  if (shape.fields !== null) {
    const spec = formSpecOfSurface(surface)
    /** @type {Record<string, unknown>} */
    const fieldProperties = {}
    for (const field of spec?.fields ?? []) {
      fieldProperties[field.key] = {
        type: 'string',
        description:
          `${field.label}${field.required ? '（必填）' : ''}${field.placeholder === undefined ? '' : `，${field.placeholder}`}`,
      }
    }
    properties.draft = {
      type: 'object',
      additionalProperties: false,
      description: '已知内容作为草稿推给界面（员工可以改）；给不出就整个省略。',
      properties: fieldProperties,
    }
  } else if (shape.actions.length > 0) {
    const texts = shape.actions.filter((item) => item.text !== undefined)
    const withStatements = shape.actions.filter((item) => item.statementIds === true)
    /** @type {Record<string, unknown>} */
    const draftProperties = {
      action: {
        type: 'string',
        enum: shape.actions.map((item) => item.action),
        description:
          '建议办的动作；必须是服务端此刻给这条任务的动作。' +
          texts.map((item) => `${item.action} 要带 text（${item.text}）`).join('；') +
          (withStatements.length > 0
            ? `；${withStatements.map((item) => item.action).join('、')} 要带 statementIds`
            : ''),
      },
    }
    if (texts.length > 0) {
      draftProperties.text = {
        type: 'string',
        description: `建议的文字原文，员工可以改。${texts.map((item) => item.action).join('、')} 必填；其余动作不收文字，给了会被拒绝。`,
      }
    }
    if (withStatements.length > 0) {
      draftProperties.statementIds = {
        type: 'array',
        items: { type: 'integer' },
        description: `建议勾选的流水 id（${withStatements.map((item) => item.action).join('、')} 必填，非空）。`,
      }
    }
    properties.draft = {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      description: '把「要办哪个动作 + 已知的意见 / 流水」推给界面；只展开办理框，不落锤。',
      properties: draftProperties,
    }
  }
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    required,
  }
}

/**
 * 界面 → 模型工具的描述：标题、意图、草稿口径与「由谁落锤」都从登记派生。
 * @param {Surface} surface
 * @returns {string}
 */
export function describeSurface(surface) {
  const shape = draftShapeOf(surface)
  const draft =
    shape.fields !== null
      ? `可以把已知内容作为草稿推过去（draft）：只填你确实知道的字段，员工可以改。`
      : shape.actions.length > 0
        ? `可以把「要办哪个动作 + 已知的意见 / 流水」作为草稿推过去（draft）：只展开办理框并预填，不落锤。`
        : '这个面不收草稿：不带 draft。'
  return (
    `把「${surface.title}」这个工作台界面转给员工。${surface.intent}` +
    `${draft}` +
    `打开只做导航，不发任何业务写；落锤由员工自己按：${surface.lands}` +
    `员工在对话里说「确认」不等于他按了提交。` +
    (surface.taskTypes !== undefined
      ? `这个面只能用在 ${surface.taskTypes.join(' / ')} 任务上：先让员工选中这类任务，再推草稿。`
      : '') +
    (shape.actions.length > 0
      ? '推草稿前会话必须已绑定这条任务：先不带 draft 打开一次，员工选中后再推。'
      : '')
  )
}

/**
 * 全部界面 → 模型工具规格（插件顶层按它注册工具）。
 * @returns {{ name: string, surface: Surface, description: string, parameters: Record<string, unknown> }[]}
 */
export function uiToolSpecs() {
  return LEGACY_SURFACES.map((surface) => ({
    name: toolNameOf(surface),
    surface,
    description: describeSurface(surface),
    parameters: parametersOf(surface),
  }))
}
