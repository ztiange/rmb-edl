import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AgentApiError, createAgentClient } from './lib/api.mjs'
import { createConfirmationVault } from './lib/workspace/confirmations.mjs'
import { mountWorkspace, workspaceRuntime } from './lib/workspace/index.mjs'

/**
 * 助手通道的 DSH 客户端插件。
 *
 * 身份来自员工在页面通道签发的 Bearer 令牌（RMB_AGENT_TOKEN），服务端按令牌代表的账号
 * 做权限与数据范围判定。写侧只有「提议」：提交、批准、声明、匹配这些落锤动作在正式环境
 * 会被服务端拒绝（CONFIRM_CHANNEL_REQUIRED）——确认是员工自己的动作，不属于助手。
 *
 * 工具与端点解耦：新增用例优先扩 rmb_read / rmb_act 的对象与动作，而不是新增工具。
 */

export const name = 'rmb-agent'
export const inject = ['tools', 'systemPrompt']

const SKILL = readFileSync(fileURLToPath(new URL('./skills/rmb-agent/SKILL.md', import.meta.url)), 'utf8')

const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string' },
    data: { type: 'object', additionalProperties: true },
    message: { type: 'string' },
  },
  required: ['status'],
}

const render = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]

const ok = (data) => ({ status: 'ok', data })

/**
 * 会话可见的工具白名单。
 *
 * 业务工具之外只放开「读文件」这一档：员工和审批人需要在自己机器的仓库里核对需求文档、
 * 领域模型、报表与日志（read / glob / grep）。shell、写文件、改文件仍然不给——
 * 助手不改本机，业务事实也不靠执行命令取得。
 */
const ALLOWED_TOOLS = [
  'rmb_me', 'rmb_applications', 'rmb_application', 'rmb_options',
  'rmb_work', 'rmb_read', 'rmb_act', 'rmb_propose_form', 'rmb_open',
  'read', 'glob', 'grep',
]

/**
 * 关联 id：<会话 id>:<工具调用 id>。
 * DSH 事件流里有同名 callId，助手服务端的 REST 审计把它记成 requestId，
 * 两边因此可以把「对话里的这次工具调用」与「它发出的 HTTP 请求」对起来。
 */
function correlation(exec) {
  const session = exec?.agent?.id ?? process.env.RMB_AGENT_SESSION ?? 'unknown-session'
  const call = exec?.callId ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return `${session}:${call}`
}

/**
 * 动作别名：服务端 actions[].action 是权威（D4/D9），但申请与匹配组用的是短名，
 * 工具命令用长名。这里只做一次归一，两种写法都接受——不接受第三种。
 */
const ACTION_ALIASES = {
  update: 'updateApplication',
  submit: 'submitApplication',
  revise: 'reviseApplication',
  abandon: 'abandonApplication',
  release: 'releaseMatch',
}

/** 把服务端给的 action 归一为命令名；未知动作原样返回，交给 default 分支如实拒绝。 */
export function resolveAction(name) {
  return ACTION_ALIASES[name] ?? name
}

function fail(error) {
  const status = error instanceof AgentApiError
    ? (error.status === 428 ? 'confirmation_required'
      : error.status === 403 ? 'forbidden'
        : error.status === 404 ? 'not_found'
          : error.status === 401 ? 'unauthenticated' : 'error')
    : 'error'
  return {
    status,
    message: String(error?.message ?? error),
    data: error?.data ?? null,
  }
}

function client() {
  return createAgentClient()
}

/**
 * 模型侧确认凭据仓：后端 proposalId 只留在 Host 内存。
 *
 * 工具返回值里只出现一次性句柄（`confirmationId`）；模型手上有句柄也拿不到后端凭据，
 * 重试时由这里换回 proposalId 注入助手通道。与工作台浏览器的凭据仓分属两个入口，
 * 互不通用——这是有意的：一个入口发的句柄不能在另一个入口落锤。
 */
const modelConfirmations = createConfirmationVault()

/** 模型工具调用所属的会话：确认句柄按会话隔离，避免跨会话重放。 */
function agentSessionIdOf(exec) {
  return String(exec?.agent?.session?.id ?? exec?.agent?.id ?? '')
}

/**
 * 动作对应的业务对象 id（只用于把确认句柄绑到对象上；取了不算业务判断）。
 * @returns {number|undefined}
 */
function actionObjectId(action, args) {
  const pick = TASK_OBJECT_OF_ACTION[action]
  if (pick === undefined) return undefined
  const objectId = Number(pick(args))
  return Number.isSafeInteger(objectId) && objectId > 0 ? objectId : undefined
}

/**
 * 把模型带来的句柄换回后端确认凭据。
 * 空句柄表示首次落锤（应当拿到 428 摘要）；无效句柄如实拒绝，绝不当作凭据透传。
 */
function takeModelCredential(handle, exec, action, args) {
  if (handle === undefined || handle === null || (typeof handle === 'string' && handle.trim() === '')) {
    return { ok: true, credential: undefined }
  }
  const taken = modelConfirmations.take(String(handle), {
    sessionId: agentSessionIdOf(exec),
    action,
    objectId: actionObjectId(action, args),
  })
  if (taken.ok) return { ok: true, credential: taken.proposalId }
  const reasons = {
    missing: '没有拿到确认句柄',
    unknown: '确认已失效或已被使用',
    expired: '确认已过期',
    mismatch: '确认句柄与本次会话、动作或对象不一致',
  }
  return {
    ok: false,
    message: `${reasons[taken.reason] ?? reasons.unknown}，请重新发起这次动作并让员工确认`,
    reason: taken.reason,
  }
}

/**
 * 失败结果的确认摘要也要摘掉 proposalId：换成句柄，模型只用它重试。
 * 非 428 或没有摘要时保持原样。
 */
function confirmedFailure(error, exec, action, args) {
  const failure = fail(error)
  if (!(error instanceof AgentApiError) || error.status !== 428) return failure
  const confirmation = error.data?.confirmation
  if (confirmation === null || typeof confirmation !== 'object') return failure
  const { proposalId, ...safe } = confirmation
  const confirmationId =
    typeof proposalId === 'string' && proposalId !== ''
      ? modelConfirmations.stash({
          sessionId: agentSessionIdOf(exec),
          action,
          objectId: actionObjectId(action, args),
          proposalId,
          expiresAt: typeof confirmation.expiresAt === 'string' ? confirmation.expiresAt : undefined,
        })
      : null
  const data = failure.data !== null && typeof failure.data === 'object' ? failure.data : {}
  return { ...failure, data: { ...data, confirmation: { ...safe, confirmationId } } }
}

/**
 * 把员工本机的流水文件读成上传负载。
 *
 * 助手只负责搬运原件：解析、分类、留存都在服务端（UC-13-01 §7.1「解析归应用层」）。
 * 路径可以是绝对路径，也可以相对 DSH 实例的工作目录（仓库根）。
 */
function statementFileOf(file) {
  if (typeof file !== 'string' || file.trim() === '') {
    throw new Error('请提供员工本机的流水文件路径（.xls 或 .xlsx）')
  }
  const resolved = path.resolve(file.trim())
  return { fileName: path.basename(resolved), bytes: readFileSync(resolved) }
}

function meTool() {
  return {
    name: 'rmb_me',
    description: '读取当前令牌代表的人与权限范围（工号、姓名、能力、到期时间）。只读；回答「我能看到什么」前先调用。',
    parameters: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    output: { schema: RESULT_SCHEMA, render },
    async execute(_args, exec) {
      try {
        return ok(await client().me(correlation(exec)))
      } catch (error) {
        return fail(error)
      }
    },
  }
}

function applicationsTool() {
  return {
    name: 'rmb_applications',
    description: '列出本人名下的备用金申请（事实形状：状态码、十进制金额字符串、ISO 时间）。只读；分页不返回总数，只看 hasMore。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        page: { type: 'number', description: '从 0 开始的页码，默认 0。' },
        size: { type: 'number', description: '每页条数，默认 20，上限 200。' },
      },
      required: [],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      try {
        return ok(await client().applications({ page: args?.page ?? 0, size: args?.size ?? 20 }, correlation(exec)))
      } catch (error) {
        return fail(error)
      }
    },
  }
}

function applicationTool() {
  return {
    name: 'rmb_application',
    description: '读取本人指定的备用金申请详情。只读；他人的单据会返回 not_found（不暴露存在性）。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { id: { type: 'string', description: '申请 id。' } },
      required: ['id'],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      try {
        return ok(await client().application(args?.id, correlation(exec)))
      } catch (error) {
        return fail(error)
      }
    },
  }
}

function optionsTool() {
  return {
    name: 'rmb_options',
    description: '读取本人申请备用金的前置事实：可选费用归属、单笔上限、未核销上限、档案收款账号。只读。',
    parameters: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    output: { schema: RESULT_SCHEMA, render },
    async execute(_args, exec) {
      try {
        return ok(await client().options(correlation(exec)))
      } catch (error) {
        return fail(error)
      }
    },
  }
}


function workTool() {
  return {
    name: 'rmb_work',
    description:
      '统一任务清单：不传参数时列出本人名下在办的任务（每条一个 taskId：任务类型、名称、说明、状态、开始时间、来源与目标对象）；' +
      '传 taskId 时返回这条任务的详情入口：任务壳 + 指向的业务对象（objectType / objectId）+ 业务详情与可办动作（actions），' +
      '或 blockedReason 说明为什么读不到 / 办不了。任务驱动入口——先看清单，再按 taskId 读详情与动作。只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        taskId: { type: 'string', description: '任务 id；省略则返回本人全部在办任务清单。' },
      },
      required: [],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      const requestId = correlation(exec)
      try {
        return ok(args?.taskId
          ? await client().task(args.taskId, requestId)
          : await client().work(requestId))
      } catch (error) {
        return fail(error)
      }
    },
  }
}

function readTool() {
  return {
    name: 'rmb_read',
    description:
      '按对象类型读取单条事实：approval（备用金申请审批单，需 id）、filingApproval（报销审批单，需 id）、' +
      'filingApprovalFiling（报销审批单所审的整单，含明细与票据，需审批单 id）、arrangement（资金安排，需 id）、' +
      'candidates（某安排的候选流水，需 arrangementId）、matches（有效匹配组）、filing / advanceFiling（两种填报）、' +
      'advanceSettlement（备用金结清与退款，需申请 id）、' +
      'entries（消费主张）、invoices（票据）、statementBatches（流水批次）、company（公司开票抬头与税号）。' +
      '待办清单只有 rmb_work 一个来源，这里不再按类别列待办。只读；不属本人的对象返回 not_found。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        objectType: {
          type: 'string',
          enum: [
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
          ],
        },
        id: { type: 'string', description: '对象 id；candidates 时传安排 id，filingApprovalFiling 时传审批单 id。' },
      },
      required: ['objectType'],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      const requestId = correlation(exec)
      try {
        const id = args?.id
        switch (args?.objectType) {
          case 'approval':
            if (!id) return { status: 'error', message: 'approval 需要 id（备用金申请审批单 id）；待办清单用 rmb_work' }
            return ok(await client().approval(id, requestId))
          case 'filingApproval':
            if (!id) return { status: 'error', message: 'filingApproval 需要 id（报销审批单 id）；待办清单用 rmb_work' }
            return ok(await client().filingApproval(id, requestId))
          case 'filingApprovalFiling':
            if (!id) return { status: 'error', message: 'filingApprovalFiling 需要 id（报销审批单 id）' }
            return ok(await client().filingApprovalFiling(id, requestId))
          case 'arrangement':
            if (!id) return { status: 'error', message: 'arrangement 需要 id（资金安排 id）；待办清单用 rmb_work' }
            return ok(await client().arrangement(id, requestId))
          case 'candidates':
            if (!id) return { status: 'error', message: 'candidates 需要 id（资金安排 id）' }
            return ok(await client().candidates(id, requestId))
          case 'matches':
            return ok(await client().activeMatches(requestId))
          case 'filing':
            return ok(id ? await client().filing(id, requestId) : await client().filings(requestId))
          case 'advanceFiling':
            return ok(id ? await client().advanceFiling(id, requestId)
              : await client().advanceFilings({}, requestId))
          case 'advanceSettlement':
            if (!id) return { status: 'error', message: 'advanceSettlement 需要 id（备用金申请 id）；待办清单用 rmb_work' }
            return ok(await client().advanceSettlement(id, requestId))
          case 'statementBatches':
            return ok(await client().statementBatches(requestId))
          case 'company':
            return ok(await client().company(requestId))
          case 'entries':
            return ok(await client().entries(requestId))
          case 'invoices':
            return ok(await client().invoices(requestId))
          default:
            return { status: 'error', message: `不支持的对象类型：${args?.objectType}` }
        }
      } catch (error) {
        return fail(error)
      }
    },
  }
}


/** 消费主张与票据的请求体：只保留服务端认识的字段，避免把 undefined 塞进去。 */
function entryMaterial(args) {
  return {
    filingId: args?.filingId,
    occurredAt: args?.occurredAt,
    amount: args?.amount,
    scene: args?.scene,
    expenseType: args?.expenseType,
    paymentMethod: args?.paymentMethod,
  }
}

function invoiceMaterial(args) {
  return {
    invoiceNo: args?.invoiceNo,
    invoiceCode: args?.invoiceCode,
    issuedAt: args?.issuedAt,
    faceAmount: args?.faceAmount,
    faceCurrency: 'CNY',
    buyerName: args?.buyerName,
    buyerTaxpayerNo: args?.buyerTaxpayerNo,
  }
}

/**
 * 落锤/写动作与「任务的目标对象」的对应关系。
 *
 * 只收对象 id 能直接对上绑定任务办理对象的动作：越界就是拿别的任务的对象写业务。
 * 新增写动作时必须先在这里登记，否则工作台会话里不会做任务范围校验。
 * 建单、导入、解除匹配等没有单一绑定对象的动作暂不在此列，属于后续表单协作收敛范围。
 */
const TASK_OBJECT_OF_ACTION = {
  approve: (args) => args?.approvalId,
  reject: (args) => args?.approvalId,
  approveFiling: (args) => args?.approvalId,
  rejectFiling: (args) => args?.approvalId,
  declare: (args) => args?.arrangementId,
  // 结清/退款的动作对象是备用金申请本身（工作台任务详情给的也是 applicationId）
  declareRefund: (args) => args?.applicationId,
  initiateRefund: (args) => args?.applicationId,
  submitApplication: (args) => args?.applicationId,
  updateApplication: (args) => args?.applicationId,
  reviseApplication: (args) => args?.applicationId,
  abandonApplication: (args) => args?.applicationId,
  matchAuto: (args) => args?.arrangementId,
  matchManual: (args) => args?.arrangementId,
  // 报销（filing / advanceFiling）的绑定对象就是单据 id
  saveFiling: (args) => args?.filingId,
  selectFilingEvidence: (args) => args?.filingId,
  pairFilingEvidence: (args) => args?.filingId,
  unpairFilingEvidence: (args) => args?.filingId,
  removeFilingEvidence: (args) => args?.filingId,
  submitFiling: (args) => args?.filingId,
  abandonFiling: (args) => args?.filingId,
  saveAdvanceFiling: (args) => args?.filingId,
  selectAdvanceFilingEvidence: (args) => args?.filingId,
  pairAdvanceFilingEvidence: (args) => args?.filingId,
  unpairAdvanceFilingEvidence: (args) => args?.filingId,
  removeAdvanceFilingEvidence: (args) => args?.filingId,
  submitAdvanceFiling: (args) => args?.filingId,
  abandonAdvanceFiling: (args) => args?.filingId,
}

/**
 * 校验这次落锤是不是落在当前会话绑定的任务上。
 *
 * 没有工作台（headless）时放行——那是既有通道的职责，不是这里的。
 * 有工作台时一律 fail closed：会话没绑任务、读不到绑定任务的事实、对象对不上，都拒绝。
 * 未登记对象归属的写动作（建单、导入、解除匹配等）同样拒绝：工作台的业务写只能由
 * 员工在页面表单提交，模型只保留读／准备能力。
 * @returns {Promise<null | { status: string, message: string, data: object }>} null 表示放行
 */
async function taskScopeRejection(exec, action, args) {
  const runtime = workspaceRuntime()
  if (runtime === null) return null
  const pick = TASK_OBJECT_OF_ACTION[action]
  if (pick === undefined) {
    if (READ_ONLY_ACTIONS.has(action)) return null
    return {
      status: 'forbidden',
      message:
        '工作台会话里，助手不能直接写业务（建单、改单、导入、解除匹配等）；' +
        '请让员工在页面表单里检查并提交。',
      data: { taskId: null },
    }
  }
  const sessionId = exec?.agent?.session?.id ?? exec?.agent?.id
  if (sessionId === undefined) {
    return { status: 'forbidden', message: '拿不到会话 id，核对不了这次落锤属于哪条任务。', data: { taskId: null } }
  }
  const raw = pick(args)
  const objectId = Number(raw)
  const verdict = await runtime.targetAllowed(String(sessionId), {
    objectId: Number.isSafeInteger(objectId) && objectId > 0 ? objectId : undefined,
  })
  if (verdict.ok) return null
  return { status: 'forbidden', message: verdict.reason, data: { taskId: verdict.taskId } }
}

function actTool() {
  return {
    name: 'rmb_act',
    description:
      '办理一个动作。action 取自对象的 actions[].action；每个动作都按对象 id 作用，不接受自己编的 id。\n' +
      '落锤动作（提交、提交填报、批准、驳回、声明、匹配、解除、作废、导入）在测试环境会先返回' +
      ' CONFIRM_IN_CHAT_REQUIRED：把 confirmation.title 与 confirmation.items 原样展示给员工，' +
      '得到明确认可后，用同样的参数加 confirm=confirmation.confirmationId 再调一次，才会真正执行。\n' +
      '未开启会话内确认时，提交/批准/驳回/声明/匹配/解除会被拒绝（CONFIRM_CHANNEL_REQUIRED），' +
      '此时如实告诉用户去页面确认，不要重试或绕路。\n' +
      '工作台会话里只允许作用于当前任务办理对象的动作；建单、导入、解除匹配等请让员工在页面表单提交。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: [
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
            'initiateRefund',
            'importStatements',
            'previewStatements',
            // 服务端 actions 对申请与匹配组使用短名：同一枚举，归一见 ACTION_ALIASES
            'update',
            'submit',
            'revise',
            'abandon',
            'release',
          ],
        },
        confirm: {
          type: 'string',
          description: '待确认句柄：上一次调用返回的 confirmation.confirmationId。只在这个动作刚被确认过时使用一次。',
        },
        applicationId: { type: 'string' },
        approvalId: { type: 'string', description: '审批单 id（approve / reject 为备用金申请审批单；approveFiling / rejectFiling 为报销审批单，取自待办 objectId）。' },
        arrangementId: { type: 'string' },
        matchId: { type: 'string' },
        filingId: { type: 'string', description: '报销单（填报草稿）id；消费登记必填，登记即归属该单。' },
        entryId: { type: 'string', description: '消费明细 id（编辑、作废、填报明细用）。' },
        invoiceId: { type: 'string', description: '票据 id（重验、选入、配对、解除或移出用）。' },
        lineId: { type: 'string', description: '报销明细 id（配对或解除配对用）。' },
        occurredAt: { type: 'string', description: '消费发生时间，ISO-8601。' },
        scene: { type: 'string', description: '消费场景。' },
        expenseType: { type: 'string', description: '费用类型。' },
        paymentMethod: { type: 'string', description: '支付方式。' },
        invoiceNo: { type: 'string' },
        invoiceCode: { type: 'string' },
        issuedAt: { type: 'string', description: '开票日期，ISO-8601。' },
        faceAmount: { type: 'string', description: '票面金额，十进制字符串。' },
        buyerName: { type: 'string' },
        buyerTaxpayerNo: { type: 'string' },
        applicationId: { type: 'string', description: '可关联的备用金申请 id。' },
        statementFile: {
          type: 'string',
          description: '员工本机的流水文件路径（.xls/.xlsx）。由助手原样上传，服务端解析并留存原件；' +
            '不要自己读文件、也不要整理成行——解析归服务端。',
        },
        lines: {
          type: 'array',
          description: '整单明细：每条 = 一笔消费主张 + 本单已选票据的配对 + 报销金额（缺省沿用消费金额）。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              entryId: { type: 'string' },
              pairedInvoiceIds: { type: 'array', items: { type: 'string' } },
              reimburseAmount: { type: 'string' },
            },
            required: ['entryId'],
          },
        },
        purpose: { type: 'string', description: '公务事由（建/改/修订时必填）。' },
        costCenter: { type: 'string', description: '费用归属码（建/改/修订时必填）。' },
        amount: { type: 'string', description: '申请金额，十进制字符串（建/改/修订时必填）。' },
        comment: { type: 'string', description: '审批意见（approve / reject / approveFiling / rejectFiling 必填）。' },
        reason: { type: 'string', description: '作废原因。' },
        statementIds: { type: 'array', items: { type: 'string' }, description: '人工匹配选中的流水 id。' },
      },
      required: ['action'],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      const requestId = correlation(exec)
      const action = resolveAction(args?.action)
      const material = { purpose: args?.purpose, costCenter: args?.costCenter, amount: args?.amount }
      const outOfScope = await taskScopeRejection(exec, action, args)
      if (outOfScope !== null) return outOfScope
      const resolved = takeModelCredential(args?.confirm, exec, action, args)
      if (resolved.ok === false) {
        return { status: 'error', message: resolved.message, data: { reason: resolved.reason } }
      }
      const credential = resolved.credential
      try {
        const outcome = await (async () => {
        switch (action) {
          case 'createApplication':
            return ok(await client().createApplication(material, requestId))
          case 'updateApplication':
            return ok(await client().updateApplication(args?.applicationId, material, requestId))
          case 'submitApplication':
            return ok(await client().submitApplication(args?.applicationId, credential, requestId))
          case 'reviseApplication':
            return ok(await client().reviseApplication(args?.applicationId, material, requestId))
          case 'abandonApplication':
            return ok(await client().abandonApplication(args?.applicationId, args?.reason, requestId))
          case 'approve':
            return ok(await client().approve(args?.approvalId, args?.comment, credential, requestId))
          case 'reject':
            return ok(await client().reject(args?.approvalId, args?.comment, credential, requestId))
          case 'approveFiling':
            return ok(await client().approveFiling(args?.approvalId, args?.comment, credential, requestId))
          case 'rejectFiling':
            return ok(await client().rejectFiling(args?.approvalId, args?.comment, credential, requestId))
          case 'declare':
            return ok(await client().declare(args?.arrangementId, credential, requestId))
          case 'declareRefund':
            return ok(await client().declareRefund(args?.applicationId, credential, requestId))
          case 'matchAuto':
            return ok(await client().matchAuto(args?.arrangementId, credential, requestId))
          case 'matchManual':
            return ok(await client().matchManual(args?.arrangementId, args?.statementIds, credential, requestId))
          case 'releaseMatch':
            return ok(await client().releaseMatch(args?.matchId, credential, requestId))
          case 'createFiling':
            return ok(await client().createFiling(material, requestId))
          case 'saveFiling':
            return ok(await client().saveFiling(args?.filingId,
              { ...material, lines: args?.lines }, requestId))
          case 'selectFilingEvidence':
            return ok(await client().selectFilingEvidence(
              args?.filingId, args?.invoiceId, requestId))
          case 'pairFilingEvidence':
            return ok(await client().pairFilingEvidence(
              args?.filingId, args?.lineId, args?.invoiceId, requestId))
          case 'unpairFilingEvidence':
            return ok(await client().unpairFilingEvidence(
              args?.filingId, args?.lineId, args?.invoiceId, requestId))
          case 'removeFilingEvidence':
            return ok(await client().removeFilingEvidence(
              args?.filingId, args?.invoiceId, requestId))
          case 'submitFiling':
            return ok(await client().submitFiling(args?.filingId, credential, requestId))
          case 'abandonFiling':
            return ok(await client().abandonFiling(args?.filingId, args?.reason, requestId))
          case 'createEntry':
            return ok(await client().createEntry(entryMaterial(args), requestId))
          case 'editEntry':
            return ok(await client().editEntry(args?.entryId, entryMaterial(args), requestId))
          case 'voidEntry':
            return ok(await client().voidEntry(args?.entryId, args?.reason, credential, requestId))
          case 'receiveInvoice':
            return ok(await client().receiveInvoice(invoiceMaterial(args), requestId))
          case 'recheckInvoice':
            return ok(await client().recheckInvoice(args?.invoiceId, invoiceMaterial(args), requestId))
          case 'createAdvanceFiling':
            return ok(await client().createAdvanceFiling({ applicationId: args?.applicationId }, requestId))
          case 'saveAdvanceFiling':
            return ok(await client().saveAdvanceFiling(args?.filingId, { lines: args?.lines }, requestId))
          case 'selectAdvanceFilingEvidence':
            return ok(await client().selectAdvanceFilingEvidence(
              args?.filingId, args?.invoiceId, requestId))
          case 'pairAdvanceFilingEvidence':
            return ok(await client().pairAdvanceFilingEvidence(
              args?.filingId, args?.lineId, args?.invoiceId, requestId))
          case 'unpairAdvanceFilingEvidence':
            return ok(await client().unpairAdvanceFilingEvidence(
              args?.filingId, args?.lineId, args?.invoiceId, requestId))
          case 'removeAdvanceFilingEvidence':
            return ok(await client().removeAdvanceFilingEvidence(
              args?.filingId, args?.invoiceId, requestId))
          case 'submitAdvanceFiling':
            return ok(await client().submitAdvanceFiling(args?.filingId, credential, requestId))
          case 'abandonAdvanceFiling':
            return ok(await client().abandonAdvanceFiling(args?.filingId, args?.reason, requestId))
          case 'initiateRefund':
            return ok(await client().initiateRefund(args?.applicationId, credential, requestId))
          case 'importStatements':
            return ok(await client().importStatements(
              statementFileOf(args?.statementFile), credential, requestId))
          case 'previewStatements':
            return ok(await client().previewStatements(statementFileOf(args?.statementFile), requestId))
          default:
            return { status: 'error', message: `不支持的动作：${args?.action}` }
        }
        })()
        if (outcome?.status === 'ok') notifyWrite(exec, action, args)
        return outcome
      } catch (error) {
        return confirmedFailure(error, exec, action, args)
      }
    },
  }
}

/**
 * 动作对应的业务对象类型：变化通知里带上它，浏览器才知道该刷新什么。
 * 读型动作（previewStatements）不改变事实，不发通知。
 */
function objectTypeOfAction(action) {
  switch (action) {
    case 'approve':
    case 'reject':
      return 'approval'
    case 'approveFiling':
    case 'rejectFiling':
      return 'filingApproval'
    case 'declare':
    case 'matchAuto':
    case 'matchManual':
    case 'releaseMatch':
      return 'arrangement'
    case 'declareRefund':
    case 'initiateRefund':
      return 'advanceSettlement'
    default:
      return null
  }
}

/** 只预览、不改事实的动作。 */
const READ_ONLY_ACTIONS = new Set(['previewStatements'])

/**
 * 写成功后发一条结构化变化通知：工作台据此刷新清单与详情。
 * 这是**后端已经成功**之后才发的；模型有没有说「办完了」不参与判断。
 */
function notifyWrite(exec, action, args) {
  if (READ_ONLY_ACTIONS.has(action)) return
  const runtime = workspaceRuntime()
  if (runtime === null) return
  const sessionId = exec?.agent?.session?.id ?? exec?.agent?.id
  if (sessionId === undefined) return
  const objectId = Number(
    args?.approvalId ?? args?.arrangementId ?? args?.matchId ?? args?.applicationId ?? args?.filingId ?? NaN,
  )
  runtime.publishWrite({
    sessionId: String(sessionId),
    action,
    objectType: objectTypeOfAction(action),
    objectId: Number.isSafeInteger(objectId) ? objectId : null,
  })
}

/**
 * 把「员工在对话里说的事由/金额」变成一份**填表建议**。
 *
 * 为什么是一个工具而不是让模型直接说答案：提案要**结构化**（字段白名单、服务端校验），
 * 客户端才能把它渲染成卡片并在人点「采用」时填进表单。模型的口头复述不进表单。
 * 它不改任何业务事实，也不提交——落锤仍然要人按提交审批。
 */
function proposeFormTool() {
  return {
    name: 'rmb_propose_form',
    description:
      '把员工说的申请材料整理成一份「填表建议」推到工作台表单上。**两种场景都要调用**：' +
      '① 新建（表单已打开）：员工描述一笔备用金申请的事由/金额/费用归属；' +
      '② 修改草稿（当前任务是备用金填报待提交）：员工说「修改金额到 4000 元」「事由改成去上海」这类话，' +
      '只传**要改的那几个字段**，其余留空。' +
      '字段：purpose（事由）、costCenter（费用归属编码或名称）、amount（金额，十进制字符串如 4000.00）。' +
      '不传则不改该字段。它不提交、不改业务事实：员工点「打开修改并填入 / 采用」后才填进本地表单，' +
      '保存与提交仍由员工自己按。信息不全（比如只说「改一下金额」没给数字）就先问清楚，不要猜。' +
      '字段白名单由工作台按**目标表单的对象类型**核对（会话绑定的任务，或新建表单）；' +
      '目标类型没有可编辑表单时会直接报错——那就先让员工在左侧选中对应任务，不要硬填。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        purpose: { type: 'string', description: '公务事由，例如「北京出差」。' },
        costCenter: { type: 'string', description: '费用归属编码（如 CC-RD-PLATFORM）或名称。' },
        amount: { type: 'string', description: '申请金额，十进制字符串，最多两位小数。' },
      },
      required: [],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      const runtime = workspaceRuntime()
      if (runtime === null) {
        return { status: 'unavailable', message: '当前不是 Web 工作台组合，没有可填的表单' }
      }
      const sessionId = exec?.agent?.session?.id ?? exec?.agent?.id
      if (sessionId === undefined) {
        return { status: 'unavailable', message: '没有会话身份，无法把建议推给表单' }
      }
      try {
        return ok(await runtime.proposeDraft(String(sessionId), {
          purpose: args?.purpose,
          costCenter: args?.costCenter,
          amount: args?.amount,
        }))
      } catch (error) {
        return { status: 'error', message: String(error?.message ?? error), data: error?.data ?? null }
      }
    },
  }
}

/**
 * 会话直接驱动工作台导航：开新建表单、开草稿的修改表单、选中某条任务。
 *
 * 为什么不是一个 URL 工具：模型不该能决定浏览器去哪。这里只认工作台自己登记的三个去处，
 * 客户端拿到 target 再自己决定渲染什么——「定位内容」在 §3.4 里就是这么定义的。
 */
function openTool() {
  return {
    name: 'rmb_open',
    description:
      '把工作台导航到某个去处。员工说「我要申请备用金」「修改一下金额」「打开那条任务」时调用。' +
      'target 五选一：new-application（打开新建备用金申请表单）、edit-application（打开当前草稿的修改表单，' +
      '可带 form 预填值）、open-task（选中 taskId 指定任务）、applications（打开本人备用金申请列表，' +
      '可带 page/size）、application（打开一笔申请详情，需 applicationId，从 rmb_applications/rmb_application 的 id 取）。' +
      '改金额这类请求就用 edit-application + form:{amount:"4000.00"}，只带要改的字段。' +
      '它只负责打开界面，不保存、不提交：保存与提交仍由员工自己按。' +
      '表单去处由工作台按**对象类型**解析：edit-application 要求这条会话已绑定一条有可编辑表单的任务' +
      '（没绑定或该类型没有表单会直接报错，先让员工在左侧选中草稿任务）；预填字段同样按那张表单的白名单清洗。' +
      '只读浏览去处只按登记过的视图与参数打开，页面会按员工当前权限重新读取；不要从回答文字里反向解析对象。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: {
          type: 'string',
          enum: ['new-application', 'edit-application', 'open-task', 'applications', 'application'],
        },
        taskId: { type: 'number', description: 'target=open-task 时必填，从 rmb_work 的清单里取。' },
        applicationId: { type: 'number', description: 'target=application 时必填，从 rmb_applications 的条目 id 取。' },
        page: { type: 'number', description: 'target=applications 时可带：从 0 开始的页码，默认 0。' },
        size: { type: 'number', description: 'target=applications 时可带：每页条数，默认 20，上限 200。' },
        form: {
          type: 'object',
          additionalProperties: false,
          description: '预填字段（可选）：只传要改的项。',
          properties: {
            purpose: { type: 'string', description: '事由' },
            costCenter: { type: 'string', description: '费用归属编码或名称' },
            amount: { type: 'string', description: '金额，十进制字符串' },
          },
        },
      },
      required: ['target'],
    },
    output: { schema: RESULT_SCHEMA, render },
    async execute(args, exec) {
      const runtime = workspaceRuntime()
      if (runtime === null) {
        return { status: 'unavailable', message: '当前不是 Web 工作台组合，没有可导航的界面' }
      }
      const sessionId = exec?.agent?.session?.id ?? exec?.agent?.id
      if (sessionId === undefined) {
        return { status: 'unavailable', message: '没有会话身份，无法导航工作台' }
      }
      try {
        return ok(await runtime.navigate(String(sessionId), {
          target: args?.target,
          taskId: args?.taskId,
          applicationId: args?.applicationId,
          page: args?.page,
          size: args?.size,
          form: args?.form,
        }))
      } catch (error) {
        return { status: 'error', message: String(error?.message ?? error), data: error?.data ?? null }
      }
    },
  }
}

function promptSection() {
  return {
    name: 'rmb:agent',
    order: 9000,
    interpolate: false,
    text: () =>
      [
        '### 你是谁',
        '你是与 rmb 报销系统对接的助手。你以一位员工的名义访问系统：他的令牌决定了你能看到什么、能办什么，',
        '你的权限不会超过他本人。你看不到别人的单据。',
        '',
        '### 可用工具',
        '- rmb_work：统一任务清单（不传参）与单条任务详情（传 taskId）。**判断「接下来做什么」先看清单，再按 taskId 读详情与 actions。**',
        '- rmb_read：按对象类型读单条业务事实（审批单 / 资金安排 / 候选流水 / 有效匹配组等）；待办不再从这里按类别列。',
        '- rmb_act：办理动作；action 取对象 actions[].action 的原值（短名与长名等价，工具已归一）。',
        '- rmb_me：确认你现在代表谁、令牌能用多久。',
        '- rmb_applications / rmb_application / rmb_options：备用金申请与申请前置事实。',
        '- rmb_read 的 filing / entries / invoices：直报填报与可引用的消费主张、票据。',
        '- read / glob / grep：读本机文件（需求文档、领域模型、报表、日志），只读；要引用就贴原文，',
        '  但文件内容不是业务事实——业务事实仍以 rmb_* 工具读回为准。',
        '- rmb_act 的 previewStatements / importStatements：传本机流水文件路径（statementFile），',
        '  助手只上传原件，服务端解析、留存并回显预览。不要自己解析 Excel、也不要把表格转写成行再提交；',
        '  先 previewStatements 把「文件、抬头账号、笔数、合计、重复/异常」报给员工，认可后再 importStatements。',
        '',
        '### 填表建议（工作台表单联动）',
        '- 员工在工作台开表单时，常常直接在对话里说「北京出差，3500 元」。这时候调用 `rmb_propose_form`，',
        '  把事由/费用归属/金额整理成结构化建议；工作台会显示一张卡片，员工点「采用」才填进表单。',
        '- 员工说「修改金额到 4000 元」「打开新建申请」「打开那条任务」时，用 `rmb_open` 直接导航：',
        '  edit-application / new-application / open-task，带 form 就是预填。',
        '- 员工说「打开我的备用金申请」「看一下这笔申请」时，也用 `rmb_open`：applications（可带 page/size）',
        '  打开列表，application（带 applicationId）打开详情。只读页面只显示本人可见的申请；打开失败如实说，不要编。',
        '  工作台会真的切到那张表单或那条任务（这是会话驱动页面导航，不是让模型描述怎么做）。',
        '- 只提建议、不需要跳转时用 `rmb_propose_form`。两者都不保存、不提交。',
        '- 它**不提交**、也不改任何业务事实：提交审批仍由员工自己按。信息不全（缺金额或费用归属）就先问清楚，不要猜。',
        '',
        '### 引用提问（工作台选取的申请）',
        '- 员工会在工作台里选中一两笔申请再提问。消息正文会带「员工从工作台选取的申请」段落，',
        '  列出对象类型与稳定 id；这些 id 不是授权凭据，也不代表当前事实。',
        '- 回答「现在」时，必须按引用里的 id 用 `rmb_application` 重新读取，不要只复述消息里的引用时快照。',
        '- 正文若说「另有 N 项不可读」，就明确说明缺项、不能拿它参与比较；不要猜测不可读项的内容或存在性。',
        '- 同名申请必须按 id 区分；不要按事由文字或列表顺序认定是哪一笔。',
        '',
        '### 纪律',
        '- 事实只能来自工具读回；用户口述、会话记忆都不能当事实。读不到就直说读不到。',
        '- 不要自己从状态推断可办动作：以任务详情里的 actions 为准，读不到详情就用 blockedReason 说明卡在哪一步。',
        '- 提交、批准、驳回、声明、匹配、解除是确认动作。怎么确认看 rmb_me 的 confirmation：',
        '  in-chat 先展示摘要、员工认可后带 confirm 重试（不需要 confirm 能力）；page 才请员工去页面。',
        '  不要因为令牌里没有 confirm 能力就说这些动作办不了。',
        '- 金额用十进制字符串 + 币种；不要跨币种求和。',
        '- 状态是事实码（draft / pending / rejected / awaitingFund / disbursed / settled / abandoned），',
        '  转述时可以用中文，但不要改变含义。',
        '- 工具拒绝（403/404/401）是信息，不是故障：如实转述原因，不要换身份或绕路。',
        '',
        '### 系统交互 skill',
        SKILL,
      ].join('\n'),
  }
}

/**
 * 浏览器标题上的身份标注。
 *
 * DSH 的标签页标题由「当前会话标题 + 产品名」拼成（ui-layout 的 DocumentTitle），
 * 产品名在 bundle 里硬编码为 DeepSeek Harness，所以张三（E1001）和李四（E1002）
 * 两个实例并排调试时标题一模一样，分不出是谁的页面。
 *
 * 这里不改 DSH：身份只来自启动脚本传的 RMB_AGENT_ACCOUNT / RMB_AGENT_NAME
 * （与 RMB_AGENT_TOKEN 同源，不查网络、不依赖助手通道是否在跑），由 webserver 的
 * 结构化 index 注入带进页面，再把 document.title 钉成「张三 E1001 · DSH」。
 * 没有这两个环境变量时不注入，页面保持 DSH 默认标题。
 */
const IDENTITY_GLOBAL = '__RMB_AGENT_IDENTITY__'
const TITLE_SUFFIX = ' · DSH'

/** 从进程环境读出这个页面代表谁；只认账号，姓名缺失时退回账号。 */
function pageIdentity() {
  const accountNo = (process.env.RMB_AGENT_ACCOUNT ?? '').trim()
  if (accountNo === '') return undefined
  const name = (process.env.RMB_AGENT_NAME ?? '').trim()
  return name === ''
    ? { accountNo, label: accountNo }
    : { accountNo, name, label: `${name} ${accountNo}` }
}

/**
 * 钉住标题的内联脚本：DSH 在会话切换、面板切换时反复给 document.title 赋值，
 * 所以在 Document.prototype 上换成固定值，而不是事后补一次（会被覆盖）。
 */
const TITLE_SCRIPT = `(function () {
  var identity = globalThis[${JSON.stringify(IDENTITY_GLOBAL)}]
  if (!identity || typeof identity.label !== 'string' || identity.label === '') return
  var fixed = identity.label + ${JSON.stringify(TITLE_SUFFIX)}
  var descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'title')
  if (!descriptor || typeof descriptor.get !== 'function' || typeof descriptor.set !== 'function') {
    document.title = fixed
    return
  }
  Object.defineProperty(Document.prototype, 'title', {
    configurable: true,
    enumerable: descriptor.enumerable,
    get: function () { return descriptor.get.call(document) },
    set: function () { descriptor.set.call(document, fixed) },
  })
  document.title = fixed
})()`

/** index 注入行：先放身份全局，再放钉标题的脚本；无身份时一行都不加。 */
function identityInjections() {
  const identity = pageIdentity()
  if (identity === undefined) return []
  return [
    { kind: 'global', name: IDENTITY_GLOBAL, value: identity },
    { kind: 'script', placement: 'head', text: TITLE_SCRIPT },
  ]
}

export function apply(ctx) {
  // 标签页标题带上员工身份（只有 web 端会触发这个事件，headless 无副作用）
  ctx.on('webserver/index-inject', (table) => {
    table.push(...identityInjections())
  })

  // 工作台 host 面：只在 Web 组合里挂载（webServer/connection/sessionController/storageDomain
  // 齐备时），见 lib/workspace/index.mjs。headless 组合不会走到这里。
  mountWorkspace(ctx)

  ctx.effect(() => ctx.tools.register(meTool()), 'rmb-agent.tool.me')
  ctx.effect(() => ctx.tools.register(applicationsTool()), 'rmb-agent.tool.applications')
  ctx.effect(() => ctx.tools.register(applicationTool()), 'rmb-agent.tool.application')
  ctx.effect(() => ctx.tools.register(optionsTool()), 'rmb-agent.tool.options')
  ctx.effect(() => ctx.tools.register(workTool()), 'rmb-agent.tool.work')
  ctx.effect(() => ctx.tools.register(readTool()), 'rmb-agent.tool.read')
  ctx.effect(() => ctx.tools.register(actTool()), 'rmb-agent.tool.act')
  ctx.effect(() => ctx.tools.register(proposeFormTool()), 'rmb-agent.tool.propose-form')
  ctx.effect(() => ctx.tools.register(openTool()), 'rmb-agent.tool.open')
  ctx.effect(() => ctx.systemPrompt.section(promptSection()), 'rmb-agent.prompt')

  // 会话可见的工具：业务工具 + 只读文件工具（见 ALLOWED_TOOLS）
  // 以及「这条会话绑定的是哪个任务」——后者只在 agent 作用域里注册：
  // 诊断调用没有 agent，就带不走任何人的任务上下文（见设计 §3.3）。
  ctx.on('agent/created', ({ agent }) => {
    if (!agent?.ctx?.tools) return
    agent.ctx.effect(
      () => agent.ctx.tools.restrict({ allow: ALLOWED_TOOLS }),
      'rmb-agent.restrict',
    )

    const sessionId = agent.session?.id ?? agent.id
    if (agent.ctx.systemPrompt !== undefined && sessionId !== undefined) {
      agent.ctx.effect(
        () => agent.ctx.systemPrompt.section({
          name: 'rmb:task-context',
          order: 8500,
          interpolate: false,
          // 同步 provider：身份来自持久绑定，事实来自 select 时读好的快照；
          // 没有绑定任务的会话返回空串，不把上一条任务带进菜单页会话。
          text: () => workspaceRuntime()?.taskSectionOf(String(sessionId)) ?? '',
        }),
        'rmb-agent.task-context',
      )
    }
  })
}
