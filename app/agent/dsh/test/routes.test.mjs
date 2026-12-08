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
import { STUB_TASKS, startStubBackend } from './support/stub-backend.mjs'

const TOKEN = 'agt_test_token'
const backend = await startStubBackend({ token: TOKEN, confirmMode: 'in-chat' })
after(() => backend.close())

process.env.RMB_AGENT_BASE = backend.url
process.env.RMB_AGENT_TOKEN = TOKEN
process.env.RMB_AGENT_ACCOUNT = 'E1002'

function fakeStorageDomain() {
  return {
    open: async () => {
      const rows = new Map()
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

function hostOf({ rejection, env = process.env } = {}) {
  const created = []
  let n = 0
  const ctx = {
    storageDomain: fakeStorageDomain(),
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
  await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })

  const first = await call(host, 'POST', '/rmb/workspace/confirm', { taskId: 101, action: 'approve', comment: '同意' })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.equal(typeof first.body.confirmation.proposalId, 'string')
  assert.equal(first.body.confirmation.items.length, 3)
  assert.equal(first.body.confirmation.confirmHeader, 'X-RMB-Confirm')

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 101,
    action: 'approve',
    comment: '同意',
    confirmId: first.body.confirmation.proposalId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.ok, true)
  assert.equal(second.body.action, 'approve')
})

test('落锤前重新读详情：服务端没给的动作直接拒', async () => {
  const { host } = hostOf()
  await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const res = await call(host, 'POST', '/rmb/workspace/confirm', { taskId: 101, action: 'declare' })
  assert.equal(res.status, 409)
  assert.equal(res.body.code, 'action-not-offered')
})

test('写操作归属校验：只放行绑定任务的办理对象（P4.2）', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const sessionId = selected.body.binding.defaultSessionId
  assert.deepEqual(await host.targetAllowed(sessionId, { objectId: 9001 }), { ok: true })
  const stranger = await host.targetAllowed(sessionId, { objectId: 4242 })
  assert.equal(stranger.ok, false)
  assert.equal(stranger.taskId, 101)
  assert.deepEqual(await host.targetAllowed('session-not-bound', { objectId: 4242 }), { ok: true })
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

  req.emit('close')
  chunks.length = 0
  host.publishWrite({ sessionId, action: 'reject', objectType: 'approval', objectId: 9001 })
  assert.equal(chunks.length, 0)
})

test('提案：只收三个字段，推给本会话；采用只收卡片', async () => {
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

  const proposal = host.proposeDraft(sessionId, { purpose: '北京出差', amount: '3500.00', evil: 'x' })
  assert.deepEqual(proposal.fields, { purpose: '北京出差', amount: '3500.00' })
  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'draft-proposal')
  assert.equal(event.sessionId, sessionId)
  assert.equal(event.fields.amount, '3500.00')

  await call(host, 'POST', '/rmb/workspace/proposals/settle', { sessionId, proposalId: proposal.proposalId, outcome: 'accepted' })
  const settled = JSON.parse(chunks.join('').split('\n').filter((row) => row.startsWith('data: ')).at(-1).slice(6))
  assert.equal(settled.kind, 'draft-proposal-settled')
  assert.equal(settled.outcome, 'accepted')
  req.emit('close')
})

test('导航：白名单去处 + 预填字段', async () => {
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

  const target = host.navigate(sessionId, { target: 'edit-application', form: { amount: '4000.00', evil: 'x' } })
  assert.deepEqual(target, { target: 'edit-application', taskId: null, form: { amount: '4000.00' } })
  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'navigate')
  assert.equal(event.target, 'edit-application')

  assert.throws(() => host.navigate(sessionId, { target: 'https://evil.example' }), /不认识的工作台去处/)
  assert.throws(() => host.navigate(sessionId, { target: 'open-task' }), /需要 taskId/)
  req.emit('close')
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

test('方法、路径与请求体形状都有明确失败', async () => {
  const { host, created } = hostOf()
  assert.equal((await call(host, 'GET', '/rmb/workspace/select')).status, 405)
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
