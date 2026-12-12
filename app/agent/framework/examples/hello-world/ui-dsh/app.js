// 真会话壳：这里没有 /select、也没有 /dev/tool —— 会话由人在 DSH 对话里开，工具由模型自己决定调。
// 壳只做两件事：订阅 /agentic/events；把 navigate 指定的面画出来并回 ack。

const API = '/agentic'
const $ = (id) => document.getElementById(id)

async function request(url, init = {}) {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

function log(line) {
  const item = document.createElement('li')
  item.textContent = line
  $('log').prepend(item)
  while ($('log').children.length > 8) $('log').lastElementChild.remove()
}

async function boot() {
  const { body: status } = await request(API + '/status')
  $('status').textContent =
    status?.ok === true
      ? `协议 v${status.protocolVersion} · ${status.namespace} · ${status.surfaceCount} 个面`
      : '握手失败：/agentic 没挂上，或这一页没通过栅栏'

  const source = new EventSource(API + '/events')
  source.onopen = () => log('事件流已连（SSE）')
  source.onmessage = (message) => {
    const event = JSON.parse(message.data)
    if (event.kind === 'navigate') open(event)
  }
  source.onerror = () => log('事件流断开，浏览器会自动重连')
}

// 壳的全部「界面能力」：拿到事件 → 画出来 → 回执。
function open(event) {
  const target = event.target ?? {}
  const message = target.params?.message ?? '（这一面没有带内容）'

  $('stage').className = 'stage open'
  $('stage-text').textContent = message
  $('stage-sub').textContent = `${event.surface} · 会话 ${event.sessionId} · ${target.kind}/${target.view ?? '—'}`
  log(`navigate ${event.surface} ← 会话 ${event.sessionId} → 已画出 ${message}`)

  // 回执：告诉框架「这个面真的到了人眼前」。没回执的导航不算完成。
  void request(API + '/navigate/ack', { method: 'POST', body: { commandId: event.commandId, status: 'applied' } })
}

void boot()
