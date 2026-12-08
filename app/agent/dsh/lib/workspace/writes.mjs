/**
 * 工作台的业务写动作：**全部走助手通道**（app/agent），不碰页面通道（app/web）。
 *
 * 为什么必须分开：
 * - agent-driven 的工作台是**另一个应用**，它的后端是助手通道；页面通道是员工用的传统 Web，
 *   两者各有自己的入口、会话与部署。工作台去借页面通道的登录态，等于把两个应用焊在一起，
 *   也多出第二个身份来源——这正是上一版做错的地方。
 * - 工作台的身份就是**实例的助手令牌**（员工自己签发、host 从环境读），不再需要额外登录。
 *
 * 落锤（提交/批准/驳回/声明）按助手通道自己的确认档位走：
 * - `in-chat`：第一次调用返回 428 + 服务端生成的确认摘要，工作台把摘要摆给员工看，
 *   员工点头后带 `X-RMB-Confirm` 重试同一请求；
 * - `direct`（仅开发）：直接落锤，需要令牌带 confirm 能力；
 * - `page`：助手通道拒绝（403 CONFIRM_CHANNEL_REQUIRED），工作台只能给「去页面通道」的出口。
 *
 * 诚实说明：`in-chat` **不是人机证明**——令牌持有者（因而模型）也看得到 proposalId 并能重试。
 * 它保证的是「提交什么被显式展示」和「每次落锤都有可审计的确认凭据」。真正的人证要等 D11
 * 的代理身份（agentToken + confirmationHandle），或留在页面通道。
 */
import { AgentApiError } from '../api.mjs'
import { WorkspaceError } from './contract.mjs'

/** 动作 → 助手通道的调用；参数统一在这里归一，路由层不再判断端点。 */
const CONFIRM_CALLS = {
  approve: (client, objectId, comment, confirmId, requestId) => client.approve(objectId, comment, confirmId, requestId),
  reject: (client, objectId, comment, confirmId, requestId) => client.reject(objectId, comment, confirmId, requestId),
  approveFiling: (client, objectId, comment, confirmId, requestId) =>
    client.approveFiling(objectId, comment, confirmId, requestId),
  rejectFiling: (client, objectId, comment, confirmId, requestId) =>
    client.rejectFiling(objectId, comment, confirmId, requestId),
  declare: (client, objectId, _comment, confirmId, requestId) => client.declare(objectId, confirmId, requestId),
  submit: (client, objectId, _comment, confirmId, requestId) =>
    client.submitApplication(objectId, confirmId, requestId),
}

/**
 * 建业务写通道。
 * @param {{ client: () => any, requestId: (prefix: string) => string, logger?: { warn: (message: string) => void } }} options
 */
export function createWriteChannel({ client, requestId, logger }) {
  /**
   * 执行一次落锤。
   *
   * @param {{ action: string, objectId: number, comment?: string, confirmId?: string }} request
   * @returns {Promise<{ ok: true, action: string, objectId: number, data: unknown, needConfirmation?: undefined } | { ok: false, needConfirmation: true, confirmation: unknown, action?: undefined, objectId?: undefined }>}
   */
  async function confirm({ action, objectId, comment, confirmId }) {
    const call = CONFIRM_CALLS[action]
    if (call === undefined) {
      throw new WorkspaceError(400, 'unsupported-action', `动作「${action}」不在工作台支持的落锤清单里`)
    }
    if (!Number.isSafeInteger(objectId) || objectId <= 0) {
      throw new WorkspaceError(400, 'bad-object-id', '落锤需要一个业务对象 id')
    }
    const api = client()
    try {
      const data = await call(api, objectId, comment ?? '', confirmId, requestId('workspace-confirm'))
      return { ok: true, action, objectId, data }
    } catch (error) {
      // 428：需要先把服务端生成的摘要摆给员工看，再带确认凭据重试
      if (error instanceof AgentApiError && error.status === 428) {
        return { ok: false, needConfirmation: true, confirmation: error.data?.confirmation ?? null }
      }
      throw mapError(error)
    }
  }

  /** 建草稿（提议，不需要确认）。 */
  async function createApplication(material) {
    return guard(() => client().createApplication(material, requestId('workspace-create')))
  }

  /** 改草稿 / 驳回后修订。 */
  async function updateApplication(applicationId, material, mode) {
    const api = client()
    return guard(() =>
      mode === 'revise'
        ? api.reviseApplication(applicationId, material, requestId('workspace-revise'))
        : api.updateApplication(applicationId, material, requestId('workspace-update')),
    )
  }

  /** 作废草稿：必须给原因。 */
  async function abandonApplication(applicationId, reason) {
    return guard(() => client().abandonApplication(applicationId, reason, requestId('workspace-abandon')))
  }

  /** 表单前置信息（费用归属、额度、收款账号）。 */
  async function options() {
    return guard(() => client().options(requestId('workspace-options')))
  }

  async function guard(run) {
    try {
      return await run()
    } catch (error) {
      throw mapError(error)
    }
  }

  return { confirm, createApplication, updateApplication, abandonApplication, options }
}

/** 助手通道错误 → 工作台错误：保留拒绝原因，不把业务拒绝说成系统故障。 */
function mapError(error) {
  if (error instanceof WorkspaceError) return error
  if (error instanceof AgentApiError) {
    const message = error.message ?? `助手通道拒绝了这次请求（${error.status}）`
    if (error.status === 401) return new WorkspaceError(401, 'agent-token', message, error.data)
    if (error.status === 403) {
      // CONFIRM_CHANNEL_REQUIRED 是「确认只能在页面通道」：这是业务边界，不是故障
      const code = typeof error.code === 'string' ? error.code : 'forbidden'
      return new WorkspaceError(409, code === 'CONFIRM_CHANNEL_REQUIRED' ? 'confirm-page-required' : 'forbidden', message, error.data)
    }
    if (error.status === 404) return new WorkspaceError(404, 'not-found', message, error.data)
    if (error.status === 400) return new WorkspaceError(400, 'business-rejected', message, error.data)
    return new WorkspaceError(502, 'agent-error', message, { status: error.status, code: error.code })
  }
  return new WorkspaceError(502, 'agent-error', String(error?.message ?? error))
}
