// @ts-check
/**
 * Hello World 的最小领域适配器：一条假任务、一句假事实、两个页面面（一个带参数）。
 *
 * 三个端口各自只回答一件事：
 *
 * - `tasks`：框架的会话必须有任务身份，这里给一条固定任务（它不来自任何后端）；
 * - `resolveTarget`：把面解析成页面目标，**并把要显示的那句话一起放进去** ——
 *   界面上的 Hello, world / Hello，张三 是随事件到达的，不是壳硬编码的。
 *   `hello.person` 的姓名来自 `params.name`，由模型在工具入参里给出、host 校验后交到这里；
 * - `execute`：这一面没有落锤动作，被调到就明说，不假装成功。
 *
 * 真实域把这三个函数换成对后端的调用即可，形状不变。
 */
import { AgenticError, CODES } from '../../src/index.mjs'

/** 命名空间：绑定键与工具名前缀都从它来（`greet_ui_hello_world`）。 */
export const NAMESPACE = 'greet'
/** 唯一那条任务的 id。框架不假设它的形状，这里只是举一个不像业务主键的字符串。 */
export const TASK_ID = 'hello:world'
/** 带参数的那个面：姓名从工具入参来，不是壳里写死的。 */
export const PERSON_SURFACE_ID = 'hello.person'

/**
 * @typedef {object} HelloWorldOptions
 * @property {string} [accountId] 当前身份，默认 `E1001`
 * @property {string} [displayName]
 * @property {() => number} [now]
 */

/**
 * @param {HelloWorldOptions} [options]
 */
export function createHelloWorld(options = {}) {
  const accountId = options.accountId ?? 'E1001'
  const displayName = options.displayName ?? '张三'
  const now = options.now ?? (() => Date.now())
  /** 这个面被打开过几次：用它证明「同一面可以反复打开」，每次带自己的序号。 */
  let opens = 0

  /** @type {import('../../src/ports.mjs').TaskRef} */
  const task = {
    id: TASK_ID,
    type: 'hello',
    title: 'Hello, world',
    status: 'open',
    since: '2026-12-12T00:00:00.000Z',
    target: { type: 'greeting', id: 'world' },
  }

  /** @type {import('../../src/ports.mjs').DomainAdapter} */
  const adapter = {
    namespace: NAMESPACE,

    identity: async () => ({ accountId, displayName }),

    tasks: {
      list: async () => [task],
      detail: async (taskId) => {
        if (taskId !== TASK_ID) {
          throw new AgenticError(404, CODES.notFound, `Hello World 只有一条任务：${TASK_ID}`)
        }
        return {
          task,
          target: task.target,
          actions: [],
          blockedReason: 'Hello World 没有可办动作：它只演示「助手把界面转给 UI」',
          facts: { message: 'Hello, world', opens },
          asOf: new Date(now()).toISOString(),
        }
      },
    },

    fingerprintOf: (item) => `${item.type}|${item.target?.id ?? ''}|${item.status ?? ''}`,

    /** 面 → 页面目标；要显示的那句话随目标一起交给壳。参数已由 host 按登记清洗过。 */
    resolveTarget: async ({ surface, params }) => {
      opens += 1
      if (surface.id !== PERSON_SURFACE_ID) {
        return { kind: 'page', view: 'hello', params: { message: 'Hello, world', opens } }
      }
      // host 的 required 校验已经把空串挡在外面；到这里还是空，说明登记与校验分叉了，如实报错
      const name = typeof params?.name === 'string' ? params.name : ''
      if (name === '') {
        throw new AgenticError(400, CODES.badRequest, `「${surface.id}」必须带 name：host 没有兜住必填校验`)
      }
      return {
        kind: 'page',
        view: 'hello',
        params: { message: `Hello，${name}`, name, opens },
      }
    },

    execute: async () => {
      throw new AgenticError(409, CODES.domainError, 'Hello World 没有落锤动作：这一面只读')
    },
  }

  return { adapter, task }
}
