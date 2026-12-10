/** 本机调试 Chrome（127.0.0.1:9333）的 CDP 小工具，供本轮手工测试脚本复用。 */
export const CDP = 'http://127.0.0.1:9333'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function connect(port) {
  const tabs = await (await fetch(`${CDP}/json/list`)).json()
  const page = tabs.find((t) => t.type === 'page' && t.url.includes(`127.0.0.1:${port}`))
  if (!page) throw new Error(`没找到 ${port} 的标签页，先运行 scripts/open-pages.mjs`)
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id
      pending.set(i, { resolve, reject })
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)
    }
  })
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true })
    ws.addEventListener('error', rej, { once: true })
  })
  await send('Runtime.enable')

  const ev = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails))
    return res.result?.value
  }
  const waitFor = async (expr, timeout, label) => {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      if (await ev(expr)) return true
      await sleep(500)
    }
    throw new Error('timeout ' + label)
  }
  const clickText = (text, scope = 'button') =>
    ev(`(() => {
      const b = [...document.querySelectorAll(${JSON.stringify(scope)})].find((x) => x.innerText.trim() === ${JSON.stringify(text)} && !x.disabled)
      if (!b) return false
      b.click()
      return true
    })()`)
  return { ev, waitFor, clickText, close: () => ws.close() }
}
