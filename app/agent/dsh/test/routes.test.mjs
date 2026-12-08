/**
 * `/rmb/workspace/*` 的契约测试：假 storageDomain + 假会话控制器 + 真的 HTTP stub 助手通道。
 *
 * 这一层验的是浏览器看到的东西：路由分派、连接栅栏、令牌只在 host、
 * select 的原子性（详情 + 绑定 + 会话同一任务）、以及**落锤走助手通道的确认档位**
 * （in-chat 先给摘要、带凭据重试才执行）。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createWorkspaceHost } from '../lib/workspace/routes.mjs'
import {
  STUB_APPLICATIONS,
  STUB_BALANCE_ID,
  STUB_FILING_ID,
  STUB_MATCHING_ARRANGEMENT_ID,
  STUB_PENDING_ARRANGEMENT_ID,
  STUB_TASKS,
  startStubBackend,
} from './support/stub-backend.mjs'

const TOKEN = 'agt_test_token'
const backend = await startStubBackend({ token: TOKEN, confirmMode: 'in-chat' })
after(() => backend.close())

process.env.RMB_AGENT_BASE = backend.url
process.env.RMB_AGENT_TOKEN = TOKEN
process.env.RMB_AGENT_ACCOUNT = 'E1002'

/** 假存储领域；传入 rows 就多个 host 共用同一份绑定（模拟「进程重启、存储还在」）。 */
function fakeStorageDomain(rows = new Map()) {
  return {
    open: async () => {
      return {
        table: () => ({
          get: (key) => rows.get(key),
          put: async (key, value) => {
            rows.set(key, value)
          },
          entries: () => rows.entries(),
          keys: () => rows.keys(),
          get size() {
            return rows.size
          },
          async update() {
            throw new Error('unused')
          },
          async delete(key) {
            return rows.delete(key)
          },
        }),
        close: async () => {},
      }
    },
  }
}

function hostOf({ rejection, env = process.env, storageDomain = fakeStorageDomain() } = {}) {
  const created = []
  let n = 0
  const ctx = {
    storageDomain,
    connection: { requestRejection: () => rejection },
    sessionController: {
      create: async () => {
        n += 1
        const sessionId = `session-${n}`
        created.push(sessionId)
        return { sessionId }
      },
      rename: async ({ sessionId, title }) => ({ title, seq: 0, sessionId }),
      inspect: async () => undefined,
    },
  }
  const host = createWorkspaceHost({ ctx, env, logger: { warn() {}, info() {} } })
  return { host, created }
}

function requestJson(method, url, body) {
  const text = body === undefined ? '' : JSON.stringify(body)
  return {
    method,
    url,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      if (text !== '') yield Buffer.from(text)
    },
  }
}

function responseSink() {
  const sink = {
    statusCode: 200,
    headers: {},
    headersSent: false,
    body: '',
    setHeader(name, value) {
      sink.headers[name] = value
    },
    writeHead(status, headers) {
      sink.statusCode = status
      Object.assign(sink.headers, headers ?? {})
      sink.headersSent = true
    },
    write(chunk) {
      sink.body += String(chunk)
    },
    end(chunk) {
      sink.headersSent = true
      if (chunk !== undefined) sink.body = String(chunk)
    },
  }
  return sink
}

async function call(host, method, url, body, headers) {
  const req = requestJson(method, url, body)
  if (headers !== undefined) req.headers = { ...req.headers, ...headers }
  const res = responseSink()
  await host.handler(req, res)
  return { status: res.statusCode, headers: res.headers, body: res.body === '' ? null : JSON.parse(res.body) }
}

test('GET /status 报告身份与令牌，不发令牌本身', async () => {
  const { host } = hostOf()
  await host.ready
  const res = await call(host, 'GET', '/rmb/workspace/status')
  assert.equal(res.status, 200)
  assert.equal(res.body.ok, true)
  assert.equal(res.body.accountId, 'E1002')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.ok(!JSON.stringify(res.body).includes(TOKEN), '状态响应里不能出现令牌')
})

test('GET /tasks 返回归一化的任务壳', async () => {
  const { host } = hostOf()
  const res = await call(host, 'GET', '/rmb/workspace/tasks')
  assert.equal(res.status, 200)
  assert.equal(res.body.items.length, STUB_TASKS.length)
  assert.equal(res.body.items[0].taskType, 'advanceApproval')
})

test('POST /select 一次拿到详情 + 绑定 + 会话，且不自动发 prompt', async () => {
  const { host, created } = hostOf()
  const res = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(res.status, 200)
  assert.equal(res.body.detail.task.taskId, 101)
  assert.equal(res.body.binding.defaultSessionId, 'session-1')
  assert.equal(res.body.reused, false)
  assert.equal(created.length, 1)
  // 有 requiresConfirmation 的动作 → 给人类确认入口（页面通道）
  assert.equal(typeof res.body.confirm.url, 'string')
})

test('再选同一任务复用默认会话', async () => {
  const { host, created } = hostOf()
  await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const again = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(again.body.reused, true)
  assert.equal(created.length, 1)
})

test('选不存在的任务：404 且不建会话', async () => {
  const { host, created } = hostOf()
  const res = await call(host, 'POST', '/rmb/workspace/select', { taskId: 999 })
  assert.equal(res.status, 404)
  assert.equal(created.length, 0)
})

test('落锤走助手通道：先给服务端摘要，带凭据重试才执行', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId

  const first = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId,
    action: 'approve',
    comment: '同意',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  // 浏览器只拿 Host 句柄，后端 proposalId 不得出现
  assert.equal(typeof first.body.confirmation.confirmationId, 'string')
  assert.equal(first.body.confirmation.proposalId, undefined)
  assert.equal(first.body.confirmation.items.length, 3)
  assert.equal(first.body.confirmation.confirmHeader, 'X-RMB-Confirm')

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId,
    action: 'approve',
    comment: '同意',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.ok, true)
  assert.equal(second.body.action, 'approve')
})

test('确认句柄一次性：重放同一个句柄被拒，摘要里不出现后端凭据', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId

  const first = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId,
    action: 'approve',
    comment: '同意',
  })
  const confirmationId = first.body.confirmation.confirmationId
  assert.equal(typeof confirmationId, 'string')

  const applied = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId,
    action: 'approve',
    comment: '同意',
    confirmationId,
  })
  assert.equal(applied.status, 200)

  // 同一个句柄不能再用一次；也不接受拿后端 proposalId 冒充句柄
  const replay = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId,
    action: 'approve',
    comment: '同意',
    confirmationId,
  })
  assert.equal(replay.status, 409)
  assert.equal(replay.body.code, 'confirmation-invalid')

  const raw = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId,
    action: 'approve',
    comment: '同意',
    confirmationId: 'cfm_1',
  })
  assert.equal(raw.status, 409)
  assert.equal(raw.body.code, 'confirmation-invalid')
})

test('落锤必须落在会话绑定的任务上：没带会话、没绑任务、绑的是别的任务都拒', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId

  const missing = await call(host, 'POST', '/rmb/workspace/confirm', { taskId: 101, action: 'approve' })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.code, 'bad-session-id')

  const unbound = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId: 'session-not-bound',
    action: 'approve',
  })
  assert.equal(unbound.status, 409)
  assert.equal(unbound.body.code, 'session-not-bound')

  // 另一条任务（102）的会话不能替任务 101 落锤
  const other = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  const otherSession = other.body.binding.defaultSessionId
  const crossed = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId: otherSession,
    action: 'approve',
  })
  assert.equal(crossed.status, 409)
  assert.equal(crossed.body.code, 'task-not-bound')
  assert.notEqual(otherSession, sessionId)
})

test('落锤前重新读详情：服务端没给的动作直接拒', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const res = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    sessionId: selected.body.binding.defaultSessionId,
    action: 'declare',
  })
  assert.equal(res.status, 409)
  assert.equal(res.body.code, 'action-not-offered')
})

test('写操作归属校验：只放行绑定任务的办理对象，查不到就拒（P4.2）', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId
  assert.deepEqual(await host.targetAllowed(sessionId, { objectId: 9001 }), { ok: true })
  const stranger = await host.targetAllowed(sessionId, { objectId: 4242 })
  assert.equal(stranger.ok, false)
  assert.equal(stranger.taskId, 101)
  const noObject = await host.targetAllowed(sessionId, {})
  assert.equal(noObject.ok, false)

  // 没绑任务的会话、没会话 id：一律拒绝（原先放行，等于没校验）
  const unbound = await host.targetAllowed('session-not-bound', { objectId: 4242 })
  assert.equal(unbound.ok, false)
  assert.equal(unbound.taskId, null)
  const noSession = await host.targetAllowed('', { objectId: 9001 })
  assert.equal(noSession.ok, false)
  assert.equal(noSession.taskId, null)
})

test('进程重启后事实快照不在内存里：按绑定补读一次再核对，不放行也不误拒', async () => {
  const storageDomain = fakeStorageDomain()
  const first = hostOf({ storageDomain })
  const selected = await call(first.host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId

  // 同一个存储、新的 host：绑定还在，内存里的事实快照没了
  const second = hostOf({ storageDomain })
  await second.host.ready
  assert.equal(second.host.contextSize(), 0)
  assert.deepEqual(await second.host.targetAllowed(sessionId, { objectId: 9001 }), { ok: true })
  const stranger = await second.host.targetAllowed(sessionId, { objectId: 4242 })
  assert.equal(stranger.ok, false)
  assert.equal(stranger.taskId, 101)
  assert.equal(second.host.contextSize(), 1, '补读后快照回到内存')
})

test('选中后：会话拿到任务上下文；未绑定的会话拿不到（P4.1）', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const section = await host.taskSectionOf(selected.body.binding.defaultSessionId)
  assert.match(section, /taskId 101/)
  assert.match(section, /amount=3500\.00/)
  assert.equal(await host.taskSectionOf('session-not-bound'), '')
})

test('写成功后推结构化变化通知（SSE + taskId）', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId

  const chunks = []
  const req = Object.assign(new EventEmitter(), { method: 'GET', url: '/rmb/workspace/events', headers: {} })
  const res = responseSink()
  res.write = (chunk) => {
    chunks.push(String(chunk))
  }
  await host.handler(req, res)
  assert.equal(res.statusCode, 200)
  assert.match(res.headers['content-type'], /text\/event-stream/)

  host.publishWrite({ sessionId, action: 'approve', objectType: 'approval', objectId: 9001 })
  const line = chunks.join('').split('\n').find((row) => row.startsWith('data: '))
  const event = JSON.parse(line.slice(6))
  assert.equal(event.kind, 'task-changed')
  assert.equal(event.taskId, 101)
  assert.equal(event.action, 'approve')

  // 改的不是绑定任务的办理对象：通知照发，但不带 taskId（浏览器只刷新清单，
  // 不会拿别的任务的 id 去重读当前详情）
  chunks.length = 0
  host.publishWrite({ sessionId, action: 'approve', objectType: 'approval', objectId: 4242 })
  const foreign = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(foreign.kind, 'task-changed')
  assert.equal(foreign.taskId, undefined)
  assert.equal(foreign.objectId, 4242)

  req.emit('close')
  chunks.length = 0
  host.publishWrite({ sessionId, action: 'reject', objectType: 'approval', objectId: 9001 })
  assert.equal(chunks.length, 0)
})

test('提案：只收目标表单白名单里的字段，推给本会话；采用只收卡片', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  const sessionId = selected.body.binding.defaultSessionId

  const chunks = []
  const req = Object.assign(new EventEmitter(), { method: 'GET', url: '/rmb/workspace/events', headers: {} })
  const res = responseSink()
  res.write = (chunk) => {
    chunks.push(String(chunk))
  }
  await host.handler(req, res)

  const proposal = await host.proposeDraft(sessionId, { purpose: '北京出差', amount: '3500.00', evil: 'x' })
  assert.deepEqual(proposal.fields, { purpose: '北京出差', amount: '3500.00' })
  // 目标表单由 host 按会话绑定任务的对象类型定，模型给不了类型
  assert.equal(proposal.objectType, 'expenseApplication')
  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'draft-proposal')
  assert.equal(event.sessionId, sessionId)
  assert.equal(event.objectType, 'expenseApplication')
  assert.equal(event.fields.amount, '3500.00')

  await call(host, 'POST', '/rmb/workspace/proposals/settle', { sessionId, proposalId: proposal.proposalId, outcome: 'accepted' })
  const settled = JSON.parse(chunks.join('').split('\n').filter((row) => row.startsWith('data: ')).at(-1).slice(6))
  assert.equal(settled.kind, 'draft-proposal-settled')
  assert.equal(settled.outcome, 'accepted')
  req.emit('close')
})

test('提案：没绑任务的会话按可新建的类型；绑定的类型没有表单就拒绝', async () => {
  const { host } = hostOf()
  // 页面会话（没绑任务）→ 按可新建的类型
  const unbound = await host.proposeDraft('session-page', { amount: '3500.00' })
  assert.equal(unbound.objectType, 'expenseApplication')
  // 绑到审批任务（advanceApproval 没有可编辑表单）→ 拒绝，不替它发明字段
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  await assert.rejects(
    () => host.proposeDraft(selected.body.binding.defaultSessionId, { amount: '3500.00' }),
    /没有可编辑表单/,
  )
  // 一个合法字段都没有（金额不是十进制）也拒
  await assert.rejects(() => host.proposeDraft('session-page', { amount: '三千五' }), /至少要给出/)
})

test('导航：白名单去处 + 预填字段按目标表单清洗', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  const sessionId = selected.body.binding.defaultSessionId

  const chunks = []
  const req = Object.assign(new EventEmitter(), { method: 'GET', url: '/rmb/workspace/events', headers: {} })
  const res = responseSink()
  res.write = (chunk) => {
    chunks.push(String(chunk))
  }
  await host.handler(req, res)

  const target = await host.navigate(sessionId, { target: 'edit-application', form: { amount: '4000.00', evil: 'x' } })
  assert.equal(target.target, 'edit-application')
  assert.equal(target.taskId, null)
  assert.equal(target.objectType, 'expenseApplication')
  assert.deepEqual(target.form, { amount: '4000.00' })
  assert.equal(target.viewKey, null)
  assert.equal(target.params, null)
  assert.match(target.commandId, /^nav-/)
  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'navigate')
  assert.equal(event.target, 'edit-application')
  assert.equal(event.objectType, 'expenseApplication')

  // 新建表单：目标类型由 host 给（可新建的那个），预填同样过白名单
  const created = await host.navigate(sessionId, { target: 'new-application', form: { purpose: '上海出差', amount: '三千' } })
  assert.equal(created.objectType, 'expenseApplication')
  assert.deepEqual(created.form, { purpose: '上海出差' })

  await assert.rejects(() => host.navigate(sessionId, { target: 'https://evil.example' }), /不认识的工作台去处/)
  await assert.rejects(() => host.navigate(sessionId, { target: 'open-task' }), /需要 taskId/)
  // 打开任务不需要表单，也不该因为类型没登记而拒
  const opened = await host.navigate(sessionId, { target: 'open-task', taskId: 101 })
  assert.equal(opened.target, 'open-task')
  assert.equal(opened.taskId, 101)
  assert.equal(opened.viewKey, null)
  assert.equal(opened.params, null)
  assert.match(opened.commandId, /^nav-/)
  req.emit('close')
})

test('导航：没绑任务的会话不能开「修改」表单；绑定的类型没有表单也拒', async () => {
  const { host } = hostOf()
  await assert.rejects(
    () => host.navigate('session-page', { target: 'edit-application', form: { amount: '4000.00' } }),
    /没有绑定任务/,
  )
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  await assert.rejects(
    () => host.navigate(selected.body.binding.defaultSessionId, { target: 'edit-application' }),
    /没有可编辑表单/,
  )
  // 指定 taskId 时按那条任务的对象类型解析，不看会话绑定的那条
  const byTask = await host.navigate(selected.body.binding.defaultSessionId, {
    target: 'edit-application',
    taskId: 102,
    form: { amount: '4000.00' },
  })
  assert.equal(byTask.objectType, 'expenseApplication')
})

test('GET /forms 给出按对象类型的表单规格：字段白名单只在 host', async () => {
  const { host } = hostOf()
  const res = await call(host, 'GET', '/rmb/workspace/forms')
  assert.equal(res.status, 200)
  assert.equal(res.body.forms.length, 1)
  const spec = res.body.forms[0]
  assert.equal(spec.objectType, 'expenseApplication')
  assert.equal(spec.creatable, true)
  assert.deepEqual(spec.fields.map((field) => field.key), ['purpose', 'costCenter', 'amount'])
  assert.equal(spec.fields.find((field) => field.key === 'amount').kind, 'decimal')
  assert.ok(!JSON.stringify(res.body).includes(TOKEN), '表单规格里不能出现令牌')
  // 没登记的类型就是没有：客户端据此如实说明，不猜字段
  assert.equal(res.body.forms.some((item) => item.objectType === 'advanceApproval'), false)
})

test('保存走同一份白名单：白名单外的键丢弃，必填与金额格式在 host 拦', async () => {
  const { host } = hostOf()
  const created = await call(host, 'POST', '/rmb/workspace/applications', {
    purpose: '北京出差',
    costCenter: 'CC-RD-PLATFORM',
    amount: '3500.00',
    evil: 'x',
    status: 'approved',
  })
  assert.equal(created.status, 200)
  assert.equal(created.body.ok, true)

  const missing = await call(host, 'POST', '/rmb/workspace/applications', { costCenter: 'CC-RD-PLATFORM', amount: '3500.00' })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.code, 'bad-material')
  assert.match(missing.body.message, /公务事由必填/)

  const badAmount = await call(host, 'PUT', '/rmb/workspace/applications/9002', {
    purpose: '北京出差',
    costCenter: 'CC-RD-PLATFORM',
    amount: '三千五',
  })
  assert.equal(badAmount.status, 400)
  assert.match(badAmount.body.message, /十进制/)
})

test('草稿交给助手：只发选中的字段，正文带未保存标识；白名单与对象归属都在 host 拦', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  const sessionId = selected.body.binding.defaultSessionId

  const sent = await call(host, 'POST', '/rmb/workspace/drafts/send', {
    sessionId,
    objectId: 9002,
    fields: { purpose: '北京出差', amount: '3500.00', evil: 'x' },
  })
  assert.equal(sent.status, 200)
  const handoff = sent.body.handoff
  assert.equal(handoff.objectType, 'expenseApplication')
  assert.equal(handoff.objectId, 9002)
  assert.equal(handoff.taskId, 102)
  assert.equal(handoff.unsaved, true)
  // 白名单外的键丢弃；没选的字段（费用归属）不在正文里
  assert.deepEqual(handoff.fields, { purpose: '北京出差', amount: '3500.00' })
  assert.match(handoff.text, /未保存/)
  assert.match(handoff.text, /公务事由：北京出差/)
  assert.match(handoff.text, /申请金额：3500\.00/)
  assert.ok(!handoff.text.includes('evil'), '白名单外的键不能进正文')
  assert.ok(!handoff.text.includes('费用归属'), '没选的字段不能顺手发出去')
  assert.ok(!JSON.stringify(sent.body).includes(TOKEN), '交接响应里不能出现令牌')

  // 对象必须就是这条会话绑定任务的办理对象
  const stranger = await call(host, 'POST', '/rmb/workspace/drafts/send', {
    sessionId,
    objectId: 4242,
    fields: { amount: '3500.00' },
  })
  assert.equal(stranger.status, 409)
  assert.equal(stranger.body.code, 'object-not-bound')

  // 一项都没选、或选中的都为空/格式不对：拒绝，不发空消息
  const nothing = await call(host, 'POST', '/rmb/workspace/drafts/send', { sessionId, objectId: 9002, fields: {} })
  assert.equal(nothing.status, 400)
  assert.equal(nothing.body.code, 'empty-handoff')
  const blank = await call(host, 'POST', '/rmb/workspace/drafts/send', {
    sessionId,
    objectId: 9002,
    fields: { purpose: '   ', amount: '三千五' },
  })
  assert.equal(blank.status, 400)
  assert.equal(blank.body.code, 'empty-handoff')
})

test('草稿交给助手：没绑任务的会话只能发新建表单，不能发某个任务的对象', async () => {
  const { host } = hostOf()
  const bound = await call(host, 'POST', '/rmb/workspace/drafts/send', {
    sessionId: 'session-page',
    objectId: 9002,
    fields: { amount: '3500.00' },
  })
  assert.equal(bound.status, 409)
  assert.equal(bound.body.code, 'session-not-bound')

  const fresh = await call(host, 'POST', '/rmb/workspace/drafts/send', {
    sessionId: 'session-page',
    objectId: null,
    fields: { amount: '3500.00' },
  })
  assert.equal(fresh.status, 200)
  assert.equal(fresh.body.handoff.taskId, null)
  assert.equal(fresh.body.handoff.objectId, null)
  assert.equal(fresh.body.handoff.objectType, 'expenseApplication')
  assert.match(fresh.body.handoff.text, /还没保存/)

  // 绑定的任务类型没有可编辑表单：不能替它发明字段
  const approval = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const noForm = await call(host, 'POST', '/rmb/workspace/drafts/send', {
    sessionId: approval.body.binding.defaultSessionId,
    objectId: 9001,
    fields: { amount: '3500.00' },
  })
  assert.equal(noForm.status, 409)
  assert.equal(noForm.body.code, 'no-editable-form')
})

test('连接栅栏拒绝的请求一律不进入业务', async () => {
  const { host, created } = hostOf({ rejection: 403 })
  assert.equal((await call(host, 'GET', '/rmb/workspace/status')).status, 403)
  const select = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(select.status, 403)
  assert.equal(created.length, 0)
})

test('身份不一致（可信配置 vs 令牌）被拒绝', async () => {
  const env = { ...process.env, RMB_AGENT_ACCOUNT: 'E9999' }
  const { host, created } = hostOf({ env })
  const res = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(res.status, 409)
  assert.equal(res.body.code, 'identity-mismatch')
  assert.equal(created.length, 0)
})

test('host 没有令牌时 status 说清原因、业务路由 401', async () => {
  const env = { ...process.env }
  delete env.RMB_AGENT_TOKEN
  const { host } = hostOf({ env })
  const status = await call(host, 'GET', '/rmb/workspace/status')
  assert.equal(status.body.ok, false)
  assert.equal(status.body.error.code, 'agent-token')
  const tasks = await call(host, 'GET', '/rmb/workspace/tasks')
  assert.equal(tasks.status, 401)
})

test('令牌失效（过期/撤销）：status 标记 invalid、业务路由 401 并提示重新签发', async () => {
  const expiring = await startStubBackend({ token: TOKEN, confirmMode: 'in-chat' })
  try {
    const env = { ...process.env, RMB_AGENT_BASE: expiring.url, RMB_AGENT_TOKEN: TOKEN, RMB_AGENT_ACCOUNT: 'E1002' }
    const { host } = hostOf({ env })
    const before = await call(host, 'GET', '/rmb/workspace/status')
    assert.equal(before.body.ok, true)
    assert.equal(before.body.token.invalid, false)

    expiring.expire()
    // 1. 状态：不再笼统说「后端未就绪」，而是明确令牌失效
    const status = await call(host, 'GET', '/rmb/workspace/status')
    assert.equal(status.body.ok, false)
    assert.equal(status.body.error.code, 'agent-token')
    assert.equal(status.body.token.invalid, true)
    assert.match(status.body.error.message, /重新签发/)
    // 2. 读：401，且消息带重签指引
    const tasks = await call(host, 'GET', '/rmb/workspace/tasks')
    assert.equal(tasks.status, 401)
    assert.equal(tasks.body.code, 'agent-token')
    assert.match(tasks.body.message, /重新签发/)
    // 3. 写：同样被显式拒绝（不会假装成功或重试）
    const confirm = await call(host, 'POST', '/rmb/workspace/confirm', {
      taskId: 101, sessionId: 'session-x', action: 'approve',
    })
    assert.equal(confirm.status, 401)
    assert.equal(confirm.body.code, 'agent-token')
    assert.ok(!JSON.stringify(status.body).includes(TOKEN), '状态响应里不能出现令牌')
  } finally {
    await expiring.close()
  }
})

test('方法、路径与请求体形状都有明确失败', async () => {
  const { host, created } = hostOf()
  assert.equal((await call(host, 'GET', '/rmb/workspace/select')).status, 405)
  assert.equal((await call(host, 'GET', '/rmb/workspace/drafts/send')).status, 405)
  assert.equal((await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 }, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await call(host, 'GET', '/rmb/workspace/tasks/abc')).status, 400)
  const unknown = await call(host, 'GET', '/rmb/workspace/nope')
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.code, 'unknown-route')
  assert.equal(created.length, 0)
})

test('GET /tasks/<id> 只读详情，不建会话', async () => {
  const { host, created } = hostOf()
  const res = await call(host, 'GET', '/rmb/workspace/tasks/101')
  assert.equal(res.status, 200)
  assert.equal(res.body.detail.task.taskId, 101)
  assert.equal(created.length, 0)
})

/* ---- 备用金申请浏览（只读，零业务写） ---- */

test('GET /applications：按页读本人申请，不返回总数，只看 hasMore', async () => {
  const { host } = hostOf()
  const before = backend.log.length
  const first = await call(host, 'GET', '/rmb/workspace/applications?page=0&size=1')
  assert.equal(first.status, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.page, 0)
  assert.equal(first.body.size, 1)
  assert.equal(first.body.hasMore, true)
  assert.equal(first.body.items.length, 1)
  assert.equal(first.body.items[0].id, STUB_APPLICATIONS[0].id)
  assert.equal(first.body.total, undefined)

  const second = await call(host, 'GET', '/rmb/workspace/applications?page=1&size=1')
  assert.equal(second.status, 200)
  assert.equal(second.body.items[0].id, STUB_APPLICATIONS[1].id)
  assert.equal(second.body.hasMore, false)

  // 浏览只许读：整段日志里出现任何 POST/PUT/DELETE 都算违约
  const writes = backend.log.slice(before).filter((line) => !line.startsWith('GET '))
  assert.deepEqual(writes, [])
})

test('GET /applications：页码与页大小越界在 host 拦住', async () => {
  const { host } = hostOf()
  for (const query of ['page=-1', 'page=1.5', 'size=0', 'size=201', 'size=abc']) {
    const res = await call(host, 'GET', `/rmb/workspace/applications?${query}`)
    assert.equal(res.status, 400, query)
  }
})

test('GET /applications/<id>：单笔详情只读；不存在原样 404', async () => {
  const { host } = hostOf()
  const before = backend.log.length
  const found = await call(host, 'GET', `/rmb/workspace/applications/${STUB_APPLICATIONS[0].id}`)
  assert.equal(found.status, 200)
  assert.equal(found.body.application.id, STUB_APPLICATIONS[0].id)
  assert.equal(found.body.application.purpose, STUB_APPLICATIONS[0].purpose)

  const missing = await call(host, 'GET', '/rmb/workspace/applications/999999')
  assert.equal(missing.status, 404)

  const writes = backend.log.slice(before).filter((line) => !line.startsWith('GET '))
  assert.deepEqual(writes, [])
})

test('导航：登记列表/详情视图与参数，并生成可回执的 commandId', async () => {
  const { host } = hostOf()
  const list = await host.navigate('session-page', { target: 'applications', page: 1, size: 10 })
  assert.equal(list.target, 'applications')
  assert.equal(list.viewKey, 'application.list')
  assert.deepEqual(list.params, { page: 1, size: 10 })
  assert.match(list.commandId, /^nav-/)

  const detail = await host.navigate('session-page', { target: 'application', applicationId: 9003 })
  assert.equal(detail.target, 'application')
  assert.equal(detail.viewKey, 'application.detail')
  assert.deepEqual(detail.params, { applicationId: 9003 })
  assert.match(detail.commandId, /^nav-/)

  await assert.rejects(
    () => host.navigate('session-page', { target: 'application' }),
    /需要正整数 applicationId/,
  )
})

test('导航回执：applied/inactive/unavailable/conflict 记账；未知命令与跨会话都拒', async () => {
  const { host } = hostOf()
  const nav = await host.navigate('session-page', { target: 'applications', page: 0, size: 20 })

  const applied = await call(host, 'POST', '/rmb/workspace/navigate/ack', {
    commandId: nav.commandId,
    sessionId: 'session-page',
    status: 'applied',
    viewKey: 'application.list',
    params: { page: 0, size: 20 },
  })
  assert.equal(applied.status, 200)
  assert.equal(applied.body.commandId, nav.commandId)
  assert.equal(applied.body.status, 'applied')
  assert.equal(applied.body.viewKey, 'application.list')
  assert.deepEqual(applied.body.params, { page: 0, size: 20 })

  const badView = await call(host, 'POST', '/rmb/workspace/navigate/ack', {
    commandId: nav.commandId,
    sessionId: 'session-page',
    status: 'applied',
    viewKey: 'invoice.list',
  })
  assert.equal(badView.status, 400)

  const badStatus = await call(host, 'POST', '/rmb/workspace/navigate/ack', {
    commandId: nav.commandId,
    sessionId: 'session-page',
    status: 'dispatched',
  })
  assert.equal(badStatus.status, 400)

  const unknown = await call(host, 'POST', '/rmb/workspace/navigate/ack', {
    commandId: 'nav-not-registered',
    sessionId: 'session-page',
    status: 'applied',
  })
  assert.equal(unknown.status, 404)

  const crossed = await call(host, 'POST', '/rmb/workspace/navigate/ack', {
    commandId: nav.commandId,
    sessionId: 'session-other',
    status: 'inactive',
  })
  assert.equal(crossed.status, 409)
})

test('引用提问：页面会话按身份重读，正文只写后端事实，零业务写', async () => {
  const { host } = hostOf()
  const before = backend.log.length
  const res = await call(host, 'POST', '/rmb/workspace/references/compose', {
    sessionId: 'session-page',
    question: '这两笔现在各是什么状态？',
    references: [
      { objectType: 'expenseApplication', objectId: 9003 },
      { objectType: 'expenseApplication', objectId: 9002 },
    ],
  })
  assert.equal(res.status, 200)
  assert.deepEqual(
    res.body.handoff.references.map((item) => item.objectId),
    [9003, 9002],
  )
  assert.deepEqual(res.body.handoff.dropped, [])
  assert.match(res.body.handoff.text, /备用金申请 #9003/)
  assert.match(res.body.handoff.text, /备用金申请 #9002/)
  // 标签来自后端事实（事由／金额／状态码），不是浏览器传来的文字
  assert.match(res.body.handoff.text, /上海展会差旅/)
  assert.match(res.body.handoff.text, /这两笔现在各是什么状态？/)
  assert.ok(!JSON.stringify(res.body).includes(TOKEN), '交接里不能出现令牌')

  const writes = backend.log.slice(before).filter((line) => !line.startsWith('GET '))
  assert.deepEqual(writes, [])
})

test('引用提问：部分不可读时逐项说明，不把缺项写成可读项', async () => {
  const { host } = hostOf()
  const res = await call(host, 'POST', '/rmb/workspace/references/compose', {
    sessionId: 'session-page',
    question: '两笔状态一样吗？',
    references: [
      { objectType: 'expenseApplication', objectId: 9003 },
      { objectType: 'expenseApplication', objectId: 999999 },
    ],
  })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.handoff.references.map((item) => item.objectId), [9003])
  assert.deepEqual(res.body.handoff.dropped, [1])
  assert.match(res.body.handoff.text, /另有 1 项所选申请当前不可读/)
  assert.ok(!res.body.handoff.text.includes('999999'))
})

test('引用提问：任务会话只接受绑定任务的办理对象', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  assert.equal(selected.status, 200)
  const sessionId = selected.body.binding.defaultSessionId

  const outOfScope = await call(host, 'POST', '/rmb/workspace/references/compose', {
    sessionId,
    question: '另一笔呢？',
    references: [{ objectType: 'expenseApplication', objectId: 9003 }],
  })
  assert.equal(outOfScope.status, 409)

  const inScope = await call(host, 'POST', '/rmb/workspace/references/compose', {
    sessionId,
    question: '这笔记什么呢？',
    references: [{ objectType: 'expenseApplication', objectId: 9002 }],
  })
  assert.equal(inScope.status, 200)
  assert.deepEqual(inScope.body.handoff.references.map((item) => item.objectId), [9002])
})

test('引用提问：形状不对在 host 拦住；一条都读不到就拒绝', async () => {
  const { host } = hostOf()
  const base = { sessionId: 'session-page', question: '看看', references: [] }
  assert.equal((await call(host, 'POST', '/rmb/workspace/references/compose', { ...base })).status, 400)
  assert.equal(
    (await call(host, 'POST', '/rmb/workspace/references/compose', { ...base, question: '  ' })).status,
    400,
  )
  assert.equal(
    (
      await call(host, 'POST', '/rmb/workspace/references/compose', {
        ...base,
        references: [{ objectType: 'invoice', objectId: 9003 }],
      })
    ).status,
    400,
  )
  assert.equal(
    (
      await call(host, 'POST', '/rmb/workspace/references/compose', {
        ...base,
        references: [{ objectType: 'expenseApplication', objectId: 999999 }],
      })
    ).status,
    409,
  )
})

/* ---- 报销填报（advanceFiling）编辑器：选票 / 配对 / 明细 ---- */

/** 选中任务 104（报销填报草稿）并返回它的默认会话。 */
async function filingSession(host) {
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 104 })
  assert.equal(selected.status, 200)
  return selected.body.binding.defaultSessionId
}

test('填报编辑器：单据事实 + 本单消费 + 票据可选项（能不能选入由 host 说）', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await filingSession(host)
  const res = await call(host, 'GET', `/rmb/workspace/filings/${STUB_FILING_ID}/editor?sessionId=${sessionId}`)
  assert.equal(res.status, 200)
  const editor = res.body.editor
  assert.equal(editor.taskId, 104)
  assert.equal(editor.orderId, STUB_FILING_ID)
  assert.equal(editor.filing.id, STUB_FILING_ID)
  assert.equal(editor.filing.lines.length, 1)
  // 候选消费只留本单名下的（领域要求「消费明细须与本单同属一张报销单」）
  assert.deepEqual(editor.entries.items.map((entry) => entry.id), [8001, 8002])
  const invoices = new Map(editor.invoices.items.map((invoice) => [invoice.id, invoice]))
  // 本单已选（后端 occupied 也为真，但那是自己占的）
  assert.equal(invoices.get(7004).selected, true)
  assert.equal(invoices.get(7004).selectable, true)
  assert.equal(invoices.get(7001).selectable, true)
  assert.equal(invoices.get(7002).selectable, false)
  assert.match(invoices.get(7002).blockedReason, /其他报销单/)
  assert.equal(invoices.get(7003).selectable, false)
  assert.match(invoices.get(7003).blockedReason, /准入/)
  assert.ok(!JSON.stringify(res.body).includes(TOKEN), '编辑器响应里不能出现令牌')
})

test('填报编辑器：归属核对——没绑任务、绑的不是填报、别的单号都拒', async () => {
  backend.reset()
  const { host } = hostOf()
  const unbound = await call(host, 'GET', `/rmb/workspace/filings/${STUB_FILING_ID}/editor?sessionId=session-not-bound`)
  assert.equal(unbound.status, 409)
  assert.equal(unbound.body.code, 'session-not-bound')

  const approval = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const notFiling = await call(
    host,
    'GET',
    `/rmb/workspace/filings/${STUB_FILING_ID}/editor?sessionId=${approval.body.binding.defaultSessionId}`,
  )
  assert.equal(notFiling.status, 409)
  assert.equal(notFiling.body.code, 'not-a-filing')

  const sessionId = await filingSession(host)
  const stranger = await call(host, 'GET', `/rmb/workspace/filings/4242/editor?sessionId=${sessionId}`)
  assert.equal(stranger.status, 409)
  assert.equal(stranger.body.code, 'object-not-bound')
  // 单号不是数字：连路由都不进
  const badId = await call(host, 'GET', `/rmb/workspace/filings/abc/editor?sessionId=${sessionId}`)
  assert.equal(badId.status, 404)
})

test('保存整单：形状在 host 归一，业务拒绝原样透传', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await filingSession(host)
  const url = `/rmb/workspace/filings/${STUB_FILING_ID}/lines`

  const notArray = await call(host, 'PUT', url, { sessionId, lines: { entryId: 8001 } })
  assert.equal(notArray.status, 400)
  assert.equal(notArray.body.code, 'bad-lines')

  const noEntry = await call(host, 'PUT', url, { sessionId, lines: [{ pairedInvoiceIds: [7004] }] })
  assert.equal(noEntry.status, 400)
  assert.equal(noEntry.body.code, 'bad-line')

  const badPair = await call(host, 'PUT', url, { sessionId, lines: [{ entryId: 8001, pairedInvoiceIds: 'x' }] })
  assert.equal(badPair.status, 400)
  assert.equal(badPair.body.code, 'bad-line')

  // 金额必须是十进制字符串：数字会过 JS 浮点，host 直接拒
  const numberAmount = await call(host, 'PUT', url, {
    sessionId,
    lines: [{ entryId: 8001, pairedInvoiceIds: [7004], reimburseAmount: 300 }],
  })
  assert.equal(numberAmount.status, 400)
  assert.equal(numberAmount.body.code, 'bad-amount')
  const negative = await call(host, 'PUT', url, {
    sessionId,
    lines: [{ entryId: 8001, pairedInvoiceIds: [7004], reimburseAmount: '-1.00' }],
  })
  assert.equal(negative.status, 400)
  assert.equal(negative.body.code, 'bad-amount')

  // 业务拒绝（票据还没选入本单）由后端给，host 不复述也不改写
  const notSelected = await call(host, 'PUT', url, {
    sessionId,
    lines: [{ entryId: 8001, pairedInvoiceIds: [7001] }],
  })
  assert.equal(notSelected.status, 400)
  assert.equal(notSelected.body.code, 'business-rejected')
  assert.match(notSelected.body.message, /还没选入本单/)

  // 正常保存：整单替换，行 id 变、金额按十进制字符串落到后端
  const saved = await call(host, 'PUT', url, {
    sessionId,
    lines: [{ entryId: 8001, pairedInvoiceIds: [7004], reimburseAmount: '250.00' }],
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.filing.lines.length, 1)
  assert.equal(saved.body.filing.lines[0].reimburseAmount, '250.00')
  assert.notEqual(saved.body.filing.lines[0].id, 501)
  assert.equal(saved.body.filing.reimburseTotal, '250.00')

  // 留空金额 = 沿用消费金额（后端口径，host 只把空串归一成 null）
  const inherited = await call(host, 'PUT', url, {
    sessionId,
    lines: [{ entryId: 8002, pairedInvoiceIds: [7004], reimburseAmount: '  ' }],
  })
  assert.equal(inherited.status, 200)
  assert.equal(inherited.body.filing.lines[0].reimburseAmount, '200.00')

  assert.equal((await call(host, 'POST', url, { sessionId, lines: [] })).status, 405)
})

test('选票与移出：sessionId 走查询串，通知带 origin=workbench', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await filingSession(host)

  const chunks = []
  const req = Object.assign(new EventEmitter(), { method: 'GET', url: '/rmb/workspace/events', headers: {} })
  const res = responseSink()
  res.write = (chunk) => {
    chunks.push(String(chunk))
  }
  await host.handler(req, res)

  const selected = await call(
    host,
    'POST',
    `/rmb/workspace/filings/${STUB_FILING_ID}/evidences/7001/select?sessionId=${sessionId}`,
  )
  assert.equal(selected.status, 200)
  assert.deepEqual(selected.body.filing.selectedInvoices.map((invoice) => invoice.id).sort(), [7001, 7004])
  // 选入不等于配对：它还在未配对清单里
  assert.deepEqual(selected.body.filing.unpairedInvoices.map((invoice) => invoice.id), [7001])

  const removed = await call(
    host,
    'DELETE',
    `/rmb/workspace/filings/${STUB_FILING_ID}/evidences/7004?sessionId=${sessionId}`,
  )
  assert.equal(removed.status, 200)
  assert.deepEqual(removed.body.filing.selectedInvoices.map((invoice) => invoice.id), [7001])
  // 移出会解除它的行级配对
  assert.deepEqual(removed.body.filing.lines[0].invoices, [])

  const events = chunks
    .join('')
    .split('\n')
    .filter((row) => row.startsWith('data: '))
    .map((row) => JSON.parse(row.slice(6)))
  assert.deepEqual(
    events.map((event) => event.action),
    ['selectAdvanceFilingEvidence', 'removeAdvanceFilingEvidence'],
  )
  // 员工自己点的写：浏览器已从返回值拿到新事实，不该按通知再重读一遍（会冲掉未保存的草稿行）
  assert.ok(events.every((event) => event.origin === 'workbench'))
  assert.ok(events.every((event) => event.taskId === 104))
  req.emit('close')

  const wrongMethod = await call(
    host,
    'GET',
    `/rmb/workspace/filings/${STUB_FILING_ID}/evidences/7001?sessionId=${sessionId}`,
  )
  assert.equal(wrongMethod.status, 405)
})

test('候选池读不到（无直报权限）时如实说明，不冒充空清单', async () => {
  const forbidden = await startStubBackend({ token: TOKEN, confirmMode: 'in-chat', pools: 'forbidden' })
  try {
    const { host } = hostOf({ env: { ...process.env, RMB_AGENT_BASE: forbidden.url } })
    const sessionId = await filingSession(host)
    const res = await call(host, 'GET', `/rmb/workspace/filings/${STUB_FILING_ID}/editor?sessionId=${sessionId}`)
    assert.equal(res.status, 200)
    assert.equal(res.body.editor.filing.id, STUB_FILING_ID)
    assert.equal(res.body.editor.entries.ok, false)
    assert.match(res.body.editor.entries.message, /权限/)
    assert.equal(res.body.editor.invoices.ok, false)
  } finally {
    await forbidden.close()
  }
})

/* ---- 结清/退款（UC-01-03）与流水匹配（UC-13-02） ---- */

/** 选中一条任务并返回绑定会话。 */
async function sessionOf(host, taskId) {
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId })
  assert.equal(selected.status, 200)
  return selected.body.binding.defaultSessionId
}

test('资金侧任务详情：余额二选一、退款待办、待声明与待匹配各给自己的动作', async () => {
  backend.reset()
  const { host } = hostOf()

  const balance = await call(host, 'POST', '/rmb/workspace/select', { taskId: 105 })
  assert.equal(balance.body.detail.objectType, 'advanceBalance')
  assert.equal(balance.body.detail.objectId, STUB_BALANCE_ID)
  assert.deepEqual(
    balance.body.detail.detail.actions.actions.map((action) => action.action),
    ['createAdvanceFiling', 'initiateRefund'],
  )

  const refund = await call(host, 'POST', '/rmb/workspace/select', { taskId: 106 })
  assert.equal(refund.body.detail.objectType, 'advanceSettlement')
  assert.equal(refund.body.detail.objectId, STUB_BALANCE_ID)
  assert.equal(refund.body.detail.detail.applicationId, STUB_BALANCE_ID)

  const pending = await call(host, 'POST', '/rmb/workspace/select', { taskId: 107 })
  assert.equal(pending.body.detail.objectType, 'fundArrangement')
  assert.equal(pending.body.detail.detail.status, 'pending')
  assert.deepEqual(
    pending.body.detail.detail.actions.actions.map((action) => action.action),
    ['declare'],
  )

  const matching = await call(host, 'POST', '/rmb/workspace/select', { taskId: 108 })
  assert.equal(matching.body.detail.detail.status, 'declared')
  assert.deepEqual(
    matching.body.detail.detail.actions.actions.map((action) => action.action),
    ['matchAuto', 'matchManual'],
  )
})

test('流水匹配编辑器：安排事实 + 候选流水；归属与形状在 host 核对', async () => {
  backend.reset()
  const { host } = hostOf()

  const unbound = await call(host, 'GET', `/rmb/workspace/arrangements/${STUB_MATCHING_ARRANGEMENT_ID}/match?sessionId=session-not-bound`)
  assert.equal(unbound.status, 409)
  assert.equal(unbound.body.code, 'session-not-bound')

  const balanceSession = await sessionOf(host, 105)
  const notArrangement = await call(
    host,
    'GET',
    `/rmb/workspace/arrangements/${STUB_MATCHING_ARRANGEMENT_ID}/match?sessionId=${balanceSession}`,
  )
  assert.equal(notArrangement.status, 409)
  assert.equal(notArrangement.body.code, 'not-an-arrangement')

  const sessionId = await sessionOf(host, 108)
  const stranger = await call(host, 'GET', `/rmb/workspace/arrangements/4242/match?sessionId=${sessionId}`)
  assert.equal(stranger.status, 409)
  assert.equal(stranger.body.code, 'object-not-bound')
  // 安排 id 不是数字：连路由都不进
  const badId = await call(host, 'GET', `/rmb/workspace/arrangements/abc/match?sessionId=${sessionId}`)
  assert.equal(badId.status, 404)

  const res = await call(host, 'GET', `/rmb/workspace/arrangements/${STUB_MATCHING_ARRANGEMENT_ID}/match?sessionId=${sessionId}`)
  assert.equal(res.status, 200)
  const editor = res.body.editor
  assert.equal(editor.taskId, 108)
  assert.equal(editor.arrangementId, STUB_MATCHING_ARRANGEMENT_ID)
  assert.equal(editor.arrangement.status, 'declared')
  assert.equal(editor.arrangement.amount, '600.00')
  assert.equal(editor.candidates.ok, true)
  assert.deepEqual(editor.candidates.items.map((item) => item.id), [6001, 6002, 6003])
  assert.deepEqual(
    editor.candidates.items.map((item) => item.fundDirection),
    ['payment', 'payment', 'refund'],
  )
  assert.ok(!JSON.stringify(res.body).includes(TOKEN), '编辑器响应里不能出现令牌')

  // 未声明的安排读不到候选：如实说明，不冒充空清单
  const pendingSession = await sessionOf(host, 107)
  const pendingEditor = await call(
    host,
    'GET',
    `/rmb/workspace/arrangements/${STUB_PENDING_ARRANGEMENT_ID}/match?sessionId=${pendingSession}`,
  )
  assert.equal(pendingEditor.status, 200)
  assert.equal(pendingEditor.body.editor.arrangement.status, 'pending')
  assert.equal(pendingEditor.body.editor.candidates.ok, false)
  assert.match(pendingEditor.body.editor.candidates.message, /尚未声明/)
})

test('自动匹配：先给服务端摘要，带确认凭据重试才落锤', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await sessionOf(host, 108)

  const first = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 108,
    sessionId,
    action: 'matchAuto',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.equal(first.body.confirmation.action, 'matchAuto')
  assert.match(first.body.confirmation.title, /自动匹配银行流水/)

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 108,
    sessionId,
    action: 'matchAuto',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.action, 'matchAuto')

  // 落锤后再读：安排转已匹配，匹配动作不再出现
  const after = await call(host, 'POST', '/rmb/workspace/select', { taskId: 108 })
  assert.equal(after.body.detail.detail.status, 'matched')
  assert.equal(after.body.detail.detail.actions.actions.length, 0)
})

test('人工匹配：流水组形状在 host 挡，净额由后端判', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await sessionOf(host, 108)

  const confirmBase = { taskId: 108, sessionId, action: 'matchManual' }
  const notArray = await call(host, 'POST', '/rmb/workspace/confirm', { ...confirmBase, statementIds: '6001' })
  assert.equal(notArray.status, 400)
  assert.equal(notArray.body.code, 'bad-statements')

  const empty = await call(host, 'POST', '/rmb/workspace/confirm', { ...confirmBase, statementIds: [] })
  assert.equal(empty.status, 400)
  assert.equal(empty.body.code, 'bad-statements')

  const badId = await call(host, 'POST', '/rmb/workspace/confirm', { ...confirmBase, statementIds: [6001, 0] })
  assert.equal(badId.status, 400)
  assert.equal(badId.body.code, 'bad-statements')

  // 净额对不上：后端的业务拒绝原样透传，host 不自己算
  const mismatch = await call(host, 'POST', '/rmb/workspace/confirm', { ...confirmBase, statementIds: [6001] })
  assert.equal(mismatch.status, 400)
  assert.equal(mismatch.body.code, 'business-rejected')
  assert.match(mismatch.body.message, /净额/)

  const statements = [6001, 6002, 6003]
  const first = await call(host, 'POST', '/rmb/workspace/confirm', { ...confirmBase, statementIds: statements })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.equal(first.body.confirmation.action, 'matchManual')
  assert.match(first.body.confirmation.title, /人工匹配银行流水/)

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    ...confirmBase,
    statementIds: statements,
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.action, 'matchManual')

  // 净额不匹配那次也到了后端；成功链路的两次调用都带着同一组流水
  assert.equal(backend.manualBodies.length, 3)
  assert.deepEqual(backend.manualBodies[0].statementIds, [6001])
  for (const body of backend.manualBodies.slice(1)) {
    assert.equal(body.arrangementId, STUB_MATCHING_ARRANGEMENT_ID)
    assert.deepEqual(body.statementIds, statements)
  }
})

test('声明已办理：428 后安排转已声明；退款方向出纳侧没有声明动作', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await sessionOf(host, 107)

  const first = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 107,
    sessionId,
    action: 'declare',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.match(first.body.confirmation.title, /声明资金安排已办理/)

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 107,
    sessionId,
    action: 'declare',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.action, 'declare')

  const after = await call(host, 'POST', '/rmb/workspace/select', { taskId: 107 })
  assert.equal(after.body.detail.detail.status, 'declared')
  assert.deepEqual(
    after.body.detail.detail.actions.actions.map((action) => action.action),
    ['matchAuto', 'matchManual'],
  )

  // 退款安排挂在出纳任务上时服务端只给卡点、不给 declare：host 不替它造动作
  const refundSession = await sessionOf(host, 109)
  const notOffered = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 109,
    sessionId: refundSession,
    action: 'declare',
  })
  assert.equal(notOffered.status, 409)
  assert.equal(notOffered.body.code, 'action-not-offered')
})

test('退款结清：发起与声明各走确认通道，落锤后动作不再出现', async () => {
  backend.reset()
  const { host } = hostOf()

  // 尚未发起时不能声明退款
  const refundSession = await sessionOf(host, 106)
  const tooEarly = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 106,
    sessionId: refundSession,
    action: 'declareRefund',
  })
  assert.equal(tooEarly.status, 409)
  assert.equal(tooEarly.body.code, 'action-not-offered')

  // 步骤 1–3：本人发起退款
  const balanceSession = await sessionOf(host, 105)
  const first = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 105,
    sessionId: balanceSession,
    action: 'initiateRefund',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.match(first.body.confirmation.title, /发起备用金结清退款/)
  const initiated = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 105,
    sessionId: balanceSession,
    action: 'initiateRefund',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(initiated.status, 200)
  assert.equal(initiated.body.action, 'initiateRefund')

  // 发起之后服务端不再给 initiateRefund（app 里也有自己的卡点）
  const again = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 105,
    sessionId: balanceSession,
    action: 'initiateRefund',
  })
  assert.equal(again.status, 409)
  assert.equal(again.body.code, 'action-not-offered')

  // 步骤 4–5：借款员工声明退款已办理
  const declareFirst = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 106,
    sessionId: refundSession,
    action: 'declareRefund',
  })
  assert.equal(declareFirst.status, 200)
  assert.equal(declareFirst.body.needConfirmation, true)
  assert.match(declareFirst.body.confirmation.title, /声明备用金退款已办理/)
  const declared = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 106,
    sessionId: refundSession,
    action: 'declareRefund',
    confirmationId: declareFirst.body.confirmation.confirmationId,
  })
  assert.equal(declared.status, 200)
  assert.equal(declared.body.action, 'declareRefund')

  const after = await call(host, 'POST', '/rmb/workspace/select', { taskId: 106 })
  assert.equal(after.body.detail.detail.actions.actions.length, 0)
})

test('提交报销走确认通道；作废要写原因', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await filingSession(host)

  const first = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 104,
    sessionId,
    action: 'submitAdvanceFiling',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.equal(first.body.confirmation.action, 'submitAdvanceFiling')
  assert.match(first.body.confirmation.title, /提交备用金填报/)

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 104,
    sessionId,
    action: 'submitAdvanceFiling',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.action, 'submitAdvanceFiling')

  // 作废：原因必填，缺了就在 host 拦
  const noReason = await call(host, 'POST', `/rmb/workspace/filings/${STUB_FILING_ID}/abandon`, { sessionId })
  assert.equal(noReason.status, 400)
  assert.equal(noReason.body.code, 'bad-reason')

  backend.reset()
  const abandoned = await call(host, 'POST', `/rmb/workspace/filings/${STUB_FILING_ID}/abandon`, {
    sessionId,
    reason: '改用直报重填',
  })
  assert.equal(abandoned.status, 200)
  assert.equal(abandoned.body.filing.status, 'abandoned')
  assert.equal(abandoned.body.filing.abandonReason, '改用直报重填')
})
