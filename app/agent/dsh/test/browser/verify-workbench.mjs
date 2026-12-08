#!/usr/bin/env node
/**
 * 真实组合验证：在跑着的 DSH 工作台上用 CDP 走一遍。
 *
 * 为什么要有它：构建通过、单测通过，都不能证明「页面里真的动了」。这个脚本只做观察与断言，
 * 不 mock 页面内部：点的是真实按钮，读的是真实 DOM，调的是页面同源的 `/rmb/workspace/*`。
 *
 * 用法：
 *   1. 起业务通道与工作台：`scripts/rmb-workspace.sh start`（助手通道需要 `RMB_AGENT_CONFIRM_IN_CHAT=true`
 *      才能在工作台里确认；否则落锤会被拒为 confirm-page-required）
 *   2. 起无头浏览器：chrome-headless-shell --remote-debugging-port=9333 --no-sandbox about:blank
 *   3. node test/browser/verify-workbench.mjs --url '<dsh web 打印的地址>' [--shots DIR] [--report FILE]
 *
 * 退出码 0 表示全部断言通过。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const args = parseArgs(process.argv.slice(2))
const cdp = args.cdp ?? 'http://127.0.0.1:9333'
const url = args.url
const shots = args.shots ?? '/tmp/rmb-ws-shots'
const report = args.report ?? null
if (typeof url !== 'string' || url === '') {
  process.stderr.write('缺少 --url（dsh web 打印的带 token 的地址）\n')
  process.exit(2)
}
mkdirSync(shots, { recursive: true })

const checks = []
const push = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail })
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}\n`)
}

const target = await (await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map()
const events = []
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(JSON.stringify(message.error)))
    else resolve(message.result)
  } else if (message.method === 'Runtime.exceptionThrown') {
    events.push(`EXCEPTION ${String(message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text).slice(0, 180)}`)
  } else if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
    events.push(`CONSOLE.${message.params.type.toUpperCase()} ${message.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 180)}`)
  }
})
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(`页面求值失败：${result.exceptionDetails.text}`)
  return result.result?.value
}
async function waitFor(expression, { timeout = 25000, interval = 400 } = {}) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return true
    await sleep(interval)
  }
  return false
}
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  const file = path.join(shots, `${name}.png`)
  writeFileSync(file, Buffer.from(data, 'base64'))
  return file
}
async function fill(selector, value) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return false
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
}

const snapshot = `(() => ({
  tasks: [...document.querySelectorAll('.rmb-task')].map((b) => b.innerText.replace(/\\n/g, '·')),
  panelTitle: document.querySelector('.rmb-panel-title')?.textContent ?? null,
  chatLabel: document.querySelector('.rmb-chat-mode')?.textContent ?? null,
  composers: document.querySelectorAll('[contenteditable="true"], textarea').length,
  cards: [...document.querySelectorAll('.rmb-card h3')].map((h) => h.textContent),
  loginCard: Boolean(document.querySelector('.rmb-login-card')),
}))()`

await send('Page.navigate', { url })
push('页面启动并渲染任务清单', await waitFor(`document.querySelectorAll('.rmb-task').length > 0`, { timeout: 30000 }))
// DSH 自己的首次运行向导会挡住主列；它不是工作台的 UI
for (let round = 0; round < 3; round += 1) {
  const dismissed = await evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => ['Continue', 'Configure later', 'Skip'].includes(x.innerText.trim()))
    if (!b) return false
    b.click()
    return true
  })()`)
  if (!dismissed) break
  await sleep(400)
}

let snap = await evaluate(snapshot)
push('工作台不需要额外登录（身份来自实例令牌）', snap.loginCard === false)
push('有可选任务', snap.tasks.length > 0, snap.tasks.slice(0, 4))
await shot('01-list')

// 选中第一条审批任务（没有审批任务就选第一条）
await evaluate(`(() => {
  const all = [...document.querySelectorAll('.rmb-task')]
  const target = all.find((b) => b.innerText.includes('审批')) ?? all[0]
  target?.click()
  return Boolean(target)
})()`)
await waitFor(`document.querySelector('.rmb-panel-title')?.textContent !== '工作概览'`)
await sleep(1500)
snap = await evaluate(snapshot)
push('选中后中央显示业务详情', (snap.panelTitle ?? '').length > 0 && snap.cards.length >= 2, { title: snap.panelTitle, cards: snap.cards })
push('全页只有一个可编辑 Composer', snap.composers === 1, snap.composers)
await shot('02-task')

// 详情事实来自后端（刷新一次详情，确认接口通）
const detailOk = await evaluate(`fetch('/rmb/workspace/tasks/' + (document.querySelector('.rmb-panel')?.dataset.taskId ?? '0'), { cache: 'no-store' })
  .then((r) => r.json()).then((b) => b.ok === true)`)
push('单条详情接口可用', detailOk === true)

// 审批任务：走「确认 → 服务端摘要 → 确认并执行」
const hasApprove = await evaluate(`[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '批准')`)
if (hasApprove) {
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '批准'); b?.click(); return true })()`)
  await sleep(600)
  await fill('.rmb-field textarea', '同意，按申请金额审批')
  await sleep(200)
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /确认批准/.test(x.innerText)); b?.click(); return true })()`)
  const summary = await waitFor(`Boolean(document.querySelector('.rmb-proposal'))`, { timeout: 15000 })
  push('落锤先给服务端生成的确认摘要（不直接执行）', summary === true,
    summary ? await evaluate(`document.querySelector('.rmb-proposal')?.innerText.replace(/\\n/g, ' | ').slice(0, 160)`) : null)
  await shot('03-confirm-summary')
  if (summary) {
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /确认并执行/.test(x.innerText)); b?.click(); return true })()`)
    const executed = await waitFor(`!document.querySelector('.rmb-proposal')`, { timeout: 20000 })
    push('确认后落锤执行、摘要收起', executed === true)
    await sleep(1500)
    await shot('04-after-confirm')
  }
} else {
  push('（本次没有可批准的审批任务，跳过确认链路）', true)
}

// 会话：在业务会话里问一句，等回复落地
const askable = await evaluate(`Boolean(document.querySelector('.rmb-chat-body [contenteditable="true"]'))`)
if (askable) {
  await evaluate(`document.querySelector('.rmb-chat-body [contenteditable="true"]').focus()`)
  for (const ch of '这条任务现在是什么状态？一句话。') {
    await send('Input.insertText', { text: ch })
    await sleep(8)
  }
  await sleep(200)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
  const replied = await waitFor(
    `(() => { const t = document.querySelector('.rmb-chat-body')?.innerText ?? ''; return t.includes('Completed') && t.length > 200 })()`,
    { timeout: 180000, interval: 2000 },
  )
  push('会话里能发出消息并收到回复', replied === true)
  await shot('05-chat')
} else {
  push('（没有可用会话，跳过对话链路）', true)
}

push('运行期间没有未捕获异常或 console.error', events.length === 0, events.slice(0, 4))

const failed = checks.filter((c) => !c.ok)
if (report !== null) writeFileSync(report, `${JSON.stringify({ url, checks, events }, null, 2)}\n`)
process.stdout.write(`\n${checks.length - failed.length}/${checks.length} 项通过；截图在 ${shots}\n`)
ws.close()
await fetch(`${cdp}/json/close/${target.id}`).catch(() => {})
process.exit(failed.length === 0 ? 0 : 1)

function parseArgs(argv) {
  const result = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) result[key] = true
    else {
      result[key] = value
      i += 1
    }
  }
  return result
}
