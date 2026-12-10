/**
 * 通过助手通道（8671）查看两个账号的待办与身份，替代手工点页面。
 * 令牌只从 token 文件第一行读取，不打印。
 *
 * 用法：node facts.mjs [E1001|E1002]    默认两个都看
 */
import { readFileSync } from 'node:fs'

const state = process.env.RMB_WS_STATE ?? '/tmp/rmb-run-a236a7-rmb-edl/workspace'
const only = process.argv[2]
const accounts = only ? [only] : ['E1001', 'E1002']
const token = (a) => readFileSync(`${state}/tokens/${a}.token`, 'utf8').split('\n')[0]
const api = async (account, path) => {
  const res = await fetch(`http://127.0.0.1:8671${path}`, {
    headers: { Authorization: `Bearer ${token(account)}` },
  })
  return { status: res.status, body: res.ok ? await res.json() : (await res.text()).slice(0, 300) }
}

for (const account of accounts) {
  const me = await api(account, '/api/agent/me')
  const work = await api(account, '/api/agent/work')
  console.log(`${account} me:`, me.status, typeof me.body === 'string' ? me.body : JSON.stringify(me.body))
  console.log(`${account} work:`, work.status, JSON.stringify(work.body, null, 2).slice(0, 4000))
}
