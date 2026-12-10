/**
 * 任务—会话绑定的持久层：一个 DSH storage-domain 领域。
 *
 * 为什么用 storage-domain 而不是自己写 JSON：领域形式已经给出「schema 校验 + 每条
 * 写都落到介质再改内存 + 按写入顺序发 domain/changed + 每领域一条写链」，
 * 绑定恰好需要这些语义（脏记录打开即报、并发写不交错、崩溃后能从介质恢复）。
 * 介质由 profile 的 storage-domain 配置决定（base 层路由到 json 后端，
 * 落在 `$DSH_HOME/storages`），本模块不碰任何后端接口。
 *
 * 依赖是**动态导入**的：storage-domain／zod 只在 Web 组合里才可能用到；
 * 缺失时工作台面不挂载（上层记录原因），而不是把 host 插件整个拖垮。
 */
import { bindingKeyOf, WorkspaceError } from './contract.mjs'

/** 领域名（`UNIT_NAME_RE`：小写字母开头，只含小写字母／数字／下划线）。 */
export const DOMAIN_NAME = 'rmb_task_binding'

/**
 * 领域版本：记录 schema 变化时递增，并声明 compatibleVersions。
 *
 * 新增字段（workspace）与新的 origin 取值都是**向后兼容**的：旧记录照旧能通过校验，
 * 所以版本保持 1 不动——单文档布局按版本严格相等打开（`stored version != expected`），
 * 盲目递增会让已存的绑定打不开。
 */
export const DOMAIN_VERSION = 1

/**
 * 打开绑定领域。
 *
 * 调用方拥有句柄生命周期（`store.close()`），通常挂在自己的 ctx.effect 上。
 * @param {{ storageDomain: { open: (spec: unknown) => Promise<any> }, logger?: { warn: (msg: string) => void, info?: (msg: string) => void } }} options
 * @returns {Promise<BindingStore>}
 */
export async function openBindingStore({ storageDomain, logger }) {
  if (!storageDomain || typeof storageDomain.open !== 'function') {
    throw new WorkspaceError(500, 'storage-unavailable', '没有 storageDomain 服务：无法持久化任务绑定')
  }
  let spec
  try {
    spec = await bindingSpec()
  } catch (error) {
    throw new WorkspaceError(
      500,
      'storage-unavailable',
      `缺少 storage-domain 运行时依赖（@deepseek-ai/dsh-storage-domain / zod）：${String(error?.message ?? error)}`,
    )
  }
  let domain
  try {
    domain = await storageDomain.open(spec)
  } catch (error) {
    throw new WorkspaceError(
      500,
      'storage-open-failed',
      `打开绑定领域失败（${String(error?.code ?? 'unknown')}）：${String(error?.message ?? error)}`,
      { code: error?.code ?? null },
    )
  }
  const table = domain.table('bindings')
  logger?.info?.(`rmb-workspace: 绑定领域已打开（${table.size} 条记录）`)
  return bindingStoreOf(table, domain)
}

/** 领域声明：记录形状即线上绑定的形状。 */
async function bindingSpec() {
  const [{ defineDomain, domainTable }, { z }] = await Promise.all([
    import('@deepseek-ai/dsh-storage-domain'),
    import('zod'),
  ])
  const sessionSchema = z.object({
    sessionId: z.string().min(1).max(128),
    origin: z.enum(['ensure', 'new', 'workspace']),
    createdAt: z.string().min(1),
  })
  const bindingSchema = z.object({
    serverNamespace: z.string().min(1),
    accountId: z.string().min(1),
    taskId: z.number().int().positive(),
    fingerprint: z.string().min(1),
    label: z.string(),
    defaultSessionId: z.string().min(1).max(128),
    sessions: z.array(sessionSchema).min(1),
    supersededFingerprint: z.string().nullable(),
    // 工作区根：旧记录没有这个字段，所以必须可选；缺了按「工作区未知」处理（下次选择任务时补建会话）
    workspace: z.string().min(1).optional(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  return defineDomain({
    name: DOMAIN_NAME,
    version: DOMAIN_VERSION,
    tables: { bindings: domainTable(bindingSchema) },
  })
}

/**
 * 把领域表包装成绑定仓储。
 *
 * 记录是普通不可变数据：读取直接返回已存对象，写入用 `put` 覆盖（不原地改）。
 * 反向索引（sessionId → 任务）不另存一张表：绑定条数就是「本人的任务数」量级，
 * 扫描内存快照比维护第二份真相更不容易出错。
 * @param {{ get: Function, put: Function, entries: Function, keys: Function, size: number }} table
 * @param {{ close: () => Promise<void> }} domain
 * @returns {BindingStore}
 */
function bindingStoreOf(table, domain) {
  return {
    /** @param {string} key */
    get: (key) => table.get(key),
    /**
     * @param {string} key
     * @param {import('./contract.mjs').BindingRecord} record
     */
    put: (key, record) => table.put(key, record),
    /** @returns {Array<[string, import('./contract.mjs').BindingRecord]>} */
    all: () => [...table.entries()],
    /**
     * 反查会话归属；同一个会话只应属于一个任务。
     *
     * 必须带身份范围：绑定按 `namespace\0accountId\0taskId` 分键，不带范围的反查会把
     * 别的账号／别的命名空间下的绑定当成自己的（写操作归属校验、prompt 注入都靠它）。
     * 范围缺失时返回 undefined（fail closed），不要退化成全表扫。
     * @param {string} sessionId
     * @param {{ accountId: string, namespace: string }} scope
     * @returns {import('./contract.mjs').BindingRecord|undefined}
     */
    findBySession: (sessionId, scope) => {
      if (scope === null || typeof scope !== 'object') return undefined
      for (const [, record] of table.entries()) {
        if (record.accountId !== scope.accountId || record.serverNamespace !== scope.namespace) continue
        if (record.defaultSessionId === sessionId) return record
        // 防御：合法记录一定带 sessions（open 时已按 schema 校验过）；
        // 这里不因为一条坏记录把整个反查打崩。
        if (Array.isArray(record.sessions) && record.sessions.some((s) => s.sessionId === sessionId)) {
          return record
        }
      }
      return undefined
    },
    /** @param {number} taskId */
    byTask: (taskId) => [...table.entries()].filter(([, record]) => record.taskId === taskId),
    get size() {
      return table.size
    },
    close: () => domain.close(),
  }
}

/**
 * @typedef {object} BindingStore
 * @property {(key: string) => (import('./contract.mjs').BindingRecord|undefined)} get
 * @property {(key: string, record: import('./contract.mjs').BindingRecord) => Promise<void>} put
 * @property {() => Array<[string, import('./contract.mjs').BindingRecord]>} all
 * @property {(sessionId: string, scope: { accountId: string, namespace: string }) => (import('./contract.mjs').BindingRecord|undefined)} findBySession
 * @property {(taskId: number) => Array<[string, import('./contract.mjs').BindingRecord]>} byTask
 * @property {number} size
 * @property {() => Promise<void>} close
 */

export { bindingKeyOf }
