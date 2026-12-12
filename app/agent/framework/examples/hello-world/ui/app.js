// Hello World 的壳：建会话 → 让助手调一次工具 → 把 navigate 指定的面画出来。
//
// 全部代码不到一百行，因为这一面没有草稿、没有确认、没有落锤。
// 它只做壳该做的事：不写业务，也不猜形状 —— 面 id、工具名、要显示的那句话，全部来自后端。

const API = '/agentic'
const DEV = '/dev'

const state = { sessionId: null, toolPrefix: 'greet', surfaceId: null, opened: 0 }

const $ = (id) => document.getElementById(id)

async function request(url, init = {}) {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

const api = (path, init) => request(API + path, init)

function log(line) {
  const item = document.createElement('li')
  item.textContent = line
  $('log').prepend(item)
  while ($('log').children.length > 6) $('log').lastElementChild.remove()
}

// 工具名由登记派生：<前缀>_ui_<面 id 把 . - 换成 _>。壳不自己拼面 id，从 /surfaces 读。
function toolName() {
  return `${state.toolPrefix}_ui_${String(state.surfaceId ?? '').replace(/[.-]/g, '_')}`
}

async function boot() {
  const { body: status } = await api('/status')
  if (status?.ok !== true) {
    $('status').textContent = '握手失败'
    return
  }
  state.toolPrefix = status.toolPrefix
  $('status').textContent = `协议 v${status.protocolVersion} · ${status.identity?.displayName ?? status.identity?.accountId ?? '未署名'}`

  const { body: surfaces } = await api('/surfaces')
  state.surfaceId = surfaces?.surfaces?.[0]?.id ?? null
  $('tool-name').textContent = toolName()

  // 会话必须有任务身份：框架的绑定键是 命名空间 + 账号 + 任务。这里只有那一条假任务。
  const { body: tasks } = await api('/tasks')
  const task = tasks?.items?.[0]
  if (task === undefined) {
    $('status').textContent = '没有任务可挂'
    return
  }
  const { body: selected } = await api('/select', { method: 'POST', body: { taskId: task.id } })
  state.sessionId = selected?.sessionId ?? null
  log(`会话 ${state.sessionId} 已建立在任务 ${task.id}`)

  $('say').disabled = false
  connectEvents()
}

function connectEvents() {
  const source = new EventSource(API + '/events')
  source.onopen = () => log('事件流已连（SSE）')
  source.onmessage = (message) => {
    const event = JSON.parse(message.data)
    if (event.kind === 'navigate') open(event)
  }
  source.onerror = () => log('事件流断开，浏览器会自动重连')
}

// 壳的全部「界面能力」就在这个函数里：拿到事件 → 画出来 → 回执。
function open(event) {
  const target = event.target ?? {}
  const message = target.params?.message ?? '（这一面没有带内容）'
  state.opened += 1

  const stage = $('stage')
  stage.className = 'stage open'
  $('stage-text').textContent = message
  $('stage-sub').textContent = `${event.surface} · ${target.kind}/${target.view ?? '—'} · 第 ${state.opened} 次打开`
  log(`navigate ${event.surface} → 已画出 ${message}`)

  // 回执：告诉框架「这个面真的到了人眼前」。没回执的导航不算完成。
  void api('/navigate/ack', { method: 'POST', body: { commandId: event.commandId, status: 'applied' } })
}

$('say').addEventListener('click', async () => {
  if (state.sessionId === null) return
  $('say').disabled = true
  $('say-note').textContent = '正在等助手调工具…'
  // 真实宿主里这一跳是模型自己决定调这个工具；示例里用按钮代替，参数为零。
  const { body } = await request(DEV + '/tool', {
    method: 'POST',
    body: { name: toolName(), args: {}, sessionId: state.sessionId },
  })
  const result = body?.result
  $('say-note').textContent = result?.status === 'ok' ? `工具已执行：${result.data?.surface ?? ''}` : `调用失败：${result?.message ?? '未知错误'}`
  $('say').disabled = false
})

void boot()
