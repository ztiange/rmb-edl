/**
 * 查看某个工作台当前的业务状态：任务清单、当前面板、可见按钮、横幅。
 * 不打印 URL（里面的 token 是进程凭据）。
 *
 * 用法：node state.mjs [端口]    默认 5810（张三）；李四是 5801
 */
import { connect, sleep } from './_cdp.mjs'

const port = process.argv[2] ?? '5810'
const { ev, close } = await connect(port)
// 侧栏可能被收起（布局状态持久化），收起时读不到导航
await ev(`(() => { const b = document.querySelector('.rmb-rail-btn'); if (b) b.click(); return Boolean(b) })()`)
await sleep(400)
await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '刷新'); if (b) b.click(); return Boolean(b) })()`)
await sleep(1500)
const state = await ev(`({
  page: location.origin + location.pathname,
  tasks: [...document.querySelectorAll('.rmb-task')].map((x) => x.innerText.replace(/\\n+/g, ' | ')),
  nav: [...document.querySelectorAll('.rmb-nav-item')].map((x) => x.innerText.trim()),
  panelTitle: document.querySelector('.rmb-panel-title')?.innerText ?? null,
  panel: document.querySelector('.rmb-panel-body')?.innerText.replace(/\\n+/g, ' | ').slice(0, 1600) ?? null,
  banners: [...document.querySelectorAll('.rmb-banner')].map((x) => x.innerText.replace(/\\n+/g, ' | ')),
  buttons: [...document.querySelectorAll('.rmb-panel button, .rmb-action-row button')]
    .filter((x) => x.offsetParent)
    .map((x) => (x.disabled ? '[禁用] ' : '') + x.innerText.trim()),
})`)
console.log(JSON.stringify(state, null, 2))
close()
