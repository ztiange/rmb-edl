/**
 * ensure：把一个任务收敛到「有且只有一条绑定、有且只有一个默认会话」。
 *
 * 四条不变量：
 * 1. 同一绑定键的 ensure 串行执行——并发双击只创建一次会话（V06）。
 * 2. 指纹不符就重建：任务主键被复用（换库／重置种子）时不沿用旧会话（V04）。
 * 3. 工作区换了就补建：DSH 改不了已有会话的 cwd，所以新会话顶替默认，旧会话留着不删。
 * 4. 绑定只有 host 一个写入点，客户端不缓存绑定；失败时把会话 id 带出来，
 *    便于排查孤立的空会话，而不是假装成功。
 *
 * 这里不碰 DSH 运行时：会话创建、存储、时间都由调用方注入，便于单测。
 */
import {
  bindingKeyOf,
  fingerprintOf,
  sessionTitleOf,
  WorkspaceError,
} from './contract.mjs'

/** 单个任务最多保留的会话数；超过说明调用方在刷会话，而不是在用工作台。 */
const MAX_SESSIONS_PER_TASK = 100
/** 写入重试次数（创建会话之后 put 失败最难受：会留下孤立的空会话）。 */
const PUT_ATTEMPTS = 3

/**
 * 按键串行化的队列。
 *
 * 只保证同键不交错，不排队不同键；任务结束后清理尾指针，避免 map 长住。
 * @returns {(key: string, task: () => Promise<any>) => Promise<any>}
 */
export function createKeyedQueue() {
  /** @type {Map<string, Promise<void>>} */
  const tails = new Map()
  return function run(key, task) {
    const previous = tails.get(key) ?? Promise.resolve()
    const next = previous.then(task, task)
    /** @type {Promise<void>} */
    const guard = next.then(
      () => {},
      () => {},
    )
    tails.set(key, guard)
    void guard.then(() => {
      if (tails.get(key) === guard) tails.delete(key)
    })
    return next
  }
}

/**
 * 建一个绑定协调器：注入存储、会话创建与时间源。
 * @param {{
 *   store: import('./binding.mjs').BindingStore,
 *   createSession: (context: { title: string, taskId: number, workspace: string }) => Promise<string>,
 *   now?: () => string,
 *   logger?: { warn: (message: string) => void, info?: (message: string) => void },
 *   queue?: (key: string, task: () => Promise<any>) => Promise<any>,
 * }} options
 * @returns {BindingCoordinator}
 */
export function createBindingCoordinator({ store, createSession, now = () => new Date().toISOString(), logger, queue }) {
  const runSerial = queue ?? createKeyedQueue()

  /**
   * 读取绑定，不创建、不写入。
   * @param {{ namespace: string, accountId: string, taskId: number }} scope
   * @returns {import('./contract.mjs').BindingRecord|undefined}
   */
  function read({ namespace, accountId, taskId }) {
    return store.get(bindingKeyOf(namespace, accountId, taskId))
  }

  /**
   * 收敛：有且只有一个默认会话，且指纹与当前任务一致、会话落在当前工作区上。
   * @param {{ namespace: string, accountId: string, task: import('./contract.mjs').WireTask, workspace: string }} scope
   * @returns {Promise<{ binding: import('./contract.mjs').BindingRecord, reused: boolean, created: boolean, superseded: string|null, workspaceChanged: boolean }>}
   */
  async function ensure({ namespace, accountId, task, workspace }) {
    if (typeof workspace !== 'string' || workspace === '') {
      throw new WorkspaceError(503, 'workspace-not-configured', '未配置工作区目录：不能为任务建会话')
    }
    const key = bindingKeyOf(namespace, accountId, task.taskId)
    return runSerial(key, async () => {
      const fingerprint = fingerprintOf(task)
      const existing = store.get(key)
      const sameTask = existing !== undefined && existing.fingerprint === fingerprint
      const sameWorkspace = existing !== undefined && existing.workspace === workspace
      if (sameTask && sameWorkspace) {
        return { binding: existing, reused: true, created: false, superseded: null, workspaceChanged: false }
      }

      const title = sessionTitleOf(task)
      const sessionId = await createSession({ title, taskId: task.taskId, workspace })
      const stamp = now()
      /** @type {import('./contract.mjs').BindingRecord} */
      let next
      if (sameTask) {
        // 工作区变了：会话的 cwd 改不了，只能新建一条顶替默认；旧会话留着，员工还能回去看
        if (existing.sessions.length >= MAX_SESSIONS_PER_TASK) {
          throw new WorkspaceError(409, 'too-many-sessions', `任务 ${task.taskId} 的会话数已达上限`)
        }
        next = {
          ...existing,
          workspace,
          defaultSessionId: sessionId,
          sessions: [...existing.sessions, { sessionId, origin: 'workspace', createdAt: stamp }],
          updatedAt: stamp,
        }
      } else {
        next = {
          serverNamespace: namespace,
          accountId,
          taskId: task.taskId,
          fingerprint,
          label: title,
          defaultSessionId: sessionId,
          sessions: [{ sessionId, origin: 'ensure', createdAt: stamp }],
          supersededFingerprint: existing === undefined ? null : existing.fingerprint,
          workspace,
          createdAt: stamp,
          updatedAt: stamp,
        }
      }
      await persist(key, next)
      if (sameTask) {
        logger?.warn?.(
          `rmb-workspace: 任务 ${task.taskId} 的工作区已变（${existing.workspace ?? '未知'} → ${workspace}），` +
            `已新建会话 ${sessionId} 作为默认；旧会话 ${existing.defaultSessionId} 保留但不再是默认会话`,
        )
      } else if (existing !== undefined) {
        logger?.warn?.(
          `rmb-workspace: 任务 ${task.taskId} 的绑定指纹已变（${existing.fingerprint} → ${fingerprint}），` +
            `已重建会话 ${sessionId}；旧会话 ${existing.defaultSessionId} 不再作为默认会话`,
        )
      }
      return {
        binding: next,
        reused: false,
        created: true,
        superseded: sameTask ? null : existing?.fingerprint ?? null,
        workspaceChanged: sameTask,
      }
    })
  }

  /**
   * 把用户新建的会话挂到当前任务下（不改默认会话，不重绑别的任务）。
   * @param {{ namespace: string, accountId: string, task: import('./contract.mjs').WireTask, sessionId: string, workspace: string }} scope
   * @returns {Promise<{ binding: import('./contract.mjs').BindingRecord, added: boolean }>}
   */
  async function attach({ namespace, accountId, task, sessionId, workspace }) {
    const key = bindingKeyOf(namespace, accountId, task.taskId)
    return runSerial(key, async () => {
      const fingerprint = fingerprintOf(task)
      const current = store.get(key)
      if (current === undefined) {
        throw new WorkspaceError(409, 'not-bound', '该任务还没有默认会话，请先选择任务再新建会话')
      }
      if (current.fingerprint !== fingerprint) {
        throw new WorkspaceError(409, 'binding-stale', '任务已变化（指纹不符），请重新选择任务')
      }
      if (current.workspace !== workspace) {
        throw new WorkspaceError(409, 'binding-stale', '任务已变化（工作区已切换），请重新选择任务')
      }
      if (current.sessions.some((s) => s.sessionId === sessionId)) {
        return { binding: current, added: false }
      }
      const owner = store.findBySession(sessionId, { accountId, namespace })
      if (owner !== undefined && owner.taskId !== task.taskId) {
        throw new WorkspaceError(
          409,
          'session-bound-elsewhere',
          `会话已属于任务 ${owner.taskId}，不能重绑到任务 ${task.taskId}`,
        )
      }
      if (current.sessions.length >= MAX_SESSIONS_PER_TASK) {
        throw new WorkspaceError(409, 'too-many-sessions', `任务 ${task.taskId} 的会话数已达上限`)
      }
      const stamp = now()
      /** @type {import('./contract.mjs').BindingRecord} */
      const next = {
        ...current,
        sessions: [...current.sessions, { sessionId, origin: 'new', createdAt: stamp }],
        updatedAt: stamp,
      }
      await persist(key, next)
      return { binding: next, added: true }
    })
  }

  /**
   * 反查会话归属（历史会话恢复时不静默绑到当前选中任务）。
   * @param {string} sessionId
   * @param {{ accountId: string, namespace: string }} scope 身份范围；缺了就不给结果
   * @returns {import('./contract.mjs').BindingRecord|undefined}
   */
  function lookupSession(sessionId, scope) {
    return store.findBySession(sessionId, scope)
  }

  /**
   * 写入绑定；重试用于「会话已创建但 put 失败」的窄窗口。
   * @param {string} key
   * @param {import('./contract.mjs').BindingRecord} record
   */
  async function persist(key, record) {
    let lastError
    for (let attempt = 1; attempt <= PUT_ATTEMPTS; attempt += 1) {
      try {
        await store.put(key, record)
        return
      } catch (error) {
        lastError = error
        logger?.warn?.(
          `rmb-workspace: 绑定写入失败（第 ${attempt}/${PUT_ATTEMPTS} 次，key=${key}）：${String(error?.message ?? error)}`,
        )
        if (attempt < PUT_ATTEMPTS) await delay(100 * attempt)
      }
    }
    throw new WorkspaceError(
      500,
      'binding-persist-failed',
      `绑定写入失败，会话 ${record.defaultSessionId} 已创建但未记录到存储`,
      { sessionId: record.defaultSessionId, cause: String(lastError?.message ?? lastError) },
    )
  }

  return { ensure, attach, read, lookupSession, queue: runSerial }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * @typedef {object} BindingCoordinator
 * @property {(scope: { namespace: string, accountId: string, task: import('./contract.mjs').WireTask, workspace: string }) => Promise<{ binding: import('./contract.mjs').BindingRecord, reused: boolean, created: boolean, superseded: string|null, workspaceChanged: boolean }>} ensure
 * @property {(scope: { namespace: string, accountId: string, task: import('./contract.mjs').WireTask, sessionId: string, workspace: string }) => Promise<{ binding: import('./contract.mjs').BindingRecord, added: boolean }>} attach
 * @property {(scope: { namespace: string, accountId: string, taskId: number }) => (import('./contract.mjs').BindingRecord|undefined)} read
 * @property {(sessionId: string, scope: { accountId: string, namespace: string }) => (import('./contract.mjs').BindingRecord|undefined)} lookupSession
 * @property {(key: string, task: () => Promise<any>) => Promise<any>} queue
 */
