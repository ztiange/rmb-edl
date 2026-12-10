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
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWorkspaceHost } from '../lib/workspace/routes.mjs'
import { uiToolSpecs } from '../lib/workspace/surfaces.mjs'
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

/** 工作区必须是真实存在的目录（host 启动时 realpath + stat）；测试结束后删掉。 */
const WORKSPACE_DIR = realpathSync(mkdtempSync(path.join(tmpdir(), 'rmb-ws-test-')))
process.env.RMB_WORKSPACE_DIR = WORKSPACE_DIR
after(() => rmSync(WORKSPACE_DIR, { recursive: true, force: true }))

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

function hostOf({ rejection, env = process.env, storageDomain = fakeStorageDomain(), cordisProxy = false } = {}) {
  const created = []
  let n = 0
  const services = {
    storageDomain,
    connection: { requestRejection: () => rejection },
    sessionController: {
      create: async (spec) => {
        n += 1
        const sessionId = `session-${n}`
        created.push({ sessionId, ...spec })
        return { sessionId }
      },
      rename: async ({ sessionId, title }) => ({ title, seq: 0, sessionId }),
      inspect: async () => undefined,
    },
  }
  // 模拟 cordis 的 ctx 代理：未 inject 的服务属性访问会直接抛错；只有 get(name) 能安全探测
  const ctx = cordisProxy
    ? new Proxy(
      {},
      {
        get(target, prop) {
          if (prop === 'get') return (name) => services[name]
          if (typeof prop === 'symbol') return undefined
          if (prop in services) return services[prop]
          throw new Error(`cannot get property "${String(prop)}" without inject`)
        },
      },
    )
    : services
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
  assert.equal(res.body.workspace.configured, true)
  assert.equal(res.body.workspace.path, WORKSPACE_DIR)
  assert.equal(res.body.workspace.workspaceId, null, '测试组合没有工作区注册表 → 只按 cwd 落会话')
  assert.equal(res.body.workspace.error, null)
})

test('GET /tasks 返回归一化的任务壳', async () => {
  const { host } = hostOf()
  const res = await call(host, 'GET', '/rmb/workspace/tasks')
  assert.equal(res.status, 200)
  assert.equal(res.body.items.length, STUB_TASKS.length)
  assert.equal(res.body.items[0].taskType, 'advanceApproval')
})

test('cordis 代理 ctx：未 inject 的 workspaceRegistry 不能让 host 挂掉，退回 cwd 落会话', async () => {
  const { host, created } = hostOf({ cordisProxy: true })
  await host.ready
  const status = await call(host, 'GET', '/rmb/workspace/status')
  assert.equal(status.status, 200)
  assert.equal(status.body.workspace.configured, true, '工作区已配置；可选服务缺席不影响就绪')
  assert.equal(status.body.workspace.workspaceId, null)
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(selected.status, 200)
  assert.equal(created[0].cwd, WORKSPACE_DIR)
})

test('未配置工作区 → 状态如实报告，选择任务 503，且不建会话', async () => {
  const env = { ...process.env }
  delete env.RMB_WORKSPACE_DIR
  const { host, created } = hostOf({ env })
  await host.ready
  const status = await call(host, 'GET', '/rmb/workspace/status')
  assert.equal(status.status, 200)
  assert.equal(status.body.workspace.configured, false)
  assert.equal(status.body.workspace.error.code, 'workspace-not-configured')

  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(selected.status, 503)
  assert.equal(selected.body.code, 'workspace-not-configured')
  assert.equal(created.length, 0)
})

test('POST /select 一次拿到详情 + 绑定 + 会话，且不自动发 prompt', async () => {
  const { host, created } = hostOf()
  const res = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  assert.equal(res.status, 200)
  assert.equal(res.body.detail.task.taskId, 101)
  assert.equal(res.body.binding.defaultSessionId, 'session-1')
  assert.equal(res.body.reused, false)
  assert.equal(created.length, 1)
  // 会话落在启动配置的工作区目录上，而不是进程 cwd（仓库根）
  assert.equal(created[0].cwd, WORKSPACE_DIR)
  assert.equal(created[0].workspaceId, undefined, 'workspaceId 与 cwd 互斥')
  assert.equal(res.body.binding.workspace, WORKSPACE_DIR)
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

test('办理建议：按登记的界面推，零业务写；动作、意见与流水都过 host 核对', async () => {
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

  const before = backend.log.length
  const proposal = await host.proposeSurface(sessionId, {
    surface: 'task.detail',
    draft: { action: 'reject', text: '  事由需要详细一些  ' },
  })
  assert.equal(proposal.taskId, 101)
  assert.equal(proposal.action, 'reject')
  assert.equal(proposal.label, '驳回')
  assert.equal(proposal.comment, '事由需要详细一些')
  assert.equal(proposal.statementIds, null)
  assert.match(proposal.proposalId, /^action-/)

  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'action-proposal')
  assert.equal(event.surface, 'task.detail')
  assert.equal(event.sessionId, sessionId)
  assert.equal(event.taskId, 101)
  assert.equal(event.action, 'reject')
  assert.equal(event.comment, '事由需要详细一些')

  // 建议不是落锤：整段日志里只允许出现读
  const writes = backend.log.slice(before).filter((line) => !line.startsWith('GET '))
  assert.deepEqual(writes, [])

  // 没绑任务的会话、这个面不收的动作、该给的意见没给、不收文字的动作给了文字：都在 host 拦住
  await assert.rejects(
    () => host.proposeSurface('session-page', { surface: 'task.detail', draft: { action: 'reject', text: 'x' } }),
    /没有绑定任务/,
  )
  await assert.rejects(
    () => host.proposeSurface(sessionId, { surface: 'task.detail', draft: { action: 'matchAuto' } }),
    /不收「matchAuto」这个动作/,
  )
  await assert.rejects(
    () => host.proposeSurface(sessionId, { surface: 'task.detail', draft: { action: 'reject', text: '   ' } }),
    /要给出审批意见原文/,
  )
  await assert.rejects(
    () => host.proposeSurface(sessionId, { surface: 'task.detail', draft: { action: 'submit', text: '顺便' } }),
    /不收文字/,
  )
  await assert.rejects(
    () => host.proposeSurface('', { surface: 'task.detail', draft: { action: 'reject', text: 'x' } }),
    /必须属于一条会话/,
  )
  // 只读界面不收草稿
  await assert.rejects(
    () => host.proposeSurface(sessionId, { surface: 'application.list', draft: { page: 0 } }),
    /不收草稿/,
  )
  // 建议只能推给会话绑定的任务
  await assert.rejects(
    () => host.proposeSurface(sessionId, {
      surface: 'task.detail',
      params: { taskId: 102 },
      draft: { action: 'reject', text: 'x' },
    }),
    /只能推给会话绑定的任务/,
  )
  req.emit('close')
})

test('办理建议：没有意见可填的动作也能推（提交 / 声明 / 退款），仍零业务写', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  const sessionId = selected.body.binding.defaultSessionId

  const before = backend.log.length
  const proposal = await host.proposeSurface(sessionId, { surface: 'task.detail', draft: { action: 'submit' } })
  assert.equal(proposal.action, 'submit')
  assert.equal(proposal.label, '提交审批')
  assert.equal(proposal.comment, '')

  assert.deepEqual(backend.log.slice(before).filter((line) => !line.startsWith('GET ')), [])
})

test('办理建议：服务端此刻没给的动作不推（不替模型发明可办动作）', async () => {
  const { host } = hostOf()
  // 草稿任务给的是 update / submit / abandon，没有 approve
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 102 })
  await assert.rejects(
    () => host.proposeSurface(selected.body.binding.defaultSessionId, {
      surface: 'task.detail',
      draft: { action: 'approve', text: '同意' },
    }),
    /没有给这条任务「approve」这个动作/,
  )
})

test('办理建议：人工匹配要带一组流水，且只推给资金安排任务', async () => {
  const { host } = hostOf()
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 108 })
  const sessionId = selected.body.binding.defaultSessionId

  const before = backend.log.length
  const proposal = await host.proposeSurface(sessionId, {
    surface: 'match.editor',
    draft: { action: 'matchManual', statementIds: [7001, 7001, 7002] },
  })
  assert.equal(proposal.taskId, 108)
  assert.equal(proposal.action, 'matchManual')
  // 去重后按选择顺序保留：形状归 host，净额与可用性仍由后端判
  assert.deepEqual(proposal.statementIds, [7001, 7002])
  assert.deepEqual(backend.log.slice(before).filter((line) => !line.startsWith('GET ')), [])

  // 人工匹配不能不带流水；自动匹配不能带流水
  await assert.rejects(
    () => host.proposeSurface(sessionId, { surface: 'match.editor', draft: { action: 'matchManual' } }),
    /人工匹配要传选中的流水 id 数组/,
  )
  await assert.rejects(
    () => host.proposeSurface(sessionId, {
      surface: 'match.editor',
      draft: { action: 'matchAuto', statementIds: [7001] },
    }),
    /不带流水/,
  )
  // 匹配建议只能走匹配编辑器这个面；任务详情面不收匹配动作
  await assert.rejects(
    () => host.proposeSurface(sessionId, { surface: 'task.detail', draft: { action: 'matchManual', statementIds: [7001] } }),
    /不收「matchManual」这个动作/,
  )
  // 别的对象类型的任务不能用匹配编辑器
  const approval = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  await assert.rejects(
    () => host.proposeSurface(approval.body.binding.defaultSessionId, {
      surface: 'match.editor',
      draft: { action: 'matchAuto' },
    }),
    /只适用于 fundArrangement/,
  )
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

  const proposal = await host.proposeSurface(sessionId, {
    surface: 'application.edit',
    draft: { purpose: '北京出差', amount: '3500.00', evil: 'x' },
  })
  assert.deepEqual(proposal.fields, { purpose: '北京出差', amount: '3500.00' })
  // 目标表单由 host 按会话绑定任务的对象类型定，模型给不了类型
  assert.equal(proposal.objectType, 'expenseApplication')
  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'draft-proposal')
  assert.equal(event.surface, 'application.edit')
  assert.equal(event.sessionId, sessionId)
  assert.equal(event.objectType, 'expenseApplication')
  assert.equal(event.fields.amount, '3500.00')

  await call(host, 'POST', '/rmb/workspace/proposals/settle', { sessionId, proposalId: proposal.proposalId, outcome: 'accepted' })
  const settled = JSON.parse(chunks.join('').split('\n').filter((row) => row.startsWith('data: ')).at(-1).slice(6))
  assert.equal(settled.kind, 'draft-proposal-settled')
  assert.equal(settled.outcome, 'accepted')
  req.emit('close')
})

test('提案：没绑任务的会话按可新建的类型；绑定的类型不是这个面的对象就拒绝', async () => {
  const { host } = hostOf()
  // 页面会话（没绑任务）→ 按可新建的类型
  const unbound = await host.proposeSurface('session-page', {
    surface: 'application.new',
    draft: { amount: '3500.00' },
  })
  assert.equal(unbound.objectType, 'expenseApplication')
  // 绑到审批任务（advanceApproval）→ 这个面只适用于备用金申请，拒绝，不替它发明字段
  const selected = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  await assert.rejects(
    () => host.proposeSurface(selected.body.binding.defaultSessionId, {
      surface: 'application.new',
      draft: { amount: '3500.00' },
    }),
    /只适用于 expenseApplication/,
  )
  // 一个合法字段都没有（金额不是十进制）也拒
  await assert.rejects(
    () => host.proposeSurface('session-page', { surface: 'application.new', draft: { amount: '三千五' } }),
    /至少要给出/,
  )
  // 没登记的界面不能凭空发明
  await assert.rejects(
    () => host.proposeSurface('session-page', { surface: 'invoice.receive', draft: {} }),
    /没有登记「invoice.receive」这个界面/,
  )
})

test('打开界面：可达条件按登记核对，只导航、零业务写', async () => {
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

  const before = backend.log.length
  const opened = await host.openSurface(sessionId, { surface: 'task.detail' })
  assert.equal(opened.surface, 'task.detail')
  assert.equal(opened.target, 'open-task')
  assert.equal(opened.taskId, 101)
  assert.match(opened.commandId, /^nav-/)
  const event = JSON.parse(chunks.join('').split('\n').find((row) => row.startsWith('data: ')).slice(6))
  assert.equal(event.kind, 'navigate')
  assert.equal(event.surface, 'task.detail')
  assert.equal(event.target, 'open-task')
  assert.equal(event.taskId, 101)
  assert.deepEqual(backend.log.slice(before).filter((line) => !line.startsWith('GET ')), [])

  // 打开别的任务：按 taskId 走，不要求会话绑定它
  const filing = await host.openSurface('session-page', { surface: 'filing.editor', params: { taskId: 104 } })
  assert.equal(filing.target, 'open-task')
  assert.equal(filing.taskId, 104)
  // 编辑器面只适用于自己的对象类型
  await assert.rejects(
    () => host.openSurface(sessionId, { surface: 'filing.editor' }),
    /只适用于 advanceFiling/,
  )
  await assert.rejects(
    () => host.openSurface('session-page', { surface: 'match.editor', params: { taskId: 104 } }),
    /只适用于 fundArrangement/,
  )
  // 没绑任务又不给 taskId：拒绝，不猜
  await assert.rejects(() => host.openSurface('session-page', { surface: 'task.detail' }), /没有绑定任务/)
  // 给了非法 taskId 直接拒，不静默回落到绑定任务
  await assert.rejects(
    () => host.openSurface(sessionId, { surface: 'task.detail', params: { taskId: 'abc' } }),
    /taskId 必须是正整数/,
  )
  // 表单面与只读面
  const created = await host.openSurface('session-page', { surface: 'application.new' })
  assert.equal(created.target, 'new-application')
  assert.equal(created.objectType, 'expenseApplication')
  assert.equal(created.form, null)
  const list = await host.openSurface('session-page', { surface: 'application.list', params: { page: 1, size: 10 } })
  assert.equal(list.viewKey, 'application.list')
  assert.deepEqual(list.params, { page: 1, size: 10 })
  await assert.rejects(
    () => host.openSurface('session-page', { surface: 'application.detail' }),
    /需要正整数 applicationId/,
  )
  await assert.rejects(() => host.openSurface('', { surface: 'task.detail' }), /必须来自一条会话/)
  req.emit('close')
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
  assert.deepEqual(
    res.body.forms.map((item) => item.objectType).sort(),
    ['expenseApplication', 'expenseEntry', 'invoice'],
  )
  const spec = res.body.forms.find((item) => item.objectType === 'expenseApplication')
  assert.equal(spec.creatable, true)
  assert.deepEqual(spec.fields.map((field) => field.key), ['purpose', 'costCenter', 'amount'])
  assert.equal(spec.fields.find((field) => field.key === 'amount').kind, 'decimal')
  // 收票与消费登记只从各自入口打开，不参与「+新建」；日期字段是 yyyy-MM-dd
  const invoice = res.body.forms.find((item) => item.objectType === 'invoice')
  assert.equal(invoice.creatable, false)
  assert.equal(invoice.fields.find((field) => field.key === 'issuedAt').kind, 'date')
  assert.equal(res.body.forms.find((item) => item.objectType === 'expenseEntry').creatable, false)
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

  const chunks = []
  const eventsReq = Object.assign(new EventEmitter(), { method: 'GET', url: '/rmb/workspace/events', headers: {} })
  const eventsRes = responseSink()
  eventsRes.write = (chunk) => chunks.push(String(chunk))
  await host.handler(eventsReq, eventsRes)

  const second = await call(host, 'POST', '/rmb/workspace/confirm', {
    taskId: 108,
    sessionId,
    action: 'matchAuto',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.action, 'matchAuto')

  // 员工自己点的落锤要标记 workbench：浏览器已从返回值拿到新事实，
  // 不再按通知重读（任务可能已办结离开清单，重读只会 404）
  const settled = chunks
    .join('')
    .split('\n')
    .filter((row) => row.startsWith('data: '))
    .map((row) => JSON.parse(row.slice(6)))
    .find((event) => event.kind === 'task-changed')
  assert.equal(settled?.origin, 'workbench')
  eventsReq.emit('close')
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

/* ---- 收票：票据板 + 验真收票 / 纠正重验 ---- */

test('收票板：本人票据 + 公司抬头默认值，占用按后端口径', async () => {
  backend.reset()
  const { host } = hostOf()
  const res = await call(host, 'GET', '/rmb/workspace/invoices')
  assert.equal(res.status, 200)
  assert.equal(res.body.ok, true)
  assert.deepEqual(
    res.body.items.map((item) => item.id),
    [7001, 7002, 7003, 7004],
  )
  assert.equal(res.body.company.fullName, '示例科技有限公司')
  assert.equal(res.body.company.taxpayerNo, '91310000TEST')
  // 7002 被别的单占用、7004 本单自己选入也算占用；7001 可用
  assert.equal(res.body.items.find((item) => item.id === 7001).occupied, false)
  assert.equal(res.body.items.find((item) => item.id === 7002).occupied, true)
  assert.equal(res.body.items.find((item) => item.id === 7004).occupied, true)
  const rejected = res.body.items.find((item) => item.id === 7003)
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.rejectionReason, '抬头不符')
  assert.ok(!JSON.stringify(res.body).includes(TOKEN))
})

test('收票：日期归一成 ISO 瞬间、币种固定人民币；被拒票给出原因', async () => {
  backend.reset()
  const { host } = hostOf()
  const material = {
    invoiceNo: 'INV-NEW-1',
    invoiceCode: 'C9',
    issuedAt: '2026-11-20',
    faceAmount: '120.00',
    buyerName: '示例科技有限公司',
    buyerTaxpayerNo: '91310000TEST',
  }

  const admitted = await call(host, 'POST', '/rmb/workspace/invoices', material)
  assert.equal(admitted.status, 200)
  assert.equal(admitted.body.invoice.status, 'admitted')
  const sent = backend.invoiceBodies.at(-1)
  assert.equal(sent.issuedAt, '2026-11-20T00:00:00.000+00:00')
  assert.equal(sent.faceCurrency, 'CNY')
  assert.equal(sent.buyerTaxpayerNo, '91310000TEST')

  // 验真不过：票据仍收下，但状态是被拒，原因如实带回
  const rejected = await call(host, 'POST', '/rmb/workspace/invoices', { ...material, invoiceNo: 'INV-NEW-2-BAD' })
  assert.equal(rejected.status, 200)
  assert.equal(rejected.body.invoice.status, 'rejected')
  assert.equal(rejected.body.invoice.rejectionReason, '抬头不符')

  // 日期不存在（2026-02-30）与金额格式不合法都在 host 拦，不打后端
  const before = backend.invoiceBodies.length
  const badDate = await call(host, 'POST', '/rmb/workspace/invoices', { ...material, issuedAt: '2026-02-30' })
  assert.equal(badDate.status, 400)
  assert.equal(badDate.body.code, 'bad-material')
  assert.match(badDate.body.message, /不是有效日期/)
  const badAmount = await call(host, 'POST', '/rmb/workspace/invoices', { ...material, faceAmount: '12.345' })
  assert.equal(badAmount.status, 400)
  assert.equal(badAmount.body.code, 'bad-material')
  assert.equal(backend.invoiceBodies.length, before)
})

test('收票：被拒票按纠正后的票面重验，票据板跟着变', async () => {
  backend.reset()
  const { host } = hostOf()
  const corrected = {
    invoiceNo: 'INV-7003',
    issuedAt: '2026-12-01',
    faceAmount: '100.00',
    buyerName: '示例科技有限公司',
    buyerTaxpayerNo: '91310000TEST',
  }
  const res = await call(host, 'POST', '/rmb/workspace/invoices/7003/recheck', corrected)
  assert.equal(res.status, 200)
  assert.equal(res.body.invoice.status, 'admitted')
  assert.equal(res.body.invoice.rejectionReason, null)
  assert.equal(backend.invoiceBodies.at(-1).id, 7003)
  assert.equal(backend.invoiceBodies.at(-1).issuedAt, '2026-12-01T00:00:00.000+00:00')

  const board = await call(host, 'GET', '/rmb/workspace/invoices')
  assert.equal(board.body.items.find((item) => item.id === 7003).status, 'admitted')

  const badId = await call(host, 'POST', '/rmb/workspace/invoices/0/recheck', corrected)
  assert.equal(badId.status, 400)
  assert.equal(badId.body.code, 'bad-invoice-id')
})

/* ---- 消费登记：单据由会话绑定的报销填报任务决定 ---- */

test('消费登记：没绑任务 / 绑的不是报销填报 → 409，浏览器给不了 filingId', async () => {
  backend.reset()
  const { host } = hostOf()
  const material = {
    occurredAt: '2026-12-05',
    amount: '120.00',
    scene: '差旅',
    expenseType: 'travel',
    paymentMethod: 'card',
  }

  const unbound = await call(host, 'POST', '/rmb/workspace/entries', { sessionId: 'session-not-bound', ...material })
  assert.equal(unbound.status, 409)
  assert.equal(unbound.body.code, 'session-not-bound')

  const approval = await call(host, 'POST', '/rmb/workspace/select', { taskId: 101 })
  const notFiling = await call(host, 'POST', '/rmb/workspace/entries', {
    sessionId: approval.body.binding.defaultSessionId,
    ...material,
  })
  assert.equal(notFiling.status, 409)
  assert.equal(notFiling.body.code, 'surface-not-applicable')
  assert.equal(backend.entryBodies.length, 0, '被拒的登记不该打到后端')
})

test('消费登记：落在绑定任务的报销单上，发生日期归一，列表只看本单', async () => {
  backend.reset()
  const { host } = hostOf()
  const sessionId = await filingSession(host)

  const created = await call(host, 'POST', '/rmb/workspace/entries', {
    sessionId,
    // 前端塞的 filingId 不属于表单字段，会被白名单丢掉；单据始终按绑定任务锚定
    filingId: 9999,
    occurredAt: '2026-12-05',
    amount: '120.00',
    scene: '差旅',
    expenseType: 'travel',
    paymentMethod: 'card',
  })
  assert.equal(created.status, 200)
  assert.equal(created.body.entry.filingId, STUB_FILING_ID)
  const sent = backend.entryBodies.at(-1)
  assert.equal(sent.filingId, STUB_FILING_ID)
  assert.equal(sent.occurredAt, '2026-12-05T00:00:00.000+00:00')
  assert.equal(sent.amount, '120.00')
  assert.equal(sent.filingId === 9999, false)

  // 8003 属于别的报销单（9999），本单列表只应给出 8001/8002 与新登记的一笔
  const board = await call(host, 'GET', `/rmb/workspace/entries?sessionId=${sessionId}`)
  assert.equal(board.status, 200)
  assert.equal(board.body.taskId, 104)
  assert.equal(board.body.orderId, STUB_FILING_ID)
  assert.deepEqual(
    board.body.entries.items.map((entry) => entry.id),
    [8001, 8002, 8100],
  )
  assert.equal(board.body.entries.items.find((entry) => entry.id === 8100).used, false)

  // 没绑任务的会话读不到本单消费
  const unbound = await call(host, 'GET', '/rmb/workspace/entries?sessionId=session-not-bound')
  assert.equal(unbound.status, 409)
  assert.equal(unbound.body.code, 'session-not-bound')

  // 日期不存在同样在 host 拦
  const badDate = await call(host, 'POST', '/rmb/workspace/entries', { sessionId, occurredAt: '2026-02-30' })
  assert.equal(badDate.status, 400)
  assert.equal(badDate.body.code, 'bad-material')
})

/* ---- 导航：收票页（不依赖任务） ---- */

test('导航：收票页不依赖任务，预填只留白名单内的合法字段', async () => {
  const { host } = hostOf()
  const nav = await host.navigate('session-page', {
    target: 'invoice-intake',
    form: { invoiceNo: 'INV-1', issuedAt: '2026-13-01', faceAmount: '12.345', evil: 'x' },
  })
  assert.equal(nav.target, 'invoice-intake')
  assert.equal(nav.taskId, null)
  assert.equal(nav.objectType, 'invoice')
  // 预填只按格式粗筛（日历上不存在的日期留给保存时把关），金额不是十进制就丢掉
  assert.deepEqual(nav.form, { invoiceNo: 'INV-1', issuedAt: '2026-13-01' })
  assert.match(nav.commandId, /^nav-/)
})

/* ---- 流水导入（页面级，不依赖任务） ---- */

test('界面登记：流水导入工具只收字符串文件路径，没有落锤参数', () => {
  const spec = uiToolSpecs().find((item) => item.surface.id === 'statements.import')
  assert.ok(spec !== undefined, 'statements.import 应已登记')
  assert.equal(spec.name, 'rmb_ui_statements_import')
  assert.deepEqual(spec.parameters.required, [])
  assert.equal(spec.parameters.properties.file.type, 'string')
  assert.equal(spec.parameters.properties.draft, undefined)
})

test('流水导入：试算只读、读工作区原件；导入先给摘要，确认后整批入库', async () => {
  backend.reset()
  const { host } = hostOf()
  writeFileSync(path.join(WORKSPACE_DIR, 'bank-2026-11.xlsx'), Buffer.from('fake-xlsx-bytes'))

  // 1. 从会话打开界面：文件路径只是页面预填，不建任务
  const opened = await host.openSurface('session-page', {
    surface: 'statements.import',
    params: { file: 'bank-2026-11.xlsx' },
  })
  assert.equal(opened.surface, 'statements.import')
  assert.equal(opened.target, 'statement-import')
  assert.equal(opened.taskId, null)
  assert.equal(opened.objectType, null)
  assert.deepEqual(opened.form, { file: 'bank-2026-11.xlsx' })

  // 2. 试算：host 读工作区字节、服务端解析；不落库
  const preview = await call(host, 'GET', '/rmb/workspace/statements?file=bank-2026-11.xlsx')
  assert.equal(preview.status, 200)
  assert.equal(preview.body.file.relative, 'bank-2026-11.xlsx')
  assert.equal(preview.body.preview.newCount, 2)
  assert.equal(preview.body.preview.items.length, 2)
  assert.equal(backend.statementPreviewBodies.at(-1).fileName, 'bank-2026-11.xlsx')
  assert.equal(backend.statementBatches.length, 0, '试算不建批次')

  // 3. 工作区外的路径与不存在的文件都不读
  const outsideFile = fileURLToPath(new URL('./support/stub-backend.mjs', import.meta.url))
  const outside = await call(host, 'GET', `/rmb/workspace/statements?file=${encodeURIComponent(outsideFile)}`)
  assert.equal(outside.status, 403)
  assert.equal(outside.body.code, 'file-outside-workspace')
  const missing = await call(host, 'GET', '/rmb/workspace/statements?file=nope.xlsx')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'file-not-found')

  // 4. 导入第一次只拿服务端摘要：后端 proposalId 不出现，浏览器只拿句柄
  const first = await call(host, 'POST', '/rmb/workspace/statements/import', {
    sessionId: 'session-page',
    file: 'bank-2026-11.xlsx',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.equal(typeof first.body.confirmation.confirmationId, 'string')
  assert.equal(first.body.confirmation.proposalId, undefined)
  assert.equal(first.body.confirmation.items.length, 3)
  assert.equal(backend.statementBatches.length, 0, '未确认前不落库')

  // 5. 带句柄重试才整批入库（同一文件、同一会话）
  const second = await call(host, 'POST', '/rmb/workspace/statements/import', {
    sessionId: 'session-page',
    file: 'bank-2026-11.xlsx',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.ok, true)
  assert.equal(second.body.batch.newCount, 2)
  assert.equal(backend.statementBatches.length, 1)

  // 6. 同一个句柄不能再用
  const replay = await call(host, 'POST', '/rmb/workspace/statements/import', {
    sessionId: 'session-page',
    file: 'bank-2026-11.xlsx',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(replay.status, 409)
  assert.equal(replay.body.code, 'confirmation-invalid')

  // 7. 换了会话的句柄对不上（确认绑定发起它的会话）
  const other = await call(host, 'POST', '/rmb/workspace/statements/import', {
    sessionId: 'session-page',
    file: 'bank-2026-11.xlsx',
  })
  const crossed = await call(host, 'POST', '/rmb/workspace/statements/import', {
    sessionId: 'session-other',
    file: 'bank-2026-11.xlsx',
    confirmationId: other.body.confirmation.confirmationId,
  })
  assert.equal(crossed.status, 409)
  assert.equal(crossed.body.code, 'confirmation-invalid')
})

/* ---- 发票记录批量导入（页面级，不依赖任务） ---- */

test('界面登记：发票导入工具只收字符串文件路径，没有落锤参数', () => {
  const spec = uiToolSpecs().find((item) => item.surface.id === 'invoices.import')
  assert.ok(spec !== undefined, 'invoices.import 应已登记')
  assert.equal(spec.name, 'rmb_ui_invoices_import')
  assert.deepEqual(spec.parameters.required, [])
  assert.equal(spec.parameters.properties.file.type, 'string')
  assert.equal(spec.parameters.properties.draft, undefined)
})

test('发票导入：试算只分类不落库；导入先给摘要，确认后整批入库', async () => {
  backend.reset()
  const { host } = hostOf()
  writeFileSync(path.join(WORKSPACE_DIR, 'invoices-2026-11.xlsx'), Buffer.from('fake-xlsx-bytes'))

  // 1. 从会话打开界面：文件路径只是页面预填，不建任务
  const opened = await host.openSurface('session-page', {
    surface: 'invoices.import',
    params: { file: 'invoices-2026-11.xlsx' },
  })
  assert.equal(opened.surface, 'invoices.import')
  assert.equal(opened.target, 'invoice-import')
  assert.equal(opened.taskId, null)
  assert.equal(opened.objectType, null)
  assert.deepEqual(opened.form, { file: 'invoices-2026-11.xlsx' })

  // 2. 试算：host 读工作区字节、服务端解析并逐行分类；不建批次
  const preview = await call(host, 'GET', '/rmb/workspace/invoices/import?file=invoices-2026-11.xlsx')
  assert.equal(preview.status, 200)
  assert.equal(preview.body.file.relative, 'invoices-2026-11.xlsx')
  assert.equal(preview.body.preview.newCount, 3)
  assert.equal(preview.body.preview.items.length, 3)
  assert.equal(backend.invoicePreviewBodies.at(-1).fileName, 'invoices-2026-11.xlsx')
  assert.equal(backend.invoiceBatches.length, 0, '试算不建批次')

  // 3. 工作区外的路径与不存在的文件都不读
  const outsideFile = fileURLToPath(new URL('./support/stub-backend.mjs', import.meta.url))
  const outside = await call(host, 'GET', `/rmb/workspace/invoices/import?file=${encodeURIComponent(outsideFile)}`)
  assert.equal(outside.status, 403)
  assert.equal(outside.body.code, 'file-outside-workspace')
  const missing = await call(host, 'GET', '/rmb/workspace/invoices/import?file=nope.xlsx')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'file-not-found')

  // 4. 导入第一次只拿服务端摘要：后端 proposalId 不出现，浏览器只拿句柄
  const first = await call(host, 'POST', '/rmb/workspace/invoices/import', {
    sessionId: 'session-page',
    file: 'invoices-2026-11.xlsx',
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.needConfirmation, true)
  assert.equal(typeof first.body.confirmation.confirmationId, 'string')
  assert.equal(first.body.confirmation.proposalId, undefined)
  assert.equal(first.body.confirmation.items.length, 3)
  assert.equal(backend.invoiceBatches.length, 0, '未确认前不落库')

  // 5. 带句柄重试才整批入库（同一文件、同一会话）
  const second = await call(host, 'POST', '/rmb/workspace/invoices/import', {
    sessionId: 'session-page',
    file: 'invoices-2026-11.xlsx',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.ok, true)
  assert.equal(second.body.batch.newCount, 3)
  assert.equal(second.body.batch.result, 'stored')
  assert.equal(backend.invoiceBatches.length, 1)

  // 6. 同一个句柄不能再用
  const replay = await call(host, 'POST', '/rmb/workspace/invoices/import', {
    sessionId: 'session-page',
    file: 'invoices-2026-11.xlsx',
    confirmationId: first.body.confirmation.confirmationId,
  })
  assert.equal(replay.status, 409)
  assert.equal(replay.body.code, 'confirmation-invalid')

  // 7. 换了会话的句柄对不上（确认绑定发起它的会话）
  const other = await call(host, 'POST', '/rmb/workspace/invoices/import', {
    sessionId: 'session-page',
    file: 'invoices-2026-11.xlsx',
  })
  const crossed = await call(host, 'POST', '/rmb/workspace/invoices/import', {
    sessionId: 'session-other',
    file: 'invoices-2026-11.xlsx',
    confirmationId: other.body.confirmation.confirmationId,
  })
  assert.equal(crossed.status, 409)
  assert.equal(crossed.body.code, 'confirmation-invalid')
})

test('发票导入：有异常行的试算如实回显，整批不被页面放行', async () => {
  backend.reset()
  const { host } = hostOf()
  writeFileSync(path.join(WORKSPACE_DIR, 'invoices-2026-11-mixed.xlsx'), Buffer.from('fake-xlsx-bytes'))

  const preview = await call(host, 'GET', '/rmb/workspace/invoices/import?file=invoices-2026-11-mixed.xlsx')
  assert.equal(preview.status, 200)
  assert.equal(preview.body.preview.errorCount, 1)
  assert.equal(preview.body.preview.newCount, 1)
  const bad = preview.body.preview.items.find((row) => row.kind === 'error')
  assert.ok(bad !== undefined, '异常行要带分类与原因')
  assert.match(bad.reason, /第4行/)
  assert.equal(backend.invoiceBatches.length, 0)

  // 解析失败（缺表头）：试算直接拒绝，不建批次（后端 400 保留为业务拒绝）
  writeFileSync(path.join(WORKSPACE_DIR, 'invoices-bad.xlsx'), Buffer.from('fake-xlsx-bytes'))
  const rejected = await call(host, 'GET', '/rmb/workspace/invoices/import?file=invoices-bad.xlsx')
  assert.equal(rejected.status, 400)
  assert.equal(rejected.body.code, 'business-rejected')
  assert.match(rejected.body.message, /无法读取/)
  assert.equal(backend.invoiceBatches.length, 0)
})
