/**
 * 绑定、ensure 与任务上下文的单元测试（不依赖 DSH 运行时）。
 *
 * 覆盖 P2/P4 里能离线判定的部分：并发 ensure 只建一个会话、指纹失效重建、
 * 写失败重试、跨账号/跨后端隔离、任务上下文注入文本、提案与导航的白名单。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBindingCoordinator } from '../lib/workspace/ensure.mjs'
import { openBindingStore } from '../lib/workspace/binding.mjs'
import {
  bindingKeyOf,
  fingerprintOf,
  sessionIdOf,
  sessionTitleOf,
  taskDetailOf,
  taskIdOf,
  taskOf,
} from '../lib/workspace/contract.mjs'
import { actionsOf, contextOf, createTaskContextStore, renderTaskSection } from '../lib/workspace/context.mjs'

const NOW = '2026-12-07T05:00:00.000Z'
const WS = '/srv/rmb-workspace/e1001'
const TASK = taskOf({
  taskId: 101,
  taskType: 'advanceApproval',
  taskName: '张伟 · 差旅备用金 3,500',
  status: 'processing',
  since: '2026-12-06T08:00:00Z',
  sourceKind: 'process',
  targetType: 'rmb.domain.authorder.ExpenseApplicationApproval',
  targetId: 9001,
})
const DETAIL = taskDetailOf({
  asOf: '2026-12-07T08:18:28.567421Z',
  task: TASK,
  objectType: 'advanceApproval',
  objectId: 9001,
  detail: {
    id: 9001,
    applicantName: '张三',
    purpose: '差旅备用金',
    amount: '3500.00',
    currency: 'CNY',
    outcome: 'PENDING',
    actions: {
      actions: [{ action: 'approve', label: '批准', requiresConfirmation: true }],
      blockedReason: null,
    },
  },
  blockedReason: null,
})
const BINDING = {
  serverNamespace: 'http://127.0.0.1:8341',
  accountId: 'E1002',
  taskId: 101,
  fingerprint: fingerprintOf(TASK),
  label: '张伟 · 差旅备用金 3,500',
  defaultSessionId: 'session-1',
  sessions: [{ sessionId: 'session-1', origin: 'ensure', createdAt: NOW }],
  supersededFingerprint: null,
  createdAt: NOW,
  updatedAt: NOW,
}

function fakeStore() {
  const rows = new Map()
  let failing = 0
  return {
    get: (key) => rows.get(key),
    put: async (key, value) => {
      if (failing > 0) {
        failing -= 1
        throw new Error('medium unavailable')
      }
      rows.set(key, value)
    },
    all: () => [...rows.entries()],
    byTask: (taskId) => [...rows.entries()].filter(([, record]) => record.taskId === taskId),
    findBySession: (sessionId, scope) => {
      for (const [, record] of rows.entries()) {
        if (record.accountId !== scope.accountId || record.serverNamespace !== scope.namespace) continue
        if (record.defaultSessionId === sessionId) return record
        if (Array.isArray(record.sessions) && record.sessions.some((s) => s.sessionId === sessionId)) return record
      }
      return undefined
    },
    get size() {
      return rows.size
    },
    close: async () => {},
    failNext: (n) => {
      failing = n
    },
  }
}

function fakeSessions() {
  let n = 0
  const created = []
  return {
    create: async ({ title, taskId, workspace }) => {
      n += 1
      const sessionId = `session-${n}`
      created.push({ sessionId, title, taskId, workspace })
      return sessionId
    },
    created,
  }
}

function coordinatorOf({ store = fakeStore(), sessions = fakeSessions(), logger } = {}) {
  return {
    store,
    sessions,
    coordinator: createBindingCoordinator({ store, createSession: sessions.create, now: () => NOW, logger }),
  }
}

test('首次 ensure 建一个会话并写入绑定；再 ensure 复用（V01/V04）', async () => {
  const { store, sessions, coordinator } = coordinatorOf()
  const first = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  assert.equal(first.reused, false)
  assert.equal(first.binding.defaultSessionId, 'session-1')
  assert.equal(first.binding.fingerprint, fingerprintOf(TASK))
  assert.equal(store.size, 1)
  assert.equal(sessions.created[0].title, '张伟 · 差旅备用金 3,500')

  const second = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  assert.equal(second.reused, true)
  assert.equal(sessions.created.length, 1)
})

test('任务指纹变化 → 重建会话，旧指纹留痕（V04）', async () => {
  const { sessions, coordinator } = coordinatorOf()
  await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  const reuse = taskOf({
    taskId: 101,
    taskType: 'reimbursementApproval',
    taskName: '李娜 · 招待费报销 860',
    since: '2026-12-07T01:00:00Z',
    targetType: 'filingApproval',
    targetId: 7777,
  })
  const rebuilt = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: reuse, workspace: WS })
  assert.equal(rebuilt.reused, false)
  assert.equal(rebuilt.binding.defaultSessionId, 'session-2')
  assert.equal(rebuilt.superseded, fingerprintOf(TASK))
  assert.equal(rebuilt.binding.sessions.length, 1, '旧任务的会话不留在新绑定里')
  assert.equal(sessions.created.length, 2)
})

test('未配置工作区 → 拒绝 ensure（不静默落到仓库根）', async () => {
  const { coordinator, sessions } = coordinatorOf()
  await assert.rejects(
    () => coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: '' }),
    (error) => error.code === 'workspace-not-configured' && error.status === 503,
  )
  assert.equal(sessions.created.length, 0)
})

test('工作区切换 → 新建会话顶替默认，旧会话保留（不重建绑定）', async () => {
  const { coordinator, sessions } = coordinatorOf()
  const first = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  assert.equal(first.binding.workspace, WS)
  assert.equal(sessions.created[0].workspace, WS)

  const moved = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: '/srv/rmb-workspace/2026' })
  assert.equal(moved.reused, false)
  assert.equal(moved.created, true)
  assert.equal(moved.workspaceChanged, true)
  assert.equal(moved.binding.defaultSessionId, 'session-2')
  assert.equal(moved.binding.workspace, '/srv/rmb-workspace/2026')
  assert.deepEqual(moved.binding.sessions.map((s) => [s.sessionId, s.origin]), [
    ['session-1', 'ensure'],
    ['session-2', 'workspace'],
  ])
  assert.equal(moved.superseded, null, '工作区切换不算指纹失效')
  assert.equal(sessions.created.length, 2)
  assert.equal(sessions.created[1].workspace, '/srv/rmb-workspace/2026')

  const reattached = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: '/srv/rmb-workspace/2026' })
  assert.equal(reattached.reused, true)
  assert.equal(sessions.created.length, 2)
})

test('并发 ensure 同一任务只建一个会话（V06）', async () => {
  const { sessions, coordinator, store } = coordinatorOf()
  const results = await Promise.all([
    coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS }),
    coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS }),
    coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS }),
  ])
  assert.equal(sessions.created.length, 1)
  assert.equal(store.size, 1)
  assert.deepEqual([...new Set(results.map((r) => r.binding.defaultSessionId))], ['session-1'])
})

test('写入失败会重试；彻底失败时报错并带出会话 id', async () => {
  const first = coordinatorOf()
  first.store.failNext(1)
  const retried = await first.coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  assert.equal(retried.binding.defaultSessionId, 'session-1')

  const second = coordinatorOf()
  second.store.failNext(3)
  await assert.rejects(
    () => second.coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS }),
    (error) => {
      assert.equal(error.code, 'binding-persist-failed')
      assert.equal(error.data.sessionId, 'session-1')
      return true
    },
  )
})

test('跨账号、跨后端各自一份绑定（V05 可离线部分）', async () => {
  const { coordinator, store } = coordinatorOf()
  await coordinator.ensure({ namespace: 'http://127.0.0.1:8341', accountId: 'E1001', task: TASK, workspace: WS })
  await coordinator.ensure({ namespace: 'http://127.0.0.1:8341', accountId: 'E1002', task: TASK, workspace: WS })
  await coordinator.ensure({ namespace: 'http://127.0.0.1:18341', accountId: 'E1001', task: TASK, workspace: WS })
  assert.equal(store.size, 3)
  assert.equal(store.get(bindingKeyOf('http://127.0.0.1:8341', 'E1002', 101)).defaultSessionId, 'session-2')
})

test('新会话挂到本任务、不改默认会话、不能抢别的任务的会话（V07）', async () => {
  const { coordinator } = coordinatorOf()
  await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  const attached = await coordinator.attach({ namespace: 'ns', accountId: 'E1001', task: TASK, sessionId: 'session-manual', workspace: WS })
  assert.equal(attached.added, true)
  assert.equal(attached.binding.defaultSessionId, 'session-1')
  assert.equal(coordinator.lookupSession('session-manual', { accountId: 'E1001', namespace: 'ns' }).taskId, 101)

  const other = taskOf({ taskId: 202, taskType: 'advanceDraft', taskName: '别的任务', since: '2026-12-07T02:00:00Z' })
  await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: other, workspace: WS })
  await assert.rejects(
    () => coordinator.attach({ namespace: 'ns', accountId: 'E1001', task: other, sessionId: 'session-manual', workspace: WS }),
    (error) => error.code === 'session-bound-elsewhere',
  )
})

test('反查会话归属必须带身份范围：别的账号／别的后端的绑定拿不到', async () => {
  const { coordinator } = coordinatorOf()
  const ensured = await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  const sessionId = ensured.binding.defaultSessionId
  assert.equal(coordinator.lookupSession(sessionId, { accountId: 'E1001', namespace: 'ns' })?.taskId, 101)
  assert.equal(coordinator.lookupSession(sessionId, { accountId: 'E1002', namespace: 'ns' }), undefined)
  assert.equal(coordinator.lookupSession(sessionId, { accountId: 'E1001', namespace: 'other' }), undefined)
})

test('没有绑定或指纹不符时拒绝挂新会话', async () => {
  const { coordinator } = coordinatorOf()
  await assert.rejects(
    () => coordinator.attach({ namespace: 'ns', accountId: 'E1001', task: TASK, sessionId: 'session-x', workspace: WS }),
    (error) => error.code === 'not-bound',
  )
  await coordinator.ensure({ namespace: 'ns', accountId: 'E1001', task: TASK, workspace: WS })
  const changed = taskOf({ ...TASK, since: '2026-12-07T03:00:00Z' })
  await assert.rejects(
    () => coordinator.attach({ namespace: 'ns', accountId: 'E1001', task: changed, sessionId: 'session-x', workspace: WS }),
    (error) => error.code === 'binding-stale',
  )
  await assert.rejects(
    () => coordinator.attach({ namespace: 'ns', accountId: 'E1001', task: TASK, sessionId: 'session-x', workspace: '/elsewhere' }),
    (error) => error.code === 'binding-stale',
  )
})

test('契约边界：非法 taskId / sessionId 被拒，标题被截断', () => {
  assert.equal(taskIdOf('101'), 101)
  for (const bad of ['0', '-1', '1.5', 'abc', '', null]) {
    assert.throws(() => taskIdOf(bad), /任务 id/)
  }
  assert.equal(sessionIdOf(' session-1 '), 'session-1')
  for (const bad of ['', '  ', 'a/b', 'x'.repeat(200), 42]) {
    assert.throws(() => sessionIdOf(bad), /会话 id/)
  }
  assert.equal([...sessionTitleOf(taskOf({ taskId: 1, taskType: 't', taskName: '长'.repeat(100) }))].length, 60)
})

test('上下文注入：身份 + 事实 + 写前复核；只有绑定时如实说事实未读', () => {
  const context = contextOf(DETAIL)
  const text = renderTaskSection(BINDING, context)
  assert.match(text, /taskId 101/)
  assert.match(text, /amount=3500\.00/)
  assert.match(text, /可办动作：approve/)
  assert.match(text, /上次读取/)

  const bare = renderTaskSection(BINDING, undefined)
  assert.match(bare, /事实还没读/)
  assert.doesNotMatch(bare, /amount=/)
})

test('动作数组两种形状都认', () => {
  // host 侧只负责「取出数组」，字段原样保留；规范化在客户端 renderers 里做
  assert.deepEqual(actionsOf({ actions: [{ action: 'approve', label: '批准' }] }), [
    { action: 'approve', label: '批准' },
  ])
  assert.deepEqual(
    actionsOf({ actions: { actions: [{ action: 'submit', label: '提交' }], blockedReason: null } }).map((a) => a.action),
    ['submit'],
  )
  assert.deepEqual(actionsOf(null), [])
})

test('任务上下文按会话隔离', () => {
  const store = createTaskContextStore()
  store.remember('session-a', contextOf(DETAIL))
  assert.equal(store.of('session-a')?.taskId, 101)
  assert.equal(store.of('session-b'), undefined)
  store.forget('session-a')
  assert.equal(store.size, 0)
})

test('绑定领域真的会拒坏记录（zod schema 生效）', async () => {
  const domainWith = (initial) => ({
    open: async (spec) => {
      const schema = spec.tables.bindings.valueSchema
      const rows = new Map(initial)
      for (const [key, value] of rows) schema.parse(value)
      return {
        table: () => ({
          get: (key) => rows.get(key),
          put: async (key, value) => {
            rows.set(key, schema.parse(value))
          },
          entries: () => rows.entries(),
          keys: () => rows.keys(),
          get size() {
            return rows.size
          },
          async update() {
            throw new Error('unused')
          },
          async delete() {
            return false
          },
        }),
        close: async () => {},
      }
    },
  })
  await assert.rejects(
    () => openBindingStore({ storageDomain: domainWith([['bad', { taskId: 'not-a-number' }]]) }),
    (error) => error.code === 'storage-open-failed',
  )
  const store = await openBindingStore({ storageDomain: domainWith() })
  await store.put('ok', BINDING)
  assert.deepEqual(store.get('ok'), BINDING)
  // 真实存储的反查也带范围：换账号、换后端、漏传范围都拿不到
  assert.equal(
    store.findBySession('session-1', { accountId: 'E1002', namespace: 'http://127.0.0.1:8341' })?.taskId,
    101,
  )
  assert.equal(store.findBySession('session-1', { accountId: 'E1001', namespace: 'http://127.0.0.1:8341' }), undefined)
  assert.equal(store.findBySession('session-1', { accountId: 'E1002', namespace: 'http://127.0.0.1:9999' }), undefined)
  assert.equal(store.findBySession('session-1'), undefined)
  await assert.rejects(() => store.put('bad', { taskId: 'not-a-number' }), /Invalid input|invalid/i)
  await assert.rejects(() => openBindingStore({}), (error) => error.code === 'storage-unavailable')
  await store.close()
})
