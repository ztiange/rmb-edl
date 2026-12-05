// 管理页链接按钮冒烟：员工 / 职责 / 角色 / 账号四页的行内操作已从裸 <a> 改为链接按钮，
// 这里以 admin 真实登录逐页打开，确认按钮渲染、可点、弹层能打开，且无控制台错误。
// admin 首登必须改密（REV-AC-10 与 AdminBootstrapTest），故首次运行按启动日志里的初始密码完成改密，
// 之后复用 600 权限的口令文件；只读为主，打开弹层后一律取消，不落任何业务写操作。
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const PLAYWRIGHT = process.env.PLAYWRIGHT_PATH || '/Users/zhangtiange/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT);
const BASE = 'http://localhost:8081';
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'evidence', 'shots');
const RESULTS = path.join(OUT, '..', 'smoke-links.json');
const WEB_LOG = '/tmp/rmb-run/web.log';
// admin 首登改密后的开发走查口令：只写 600 文件，不打印
const ADMIN_ENV = '/tmp/rmb-run/admin-smoke.env';
const ADMIN_PASSWORD = 'Admindev1';

const errors = [];
const httpProblems = [];
const results = [];
const flush = () => fs.writeFile(RESULTS, `${JSON.stringify({ results, errors, httpProblems }, null, 2)}\n`);

// 预期异常：登录页探测 /api/auth/me 必然 401；admin 无员工流程身份，落地页 /api/tasks 403（REV-AC-10）
const expectedHttp = (p) =>
  (p.status === 401 && p.url.endsWith('/api/auth/me')) ||
  (p.status === 403 && p.url.endsWith('/api/tasks'));

// antd 会在两个汉字间插入空格（「维护」→「维 护」），按字符间允许空白匹配
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const textRe = (text) => new RegExp(escapeRe(text).split('').join('\\s*'));

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on('console', (msg) => {
  // 资源加载失败由 response 钩子按 URL/状态归类，避免重复且无法定位来源
  if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) {
    errors.push(msg.text().slice(0, 300));
  }
});
page.on('pageerror', (err) => errors.push(String(err).slice(0, 300)));
page.on('response', (res) => {
  if (res.status() >= 400) httpProblems.push({ url: res.url(), status: res.status() });
});

async function settle(ms = 500) {
  await page.waitForTimeout(ms);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
}

async function readSavedPassword() {
  try {
    const text = await fs.readFile(ADMIN_ENV, 'utf8');
    const match = text.match(/^RMB_SMOKE_ADMIN_PASSWORD=(.+)$/m);
    return match ? match[1].trim() : null;
  } catch {
    return null; // 首次运行尚无口令文件
  }
}

async function readInitialPassword() {
  const log = await fs.readFile(WEB_LOG, 'utf8');
  const matches = [...log.matchAll(/admin 初始密码（仅本次打印，登录后须修改）：(\S+)/g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

// 用真实登录表单建立会话；成功返回 true，密码错误留在 /login 并返回 false
async function formLogin(password) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await settle(300);
  await page.locator('input[placeholder="账号"]').fill('admin');
  await page.locator('input[placeholder="密码"]').fill(password);
  await page.locator('button:visible', { hasText: textRe('登录') }).first().click();
  await settle(1200);
  return !new URL(page.url()).pathname.startsWith('/login');
}

// 1. admin 登录：优先复用已改密口令；失效则回退到启动日志里的初始密码
let password = await readSavedPassword();
if (password && !(await formLogin(password))) {
  password = null;
}
if (!password) {
  password = await readInitialPassword();
  if (!password || !(await formLogin(password))) throw new Error('admin 初始密码登录失败');
}
// 首登必须改密（AdminBootstrapTest 约束）；改完写入口令文件供后续运行复用
if (new URL(page.url()).pathname === '/change-password') {
  await page.locator('input#oldPassword').fill(password);
  await page.locator('input#newPassword').fill(ADMIN_PASSWORD);
  await page.locator('input#confirm').fill(ADMIN_PASSWORD);
  await page.locator('button:visible', { hasText: textRe('修改密码') }).first().click();
  await page.waitForURL((url) => url.pathname !== '/change-password', { timeout: 15000 });
  await fs.writeFile(ADMIN_ENV, `RMB_SMOKE_ADMIN_PASSWORD=${ADMIN_PASSWORD}\n`, { mode: 0o600 });
  await settle();
}
if (new URL(page.url()).pathname.startsWith('/login')) throw new Error('admin 登录未完成');

// 2. 菜单项必须是真实链接：在职责页点菜单跳到员工页
await page.goto(`${BASE}/organization/duties`, { waitUntil: 'domcontentloaded' });
await settle();
const menuLink = page.locator('aside a[href="/organization/employees"]');
const menuLinkCount = await menuLink.count();
if (menuLinkCount > 0) {
  await menuLink.first().click();
  const navigated = await page.waitForURL((url) => url.pathname === '/organization/employees', { timeout: 8000 })
    .then(() => true).catch(() => false);
  results.push({ page: '菜单', menuLinkCount, navigated });
} else {
  results.push({ page: '菜单', menuLinkCount, navigated: false });
}
await flush();

// 3. 逐页检查行内操作是按钮（链接按钮）且不是裸 <a>
const cases = [
  { path: '/organization/employees', name: '员工管理', action: '维护', layer: '.ant-modal-wrap:visible', shot: 'smoke-employees' },
  { path: '/organization/duties', name: '流程职责配置', action: '换派', layer: '.ant-modal-wrap:visible', shot: 'smoke-duties' },
  { path: '/accessctl/roles', name: '角色与授权', action: '撤销', layer: '.ant-popover:visible', shot: 'smoke-roles', selectFirstRole: true },
  { path: '/accessctl/accounts', name: '账号管理', action: '重置临时密码', layer: '.ant-modal-wrap:visible', shot: 'smoke-accounts' },
];

for (const item of cases) {
  const entry = { page: item.name, action: item.action };
  try {
    await page.goto(`${BASE}${item.path}`, { waitUntil: 'domcontentloaded' });
    await settle(800);
    if (item.selectFirstRole) {
      // 角色页默认未选中角色：先点左列第一个角色，授权矩阵才渲染出「撤销」
      const firstRole = page.locator('div[style*="cursor: pointer"]').first();
      if (await firstRole.count()) {
        await firstRole.click();
        await settle(800);
      }
    }
    const forbidden = page.locator('.ant-alert-error', { hasText: textRe('无此操作权限') });
    entry.forbidden = await forbidden.count();
    entry.asButton = await page.locator('button:visible', { hasText: textRe(item.action) }).count();
    entry.asAnchor = await page.locator('a:visible', { hasText: textRe(item.action) }).count();
    entry.ok = entry.asButton > 0 && entry.asAnchor === 0 && entry.forbidden === 0;
    await page.screenshot({ path: path.join(OUT, `${item.shot}.png`), fullPage: true });
    if (entry.asButton > 0) {
      await page.locator('button:visible', { hasText: textRe(item.action) }).first().click();
      const layer = page.locator(item.layer).first();
      entry.layerOpened = await layer.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
      await page.keyboard.press('Escape').catch(() => {});
      await settle(300);
    }
  } catch (error) {
    entry.error = String(error).slice(0, 300);
  }
  results.push(entry);
  await flush();
  console.log(JSON.stringify(entry));
}

// 4. 键盘可达性：行内操作按钮可聚焦
await page.goto(`${BASE}/organization/employees`, { waitUntil: 'domcontentloaded' });
await settle(800);
const focusTarget = page.locator('button:visible', { hasText: textRe('维护') }).first();
const keyboardFocus = (await focusTarget.count()) > 0
  ? await focusTarget.evaluate((el) => {
      el.focus();
      return document.activeElement === el;
    }).catch(() => false)
  : null;
results.push({ page: '员工管理', keyboardFocus });
await flush();

const unexpectedHttp = httpProblems.filter((p) => !expectedHttp(p));
console.log('console errors:', errors.length ? errors : '无');
console.log('unexpected http:', unexpectedHttp.length ? unexpectedHttp : '无');
await flush();
await browser.close();
const failed = results.some((r) => r.ok === false || r.layerOpened === false || r.keyboardFocus === false);
process.exit(failed || errors.length > 0 || unexpectedHttp.length > 0 ? 1 : 0);
