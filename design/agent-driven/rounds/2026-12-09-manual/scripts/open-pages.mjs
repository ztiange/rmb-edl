/**
 * 打开/重开两个工作台的入口标签页。
 * 地址只从 state/urls.txt 读取，不打印 —— URL 里的 token 是进程凭据。
 *
 * 用法：node open-pages.mjs        （两个都开）
 *       node open-pages.mjs E1001
 */
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { CDP } from './_cdp.mjs'

const state = process.env.RMB_WS_STATE ?? '/tmp/rmb-run-a236a7-rmb-edl/workspace'
const only = process.argv[2]
const rows = readFileSync(`${state}/urls.txt`, 'utf8')
  .trim()
  .split('\n')
  .map((line) => {
    const [account, port, url] = line.split('\t')
    return { account, port, url }
  })
  .filter((r) => !only || r.account === only)

if (!rows.length) {
  console.error('urls.txt 没有可用入口，先跑 scripts/rmb-workspace.sh start')
  process.exit(1)
}

let tabs = null
try {
  tabs = await (await fetch(`${CDP}/json/list`)).json()
} catch {
  // 调试 Chrome 不在：退回系统默认浏览器直接打开
  for (const { account, url } of rows) {
    execFileSync('open', [url])
    console.log(`${account}：已在默认浏览器打开（无标签页复用）`)
  }
  process.exit(0)
}

for (const { account, port, url } of rows) {
  const existing = tabs.find((t) => t.type === 'page' && t.url.includes(`127.0.0.1:${port}`))
  if (existing) {
    const ws = new WebSocket(existing.webSocketDebuggerUrl)
    let id = 0
    const pending = new Map()
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data)
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m.result)
        pending.delete(m.id)
      }
    })
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true })
      ws.addEventListener('error', rej, { once: true })
    })
    const send = (method, params) =>
      new Promise((resolve) => {
        const i = ++id
        pending.set(i, resolve)
        ws.send(JSON.stringify({ id: i, method, params }))
      })
    await send('Page.navigate', { url })
    ws.close()
    console.log(`${account}：已复用现有标签页重开（端口 ${port}）`)
  } else {
    const created = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json()
    if (created.type !== 'page') {
      console.error(`${account}：新开标签页失败：${JSON.stringify(created).slice(0, 200)}`)
      process.exitCode = 1
    } else {
      console.log(`${account}：已新开标签页（端口 ${port}）`)
    }
  }
}
