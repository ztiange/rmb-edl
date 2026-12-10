/**
 * 工作台 host 面的挂载点。
 *
 * 只有当组成里同时有 webServer、connection、sessionController、storageDomain 时才挂载：
 * headless／纯 CLI 组合没有这些服务，插件照旧只提供 `rmb_*` 工具，不因为多了个 Web 面
 * 就把自己变成 pending。这里用 `ctx.inject` 惰性挂载，而不是写进插件顶层 `inject`。
 */
import { PREFIX } from './contract.mjs'
import { createWorkspaceHost } from './routes.mjs'

/** 缺一个都不挂载：没有栅栏或没有会话控制器的工作台面不是工作台。 */
const REQUIRED_SERVICES = ['webServer', 'connection', 'sessionController', 'storageDomain']

/**
 * 已挂载的工作台 host（单页单实例）。
 *
 * 工具与 agent 作用域的 prompt 都要读它：会话绑定哪条任务、事实快照是什么、写操作能不能落到这个对象。
 * 没挂载（headless／纯 CLI 组合）时保持 null，调用方按「没有工作台」处理。
 */
let mounted = null

/**
 * 取当前已挂载的工作台 host；未挂载返回 null。
 * @returns {{
 *   taskSectionOf: (sessionId: string) => string,
 *   targetAllowed: (sessionId: string, target: { objectId?: number }) => Promise<{ ok: true } | { ok: false, taskId: number|null, reason: string }>,
 *   publishWrite: (change: { sessionId?: string, action?: string, objectType?: string|null, objectId?: number|null }) => void,
 *   openSurface: (sessionId: string, request: { surface?: string, params?: Record<string, unknown> }) => Promise<{ surface: string, target: string, taskId: number|null, objectType: string|null, form: Record<string, string>|null, viewKey: string|null, params: Record<string, number>|null, commandId: string }>,
 *   proposeSurface: (sessionId: string, request: { surface?: string, params?: Record<string, unknown>, draft?: unknown }) => Promise<{ proposalId: string, surface: string, objectType?: string, fields?: Record<string, string>, taskId?: number, action?: string, label?: string, comment?: string, statementIds?: number[]|null }>,
 * } | null}
 */
export function workspaceRuntime() {
  return mounted
}

/**
 * 在 Web 组合里挂载 `/rmb/workspace/*`。
 * @param {Record<string, any>} ctx host 插件上下文
 * @returns {void}
 */
export function mountWorkspace(ctx) {
  const logger = typeof ctx.logger === 'function' ? ctx.logger('rmb-workspace') : console
  ctx.inject(REQUIRED_SERVICES, (child) => {
    const host = createWorkspaceHost({ ctx: child, logger })
    mounted = host
    child.effect(
      () => child.webServer.register({ kind: 'prefix', path: PREFIX, handler: host.handler }),
      `rmb-workspace: ${PREFIX}`,
    )
    child.effect(
      () => () => {
        mounted = null
        // 关闭绑定领域：让 storage-domain 释放单元；失败只记日志（卸载路径不该二次抛错）
        void host.dispose().catch((error) => {
          logger?.warn?.(`rmb-workspace: 关闭绑定领域失败：${String(error?.message ?? error)}`)
        })
      },
      'rmb-workspace: binding store',
    )
    logger?.info?.(`rmb-workspace: 工作台 host 已挂载 ${PREFIX}`)
  })
}
