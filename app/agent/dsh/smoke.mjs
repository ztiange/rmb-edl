#!/usr/bin/env node
/**
 * 助手通道冒烟：不经过模型，直接用令牌打助手服务端，验证「客户端能按契约读到事实」。
 * 只读检查：写侧需要确认开关与能力档位，不在冒烟里做，见 AgentWriteApiTest。
 *
 * 用法（先启动页面通道与助手通道，令牌在页面「助手接入」页签发）：
 *   RMB_AGENT_BASE=http://127.0.0.1:8082 RMB_AGENT_TOKEN=agt_... node smoke.mjs
 *
 * 退出码 0 表示读端点都按契约返回；非 0 时打印失败原因。
 */
import { createAgentClient } from './lib/api.mjs'

const client = createAgentClient()

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

async function main() {
  const me = await client.me('smoke:me')
  assert(me?.accountId, 'me.accountId 缺失')
  assert(Array.isArray(me.scopes) && me.scopes.includes('read'), 'me.scopes 应包含 read')

  const options = await client.options('smoke:options')
  assert(options?.employeeId, 'options.employeeId 缺失')
  assert(Array.isArray(options.costCenters), 'options.costCenters 应为数组')

  const list = await client.applications({ page: 0, size: 5 }, 'smoke:applications')
  assert(Array.isArray(list.items), 'applications.items 应为数组')
  assert(typeof list.hasMore === 'boolean', 'applications.hasMore 应为布尔')
  assert(!('total' in list), 'applications 不应假装返回 total')

  let detail = null
  if (list.items.length > 0) {
    detail = await client.application(list.items[0].id, 'smoke:application')
    assert(detail?.application, 'application.application 缺失')
    assert(typeof detail.application.amount === 'string', '金额应为十进制字符串')
    assert(detail.asOf, 'application.asOf 缺失')
  }

  // 统一任务清单：每条只有任务壳事实（taskId / taskType / status / sourceKind / target）
  const work = await client.work('smoke:work')
  assert(Array.isArray(work.items), 'work.items 应为数组')
  assert(work.asOf, 'work.asOf 缺失')
  for (const item of work.items) {
    assert(typeof item.taskId === 'number', 'work item 应带数字 taskId')
    assert(typeof item.taskType === 'string' && item.taskType.length > 0, 'work item 应带 taskType')
    assert(typeof item.status === 'string', 'work item 应带任务状态')
    assert(typeof item.sourceKind === 'string', 'work item 应带来源（case / process）')
    assert(!('actions' in item), '清单行不应带业务动作，动作在任务详情里')
  }

  // 任务详情：任务壳 + 指向的业务对象 + 详情，或明确的 blockedReason
  let taskDetail = null
  if (work.items.length > 0) {
    const detailOfTask = await client.task(work.items[0].taskId, 'smoke:task')
    assert(detailOfTask.asOf, 'task.asOf 缺失')
    assert(detailOfTask.task?.taskId === work.items[0].taskId, 'task.task.taskId 应与清单一致')
    assert(detailOfTask.blockedReason || detailOfTask.objectType,
      '任务详情要么给出业务对象，要么给出 blockedReason')
    taskDetail = {
      taskId: detailOfTask.task.taskId,
      objectType: detailOfTask.objectType ?? null,
      blockedReason: detailOfTask.blockedReason ?? null,
    }
  }

  // 有效匹配组：只读，空也在契约内
  const matches = await client.activeMatches('smoke:matches')
  assert(Array.isArray(matches.items), 'matches.items 应为数组')

  console.log(JSON.stringify({
    ok: true,
    base: client.base,
    me: { accountId: me.accountId, employeeId: me.employeeId, scopes: me.scopes, expiresAt: me.tokenExpiresAt },
    options: { employeeId: options.employeeId, costCenters: options.costCenters, singleLimit: options.singleLimit },
    applications: { count: list.items.length, hasMore: list.hasMore },
    work: {
      count: work.items.length,
      kinds: [...new Set(work.items.map((item) => item.taskType))],
      taskIds: work.items.map((item) => item.taskId),
    },
    taskDetail,
    detail: detail ? { id: detail.application.id, status: detail.application.status, amount: detail.application.amount } : null,
  }, null, 2))
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    code: error?.code ?? 'UNKNOWN',
    status: error?.status ?? null,
    message: String(error?.message ?? error),
  }, null, 2))
  process.exitCode = 1
})
