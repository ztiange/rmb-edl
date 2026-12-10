/**
 * client store 的竞态回归测试（不需要浏览器、不依赖 DSH 运行时）。
 *
 * 这些用例锁定的是「迟到的异步结果不能改写已经变化的语境」这条约束：
 * - 发送引用期间新选的引用不被结算掉；
 * - 打开表单期间切了菜单／换了详情，迟到的前置事实不能把表单打开；
 * - 同一条导航指令并发投递只执行一次、回执一次；
 * - 身份范围变化时旧范围的本地状态被清理。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadStoreModule } from './support/store-harness.mjs'

const { WorkbenchStore } = loadStoreModule()

const FORM_SPECS = [
  {
    objectType: 'expenseApplication',
    title: '备用金申请',
    creatable: true,
    fields: [{ key: 'purpose', label: '事由', kind: 'text', required: true, options: 'costCenters' }],
    statics: [],
  },
]

const OPTIONS = {
  employeeId: 'E1001',
  employeeName: '张三',
  receivingAccountNo: '62220001',
  receivingAccountName: '张三',
  costCenters: [{ code: 'CC01', name: '研发' }],
  singleLimit: null,
  outstandingCountLimit: null,
  outstandingAmountLimit: null,
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => body,
  }
}

function pending() {
  let resolve
  const promise = new Promise((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function useFetch(t, handler) {
  const original = globalThis.fetch
  globalThis.fetch = async (url, init) => handler(String(url), init ?? {})
  t.after(() => {
    globalThis.fetch = original
  })
}

function reference(objectId) {
  return { objectType: 'expenseApplication', objectId, label: `申请 #${objectId}` }
}

function detailOf(objectId) {
  return {
    asOf: '2026-12-08T00:00:00Z',
    task: {
      taskId: 3,
      taskType: 'advanceDraft',
      taskName: '张三 · 差旅备用金',
      description: null,
      status: 'processing',
      since: null,
      sourceKind: null,
      targetType: null,
      targetId: null,
      declaration: null,
    },
    objectType: 'expenseApplication',
    objectId,
    detail: {},
    blockedReason: null,
  }
}

test('结算已发送引用时保留等待期间新选的引用', () => {
  const store = new WorkbenchStore()
  const sent = reference(1)
  const added = reference(2)
  store.toggleReference(sent)
  store.toggleReference(added)

  // 发送方只带走了 ref#1；ref#2 是等待结果期间才选的
  store.settleSentReferences('@pending', [sent])

  assert.deepEqual(
    store.currentReferences().map((item) => item.objectId),
    [2],
  )
})

test('打开新建表单期间切了菜单：迟到的前置事实不再打开表单', async (t) => {
  const store = new WorkbenchStore()
  store.set({ formSpecs: FORM_SPECS })
  const options = pending()
  useFetch(t, (url) => {
    if (url.endsWith('/rmb/workspace/applications/options')) return options.promise
    throw new Error(`未预期的请求：${url}`)
  })

  const opening = store.startCreate('expenseApplication')
  // 前置事实还在路上时，员工切了菜单（seq 前进）
  store.setMenu('overview')
  options.resolve(jsonResponse({ ok: true, options: OPTIONS }))

  assert.equal(await opening, 'inactive')
  assert.equal(store.getState().editing, null)
})

test('打开修改表单期间详情换了对象：迟到的前置事实不再打开表单', async (t) => {
  const store = new WorkbenchStore()
  store.set({
    formSpecs: FORM_SPECS,
    selection: { phase: 'ready', taskId: 3, detail: detailOf(12) },
    sessionId: 's3',
  })
  const options = pending()
  useFetch(t, (url) => {
    if (url.endsWith('/rmb/workspace/applications/options')) return options.promise
    throw new Error(`未预期的请求：${url}`)
  })

  const opening = store.startEdit('update')
  // 前置事实还在路上时，选中的详情换成了另一张申请（#13）
  store.set({ selection: { ...store.getState().selection, detail: detailOf(13) } })
  options.resolve(jsonResponse({ ok: true, options: OPTIONS }))

  assert.equal(await opening, 'inactive')
  assert.equal(store.getState().editing, null)
})

test('落锤后任务已离开清单：先刷新清单，不再补读已办结任务的详情', async (t) => {
  const store = new WorkbenchStore()
  store.set({ selection: { phase: 'ready', taskId: 3, detail: detailOf(12) }, sessionId: 's3' })
  const calls = []
  useFetch(t, async (url, init) => {
    calls.push(`${init.method ?? 'GET'} ${url}`)
    if (url.endsWith('/rmb/workspace/confirm')) return jsonResponse({ ok: true, needConfirmation: false })
    if (url.endsWith('/rmb/workspace/tasks')) {
      return jsonResponse({ ok: true, asOf: '2026-12-08T00:00:00Z', items: [] })
    }
    throw new Error(`未预期的请求：${url}`)
  })

  // 落锤成功即办结任务；清单返回空表示这条任务已经离开
  await store.confirm('declare')

  assert.equal(calls.some((call) => /\/rmb\/workspace\/tasks\/\d+$/.test(call)), false)
  assert.equal(store.getState().selection.taskId, null)
})

test('会话里落锤让任务离开清单：先刷新清单，不再补读已办结任务的详情', async (t) => {
  const sources = []
  class FakeEventSource {
    constructor(url) {
      this.url = url
      sources.push(this)
    }
    close() {}
  }
  globalThis.EventSource = FakeEventSource
  t.after(() => {
    delete globalThis.EventSource
  })

  const store = new WorkbenchStore()
  store.watchServerChanges()
  store.set({ selection: { phase: 'ready', taskId: 3, detail: detailOf(12) }, sessionId: 's3' })
  const calls = []
  useFetch(t, async (url, init) => {
    calls.push(`${init.method ?? 'GET'} ${url}`)
    if (url.endsWith('/rmb/workspace/tasks')) {
      return jsonResponse({ ok: true, asOf: '2026-12-08T00:00:00Z', items: [] })
    }
    throw new Error(`未预期的请求：${url}`)
  })

  // 落锤发生在会话里（不是页面点的）：host 的写通知命中当前任务，而这条任务已经办结离开清单
  sources.at(-1).onmessage({
    data: JSON.stringify({ kind: 'task-changed', taskId: 3, at: '2026-12-08T00:00:00Z' }),
  })
  await new Promise((resolve) => setTimeout(resolve, 10))

  assert.equal(calls.some((call) => /\/rmb\/workspace\/tasks\/\d+$/.test(call)), false)
  assert.equal(store.getState().selection.taskId, null)
})

test('办理建议：只收当前会话、当前任务的建议，收下时不发任何请求', async (t) => {
  const sources = []
  class FakeEventSource {
    constructor(url) {
      this.url = url
      sources.push(this)
    }
    close() {}
  }
  globalThis.EventSource = FakeEventSource
  t.after(() => {
    delete globalThis.EventSource
  })

  const store = new WorkbenchStore()
  store.watchServerChanges()
  store.set({ selection: { phase: 'ready', taskId: 3, detail: detailOf(12) }, sessionId: 's3' })
  const calls = []
  useFetch(t, async (url, init) => {
    calls.push(`${init.method ?? 'GET'} ${url}`)
    throw new Error(`办理建议不该发请求：${url}`)
  })

  const source = sources.at(-1)
  // 别的会话、别的任务的建议不收：不能把建议展开到当前这条任务的办理框里
  source.onmessage({
    data: JSON.stringify({
      kind: 'action-proposal',
      sessionId: 'other',
      proposalId: 'action-1',
      taskId: 3,
      action: 'reject',
      label: '驳回',
      comment: '事由需要详细一些',
      at: '2026-12-08T00:00:00Z',
    }),
  })
  source.onmessage({
    data: JSON.stringify({
      kind: 'action-proposal',
      sessionId: 's3',
      proposalId: 'action-2',
      taskId: 9,
      action: 'reject',
      label: '驳回',
      comment: '事由需要详细一些',
      at: '2026-12-08T00:00:00Z',
    }),
  })
  assert.equal(store.getState().actionProposal, null)

  source.onmessage({
    data: JSON.stringify({
      kind: 'action-proposal',
      sessionId: 's3',
      proposalId: 'action-3',
      taskId: 3,
      action: 'reject',
      label: '驳回',
      comment: '事由需要详细一些',
      at: '2026-12-08T00:00:00Z',
    }),
  })
  assert.deepEqual(store.getState().actionProposal, {
    sessionId: 's3',
    proposalId: 'action-3',
    taskId: 3,
    action: 'reject',
    label: '驳回',
    comment: '事由需要详细一些',
    statementIds: [],
  })
  assert.deepEqual(calls, [], '收建议本身不是落锤')

  // 匹配建议带一组流水：只预选进匹配编辑器，仍不发任何请求
  source.onmessage({
    data: JSON.stringify({
      kind: 'action-proposal',
      sessionId: 's3',
      proposalId: 'action-4',
      taskId: 3,
      action: 'matchManual',
      label: '人工匹配流水',
      comment: '',
      statementIds: [7001, 7002],
      at: '2026-12-08T00:00:00Z',
    }),
  })
  assert.deepEqual(store.getState().actionProposal?.statementIds, [7001, 7002])
  assert.deepEqual(calls, [], '匹配建议同样不是落锤')

  store.dismissActionProposal()
  assert.equal(store.getState().actionProposal, null)
})

test('同一条导航指令并发投递只执行一次、只回执一次，重放不再执行', async (t) => {
  const store = new WorkbenchStore()
  const apps = pending()
  let appsFetches = 0
  let acks = 0
  useFetch(t, async (url) => {
    if (url.startsWith('/rmb/workspace/applications?')) {
      appsFetches += 1
      return apps.promise
    }
    if (url.endsWith('/rmb/workspace/navigate/ack')) {
      acks += 1
      return jsonResponse({ ok: true })
    }
    throw new Error(`未预期的请求：${url}`)
  })
  const event = {
    kind: 'navigate',
    sessionId: 's9',
    commandId: 'cmd-1',
    viewKey: 'application.list',
    params: { page: 0, size: 20 },
    at: '2026-12-08T00:00:00Z',
  }

  const first = store.applyNavigation(event)
  // 重复投递必须立刻返回，不并发读第二遍
  await store.applyNavigation(event)
  assert.equal(appsFetches, 1)

  apps.resolve(jsonResponse({ ok: true, asOf: '2026-12-08T00:00:00Z', page: 0, size: 20, hasMore: false, items: [] }))
  await first
  assert.equal(acks, 1)

  // SSE 重放同一条指令：既不再读列表，也不再回执
  await store.applyNavigation(event)
  assert.equal(appsFetches, 1)
  assert.equal(acks, 1)
})

test('身份范围变化（换账号/换后端）时清掉旧范围的本地状态', async (t) => {
  const store = new WorkbenchStore()
  let namespace = 'ns-a'
  let account = 'E1001'
  useFetch(t, (url) => {
    if (url.endsWith('/rmb/workspace/status')) {
      return jsonResponse({
        ok: true,
        backend: 'stub',
        serverNamespace: namespace,
        accountId: account,
        token: { configured: true, expiresAt: null, expired: false },
        employeeName: '张三',
        scopes: [],
        confirmation: null,
        boundTasks: 0,
        startedAt: '2026-12-08T00:00:00Z',
        error: null,
      })
    }
    if (url.endsWith('/rmb/workspace/tasks')) {
      return jsonResponse({ ok: true, asOf: '2026-12-08T00:00:00Z', items: [] })
    }
    throw new Error(`未预期的请求：${url}`)
  })
  store.set({
    selection: { phase: 'ready', taskId: 7, detail: detailOf(21) },
    sessionId: 's7',
    references: { s7: [reference(21)] },
    confirmation: {
      confirmationId: 'cfh_x',
      action: 'approve',
      objectType: 'approval',
      objectId: 21,
      title: '批准备用金申请',
      items: [],
      expiresAt: '2026-12-08T00:10:00Z',
      confirmHeader: 'X-RMB-Confirm',
    },
  })

  // 同一范围：只刷新状态，不动选择
  await store.refreshStatus()
  assert.equal(store.getState().selection.taskId, 7)
  const versionBefore = store.selectionVersion()

  // 换账号：旧任务的详情、会话、引用、待确认摘要都不能继续用
  namespace = 'ns-b'
  account = 'E1002'
  await store.refreshStatus()

  const state = store.getState()
  assert.equal(state.selection.taskId, null)
  assert.equal(state.sessionId, null)
  assert.deepEqual(state.references, {})
  assert.equal(state.confirmation, null)
  assert.ok(store.selectionVersion() > versionBefore)
})
