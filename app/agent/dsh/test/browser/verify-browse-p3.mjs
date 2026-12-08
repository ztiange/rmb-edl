#!/usr/bin/env node
/**
 * 浏览协作 P3（实体引用提问）与工具结果旁入口的真实组合验证。
 *
 * 用法：
 *   1. 起业务通道与工作台：`scripts/rmb-workspace.sh start`
 *   2. 起无头浏览器：chrome-headless-shell --remote-debugging-port=9333 --no-sandbox about:blank
 *   3. node test/browser/verify-browse-p3.mjs --url '<dsh web 打印的地址>' [--cdp URL] [--shots DIR] [--report FILE]
 *
 * 入口地址带登录 token：从 `$RMB_WS_STATE/urls.txt` 或工作台启动输出里取，只交给浏览器，不要打印或入库。
 * 账号需要有备用金申请权限（E1001；E1002 会如实显示后端的「无此操作权限」，不适合跑本脚本）。
 * 断言覆盖：列表/详情读取、引用选择、host 生成正文、发送后回执、工具结果卡片与「在工作台打开」入口、
 * 以及引用提问前后业务状态不变。退出码 0 表示全部断言通过。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const args = parseArgs(process.argv.slice(2))
const cdp = args.cdp ?? 'http://127.0.0.1:9333'
const url = args.url
const shots = args.shots ?? '/tmp/rmb-browse-p3-shots'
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
async function clickByText(selector, text) {
  return evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.innerText.trim().includes(${JSON.stringify(text)}))
    if (!el) return false
    el.click()
    return true
  })()`)
}

await send('Page.navigate', { url })
push('页面启动并渲染导航', await waitFor(`document.querySelectorAll('.rmb-nav-item').length > 0`, { timeout: 30000 }))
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
await shot('01-home')

const navOk = await clickByText('.rmb-nav-item', '备用金申请')
push('导航可点开「备用金申请」', navOk)
push('浏览页出现', await waitFor(`Boolean(document.querySelector('.rmb-browse-head')) || Boolean(document.querySelector('.rmb-banner'))`, { timeout: 15000 }))
await sleep(1200)
await shot('02-browse')

const listInfo = await evaluate(`(() => ({
  rows: document.querySelectorAll('.rmb-list-row').length,
  banner: document.querySelector('.rmb-banner')?.innerText ?? null,
  empty: document.body.innerText.includes('本人名下暂无备用金申请'),
  first: document.querySelector('.rmb-list-row')?.innerText.replace(/\\n/g, ' | ') ?? null,
}))()`)
push('列表来自后端（有行或明确空态）', listInfo.rows > 0 || listInfo.empty === true, listInfo)

const before = await evaluate(`fetch('/rmb/workspace/applications?page=0&size=20', { cache: 'no-store' })
  .then((r) => r.json()).then((b) => b.ok ? b.items.map((x) => [x.id, x.status]) : null).catch(() => null)`)
push('列表接口可用（页面同源）', Array.isArray(before), Array.isArray(before) ? `${before.length} 条` : null)

if (listInfo.rows === 0) {
  push('（没有可浏览的申请，跳过详情与引用链路）', true)
} else {
  await evaluate(`document.querySelector('.rmb-list-row .rmb-list-open')?.click()`)
  push('点列表行打开详情', await waitFor(`Boolean(document.querySelector('.rmb-detail-head'))`, { timeout: 12000 }))
  await sleep(800)
  await shot('03-detail')
  const detail = await evaluate(`(() => ({
    head: document.querySelector('.rmb-detail-head')?.innerText.replace(/\\n/g, ' | ') ?? null,
    body: document.querySelector('.rmb-panel')?.innerText.slice(0, 240) ?? null,
    toggle: document.querySelector('.rmb-detail-head .rmb-ref-toggle')?.innerText.trim() ?? null,
  }))()`)
  push('详情显示申请编号与只读说明', (detail.head ?? '').includes('申请 #') && (detail.body ?? '').includes('只读'), detail.head)
  push('详情有「就此提问」入口', detail.toggle === '就此提问', detail.toggle)

  await evaluate(`document.querySelector('.rmb-detail-head .rmb-ref-toggle')?.click()`)
  push('选中后出现引用栏与一枚勾选', await waitFor(`document.querySelectorAll('.rmb-ref-chip').length === 1 && Boolean(document.querySelector('.rmb-refs'))`, { timeout: 5000 }))
  await shot('04-reference')
  const chip = await evaluate(`document.querySelector('.rmb-ref-chip')?.innerText.replace(/\\n/g, ' ') ?? null`)
  push('引用标签含用途与金额', typeof chip === 'string' && chip.includes('·'), chip)

  await fill('.rmb-ref-question', '这几笔申请现在各是什么状态？')
  await sleep(200)
  const sendOk = await clickByText('.rmb-refs button', '发送问题')
  push('可发送引用问题', sendOk)
  const sent = await waitFor(`document.body.innerText.includes('已发出：引用')`, { timeout: 25000 })
  push('发送后出现已发出回执', sent)
  await shot('05-sent')
  const afterSend = await evaluate(`(() => ({
    refs: document.querySelectorAll('.rmb-ref-chip').length,
    chat: document.querySelector('.rmb-chat-body')?.innerText ?? '',
    note: [...document.querySelectorAll('.rmb-muted')].map((x) => x.innerText).find((t) => t.includes('已发出')) ?? null,
    error: document.querySelector('.rmb-error')?.innerText ?? null,
  }))()`)
  push('引用栏收起（引用随消息发出）', afterSend.refs === 0, afterSend.note)
  push('会话正文含 host 生成的引用提问', afterSend.chat.includes('员工的问题') && afterSend.chat.includes('引用'), afterSend.chat.slice(0, 120))
  if (afterSend.error) push('发送未报错', false, afterSend.error)

  const gotCard = await waitFor(`document.querySelectorAll('.rmb-tool-card').length > 0`, { timeout: 150000, interval: 2000 })
  push('助手回答时出现工具结果卡片', gotCard)
  if (gotCard) {
    await shot('06-toolcard')
    const cards = await evaluate(`[...document.querySelectorAll('.rmb-tool-card')].map((c) => c.querySelector('.rmb-tool-head')?.innerText.replace(/\\n/g, ' | '))`)
    push('结果卡片有可读标题', cards.some((text) => typeof text === 'string' && text.trim() !== ''), cards.slice(0, 4))
    const clicked = await evaluate(`(() => {
      const item = document.querySelector('.rmb-tool-item')
      if (item) { item.click(); return 'item' }
      const btn = [...document.querySelectorAll('.rmb-tool-card button')].find((b) => /在工作台打开/.test(b.innerText))
      if (btn) { btn.click(); return 'button' }
      return null
    })()`)
    push('结果旁入口可点击', clicked !== null, clicked)
    if (clicked !== null) {
      push('点击后工作台打开申请详情', await waitFor(`Boolean(document.querySelector('.rmb-detail-head'))`, { timeout: 12000 }))
      await sleep(600)
      await shot('07-tool-open')
    }
  }

  const after = await evaluate(`fetch('/rmb/workspace/applications?page=0&size=20', { cache: 'no-store' })
    .then((r) => r.json()).then((b) => b.ok ? b.items.map((x) => [x.id, x.status]) : null).catch(() => null)`)
  push('引用提问前后申请状态未变（零业务写入）', JSON.stringify(before) === JSON.stringify(after), { before: before?.length, after: after?.length })
}

push('运行期间没有未捕获异常或 console.error', events.length === 0, events.slice(0, 5))

const failed = checks.filter((c) => !c.ok)
if (report !== null) writeFileSync(report, `${JSON.stringify({ checks, events }, null, 2)}\n`)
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
