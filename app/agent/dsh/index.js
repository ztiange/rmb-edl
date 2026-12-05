import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AgentApiError, createAgentClient } from './lib/api.mjs'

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
  'rmb_work', 'rmb_read', 'rmb_act',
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

function actTool() {
  return {
    name: 'rmb_act',
    description:
      '办理一个动作。action 取自对象的 actions[].action；每个动作都按对象 id 作用，不接受自己编的 id。\n' +
      '落锤动作（提交、提交填报、批准、驳回、声明、匹配、解除、作废、导入）在测试环境会先返回' +
      ' CONFIRM_IN_CHAT_REQUIRED：把 confirmation.title 与 confirmation.items 原样展示给员工，' +
      '得到明确认可后，用同样的参数加 confirm=confirmation.proposalId 再调一次，才会真正执行。\n' +
      '未开启会话内确认时，提交/批准/驳回/声明/匹配/解除会被拒绝（CONFIRM_CHANNEL_REQUIRED），' +
      '此时如实告诉用户去页面确认，不要重试或绕路。',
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
          description: '待确认凭据：上一次调用返回的 confirmation.proposalId。只在这个动作刚被确认过时使用一次。',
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
      try {
        switch (action) {
          case 'createApplication':
            return ok(await client().createApplication(material, requestId))
          case 'updateApplication':
            return ok(await client().updateApplication(args?.applicationId, material, requestId))
          case 'submitApplication':
            return ok(await client().submitApplication(args?.applicationId, args?.confirm, requestId))
          case 'reviseApplication':
            return ok(await client().reviseApplication(args?.applicationId, material, requestId))
          case 'abandonApplication':
            return ok(await client().abandonApplication(args?.applicationId, args?.reason, requestId))
          case 'approve':
            return ok(await client().approve(args?.approvalId, args?.comment, args?.confirm, requestId))
          case 'reject':
            return ok(await client().reject(args?.approvalId, args?.comment, args?.confirm, requestId))
          case 'approveFiling':
            return ok(await client().approveFiling(args?.approvalId, args?.comment, args?.confirm, requestId))
          case 'rejectFiling':
            return ok(await client().rejectFiling(args?.approvalId, args?.comment, args?.confirm, requestId))
          case 'declare':
            return ok(await client().declare(args?.arrangementId, args?.confirm, requestId))
          case 'declareRefund':
            return ok(await client().declareRefund(args?.applicationId, args?.confirm, requestId))
          case 'matchAuto':
            return ok(await client().matchAuto(args?.arrangementId, args?.confirm, requestId))
          case 'matchManual':
            return ok(await client().matchManual(args?.arrangementId, args?.statementIds, args?.confirm, requestId))
          case 'releaseMatch':
            return ok(await client().releaseMatch(args?.matchId, args?.confirm, requestId))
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
            return ok(await client().submitFiling(args?.filingId, args?.confirm, requestId))
          case 'abandonFiling':
            return ok(await client().abandonFiling(args?.filingId, args?.reason, requestId))
          case 'createEntry':
            return ok(await client().createEntry(entryMaterial(args), requestId))
          case 'editEntry':
            return ok(await client().editEntry(args?.entryId, entryMaterial(args), requestId))
          case 'voidEntry':
            return ok(await client().voidEntry(args?.entryId, args?.reason, args?.confirm, requestId))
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
            return ok(await client().submitAdvanceFiling(args?.filingId, args?.confirm, requestId))
          case 'abandonAdvanceFiling':
            return ok(await client().abandonAdvanceFiling(args?.filingId, args?.reason, requestId))
          case 'initiateRefund':
            return ok(await client().initiateRefund(args?.applicationId, args?.confirm, requestId))
          case 'importStatements':
            return ok(await client().importStatements(
              statementFileOf(args?.statementFile), args?.confirm, requestId))
          case 'previewStatements':
            return ok(await client().previewStatements(statementFileOf(args?.statementFile), requestId))
          default:
            return { status: 'error', message: `不支持的动作：${args?.action}` }
        }
      } catch (error) {
        return fail(error)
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

  ctx.effect(() => ctx.tools.register(meTool()), 'rmb-agent.tool.me')
  ctx.effect(() => ctx.tools.register(applicationsTool()), 'rmb-agent.tool.applications')
  ctx.effect(() => ctx.tools.register(applicationTool()), 'rmb-agent.tool.application')
  ctx.effect(() => ctx.tools.register(optionsTool()), 'rmb-agent.tool.options')
  ctx.effect(() => ctx.tools.register(workTool()), 'rmb-agent.tool.work')
  ctx.effect(() => ctx.tools.register(readTool()), 'rmb-agent.tool.read')
  ctx.effect(() => ctx.tools.register(actTool()), 'rmb-agent.tool.act')
  ctx.effect(() => ctx.systemPrompt.section(promptSection()), 'rmb-agent.prompt')

  // 会话可见的工具：业务工具 + 只读文件工具（见 ALLOWED_TOOLS）
  ctx.on('agent/created', ({ agent }) => {
    if (!agent?.ctx?.tools) return
    agent.ctx.effect(
      () => agent.ctx.tools.restrict({ allow: ALLOWED_TOOLS }),
      'rmb-agent.restrict',
    )
  })
}
