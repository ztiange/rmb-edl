/**
 * 在指定工作台完成「流水导入」：刷新 → 导航到流水导入 → 填工作区文件名 → 读取并试算
 * → 导入整批 → 确认导入 → 打印回执。
 *
 * 文件必须是该账号工作区里的文件名（宿主只允许读工作区内文件，绝对路径会被 403）。
 * 确认按钮由脚本点击，只用于本轮复跑演练；正式流程里「确认并执行」应由人点。
 *
 * 用法：node import-statement.mjs <端口> <工作区内文件名>
 *       例：node import-statement.mjs 5801 放款4000.xlsx
 */
import { connect, sleep } from './_cdp.mjs'

const [port, file] = process.argv.slice(2)
if (!port || !file) {
  console.error('用法：node import-statement.mjs <端口> <工作区内文件名>')
  process.exit(1)
}

const { ev, waitFor, close } = await connect(port)
await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '刷新'); if (b) b.click(); return Boolean(b) })()`)
await sleep(1200)
const nav = await ev(`(() => {
  const item = [...document.querySelectorAll('.rmb-nav-item, button')].find((x) => x.innerText.trim() === '流水导入')
  if (!item) return false
  item.click()
  return true
})()`)
if (!nav) throw new Error('没有找到「流水导入」入口')
await waitFor(`Boolean(document.querySelector('input[placeholder^="例如：银行流水"]'))`, 15000, 'import-form')

const set = await ev(`(() => {
  const input = document.querySelector('input[placeholder^="例如：银行流水"]')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  setter.call(input, ${JSON.stringify(file)})
  input.dispatchEvent(new Event('input', { bubbles: true }))
  return input.value
})()`)
console.log('文件：', set)
await sleep(400)
await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '读取并试算' && !x.disabled); if (b) b.click(); return Boolean(b) })()`)
await waitFor(`Boolean(document.querySelector('.rmb-card')) || Boolean(document.querySelector('.rmb-banner[data-tone="error"]'))`, 30000, 'preview')
console.log('试算：', await ev(`({
  error: document.querySelector('.rmb-banner[data-tone="error"]')?.innerText.replace(/\\n+/g, ' | ') ?? null,
  card: document.querySelector('.rmb-card')?.innerText.replace(/\\n+/g, ' | ') ?? null,
})`))

await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '导入整批' && !x.disabled); if (b) b.click(); return Boolean(b) })()`)
await waitFor(`Boolean(document.querySelector('.rmb-confirm'))`, 30000, 'summary')
console.log('摘要：', await ev(`document.querySelector('.rmb-confirm')?.innerText.replace(/\\n+/g, ' | ')`))
await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === '确认导入' && !x.disabled); if (b) b.click(); return Boolean(b) })()`)
await waitFor(`[...document.querySelectorAll('.rmb-muted')].some((p) => /批次 #\\d+ 已受理/.test(p.innerText))`, 30000, 'receipt').catch(() => null)
console.log('回执：', await ev(`[...document.querySelectorAll('.rmb-muted')].map((p) => p.innerText).find((t) => /批次 #\\d+ 已受理/.test(t)) ?? '(未捕获到回执，看页面)'`))
close()
