// 页面通道 driver 公共件：Playwright 启动、双角色 context、动作计数、证据记录。
// 约定：所有写操作都通过界面点击完成，不绕过界面直接调写接口；读回用同源 GET。
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    'playwright',
    '/Users/zhangtiange/node_modules/playwright',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      // 继续尝试下一个位置
    }
  }
  throw new Error('找不到 playwright：请设置 PLAYWRIGHT_PATH');
}

export const BASE = process.env.RMB_WEB_BASE ?? 'http://localhost:8081';
export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const EVIDENCE = path.join(ROOT, 'evidence');
export const SHOTS = path.join(EVIDENCE, 'shots');

export async function launchBrowser() {
  const { chromium } = loadPlaywright();
  return chromium.launch({ headless: true });
}

export async function newActor(browser, { accountId, name }) {
  const context = await browser.newContext({
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const log = { consoleErrors: [], pageErrors: [], badResponses: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      log.consoleErrors.push(msg.text().slice(0, 400));
    }
  });
  page.on('pageerror', (err) => log.pageErrors.push(String(err).slice(0, 400)));
  page.on('response', async (res) => {
    if (res.status() < 400) {
      return;
    }
    let body = '';
    try {
      body = (await res.text()).slice(0, 600);
    } catch {
      body = '<unreadable>';
    }
    log.badResponses.push({
      status: res.status(),
      method: res.request().method(),
      url: res.url().replace(BASE, ''),
      body,
    });
  });
  return { context, page, log, accountId, name, base: BASE };
}

// 开发免密登录：走界面的「开发快捷登录」按钮，和真实用户路径一致
export async function devLogin(actor) {
  const { page, base, name } = actor;
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('button:visible', { hasText: textRe(name) }).first().waitFor({ timeout: 15000 });
  await page.locator('button:visible', { hasText: textRe(name) }).first().click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15000 });
  await settle(page);
}

export async function settle(page, ms = 300) {
  await page.waitForTimeout(ms);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
}

// ---------- 选择器小工具（antd v5） ----------

// antd 会在两字中文按钮中间插入真实空格（"批准" → "批 准"），选择器与文本断言都要容忍
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const textRe = (text) => new RegExp(escapeRe(text).split('').join('\\s*'));
export const squash = (text) => String(text).replace(/\s+/g, '');

export const btn = (page, text, { exact = false } = {}) =>
  exact
    ? page.getByRole('button', { name: new RegExp(`^\\s*${textRe(text).source}\\s*$`) })
    : page.locator('button:visible', { hasText: textRe(text) });

// 行内操作可能是链接按钮（Button type="link"）或锚点，两者都匹配
export const link = (page, text) =>
  page.locator('a:visible, button:visible', { hasText: textRe(text) });

export const modal = (page) => page.locator('.ant-modal-wrap:visible').last();

export const modalBtn = (page, text) =>
  page
    .locator('.ant-modal-wrap:visible .ant-modal-footer button:visible', { hasText: textRe(text) })
    .last();

export const confirmBtn = (page, text) =>
  page.locator('.ant-modal-confirm-btns button:visible', { hasText: textRe(text) }).last();

export const popBtn = (page, text) =>
  page.locator('.ant-popover:visible button:visible', { hasText: textRe(text) }).last();

// 待办详情：桌面端内嵌右侧工作台，窄屏或整单查看仍用 ant-drawer；取最后出现的可见容器
export const drawer = (page) =>
  page.locator('.detail-panel:visible, .ant-drawer-content:visible').last();

export const field = (page, label) =>
  page
    .locator('.ant-form-item:visible')
    .filter({ has: page.locator('.ant-form-item-label', { hasText: textRe(label) }) })
    .last();

// 待办清单一行一个任务，按任务类型标签定位行；点击行在右侧打开工作台
export const taskRow = (page, typeLabel) =>
  page
    .locator('.ant-table-row:visible')
    .filter({ hasText: typeLabel })
    .first();

export async function selectOption(page, fieldLocator, optionText) {
  await fieldLocator.locator('.ant-select').first().click();
  await page
    .locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: optionText })
    .first()
    .click();
}

export async function toastTexts(page) {
  return page.locator('.ant-message-notice:visible').allInnerTexts();
}

export async function apiGet(actor, url) {
  return actor.page.evaluate(async (target) => {
    const res = await fetch(target, { credentials: 'same-origin' });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text.slice(0, 600);
    }
    return { url: target, status: res.status, body };
  }, url);
}

// ---------- 步骤上下文：动作计数 + 判据 + 证据 ----------

export class StepContext {
  constructor({ actor, id, title, entry, needs }) {
    this.actor = actor;
    this.page = actor.page;
    this.id = id;
    this.title = title;
    this.entry = entry ?? null;
    this.needs = needs ?? [];
    this.startedAt = new Date().toISOString();
    this.actions = [];
    this.metrics = { clicks: 0, fills: 0, navigations: 0, selects: 0 };
    this.checks = [];
    this.api = [];
    this.screenshots = [];
    this.error = null;
  }

  note(action) {
    this.actions.push(action);
  }

  async click(locator, note) {
    this.metrics.clicks += 1;
    this.actions.push(`click:${note ?? locator}`);
    await locator.first().click();
    await settle(this.page, 200);
  }

  async fill(locator, value, note) {
    this.metrics.fills += 1;
    this.actions.push(`fill:${note ?? locator}=${value}`);
    await locator.first().fill(String(value));
  }

  async select(fieldLocator, optionText, note) {
    this.metrics.selects += 1;
    this.actions.push(`select:${note ?? optionText}=${optionText}`);
    await selectOption(this.page, fieldLocator, optionText);
    await settle(this.page, 200);
  }

  async goto(urlPath, note) {
    this.metrics.navigations += 1;
    this.actions.push(`goto:${note ?? urlPath}`);
    await this.page.goto(`${this.actor.base}${urlPath}`, { waitUntil: 'domcontentloaded' });
    await settle(this.page);
  }

  async openTask(typeLabel) {
    await this.goto('/', `待办（${typeLabel}）`);
    const row = taskRow(this.page, typeLabel);
    await row.waitFor({ timeout: 15000 });
    this.note(`待办行：${(await row.innerText()).replace(/\s+/g, ' ').slice(0, 160)}`);
    await this.click(row, `打开任务 ${typeLabel}`);
    await drawer(this.page).waitFor({ timeout: 15000 });
    await settle(this.page, 600);
  }

  async read(selector) {
    const locator = typeof selector === 'string' ? this.page.locator(selector) : selector;
    const count = await locator.count();
    if (count === 0) {
      return '';
    }
    return (await locator.first().innerText()).replace(/\s+/g, ' ').trim();
  }

  expect(label, actual, expected) {
    const list = Array.isArray(expected) ? expected : [expected];
    const haystack = squash(actual);
    const ok = list.every((item) => haystack.includes(squash(item)));
    this.checks.push({ label, expected: list, actual: String(actual).slice(0, 600), ok });
    return ok;
  }

  async expectToast(expected, { timeout = 6000 } = {}) {
    const list = Array.isArray(expected) ? expected : [expected];
    const deadline = Date.now() + timeout;
    let texts = [];
    while (Date.now() < deadline) {
      texts = await toastTexts(this.page);
      if (list.every((item) => squash(texts.join(' | ')).includes(squash(item)))) {
        break;
      }
      await this.page.waitForTimeout(200);
    }
    return this.expect('提示（toast）', texts.join(' | '), list);
  }

  async readApi(url) {
    const result = await apiGet(this.actor, url);
    this.api.push(result);
    return result;
  }

  async shot(name) {
    const file = path.join(SHOTS, `${this.id}-${name}.png`);
    await this.page.screenshot({ path: file, fullPage: true });
    this.screenshots.push(path.relative(EVIDENCE, file));
    return file;
  }

  toRecord() {
    return {
      id: this.id,
      title: this.title,
      actor: this.actor.accountId,
      entry: this.entry,
      needs: this.needs,
      startedAt: this.startedAt,
      endedAt: new Date().toISOString(),
      metrics: this.metrics,
      actions: this.actions,
      checks: this.checks,
      api: this.api,
      screenshots: this.screenshots,
      error: this.error,
      http: this.actor.log.badResponses.splice(0),
      consoleErrors: this.actor.log.consoleErrors.splice(0),
      pageErrors: this.actor.log.pageErrors.splice(0),
    };
  }
}

// ---------- 记录器 ----------

export class Recorder {
  constructor() {
    this.records = [];
    // 失败或跳过的步骤都会阻断依赖它的后续步骤
    this.blocked = new Set();
  }

  async prepare() {
    await fs.mkdir(SHOTS, { recursive: true });
    this.jsonl = await fs.open(path.join(EVIDENCE, 'run.jsonl'), 'w');
  }

  async run(id, meta, fn) {
    const needs = meta.needs ?? [];
    if (needs.some((need) => this.blocked.has(need))) {
      const skipped = {
        id,
        title: meta.title,
        actor: meta.actor?.accountId,
        entry: meta.entry ?? null,
        status: 'skip',
        reason: `依赖步骤未通过：${needs.filter((need) => this.blocked.has(need)).join(', ')}`,
      };
      this.blocked.add(id);
      this.records.push(skipped);
      await this.jsonl.write(`${JSON.stringify(skipped)}\n`);
      console.log(`- ${id} SKIP（${skipped.reason}）`);
      return;
    }
    const ctx = new StepContext({ actor: meta.actor, id, title: meta.title, entry: meta.entry, needs });
    try {
      await fn(ctx);
    } catch (err) {
      ctx.error = String(err?.stack ?? err).slice(0, 1200);
    }
    try {
      await ctx.shot('end');
    } catch {
      // 页面已关闭等情况忽略
    }
    const record = ctx.toRecord();
    const failedChecks = record.checks.filter((check) => !check.ok);
    record.status = record.error || failedChecks.length > 0 ? 'fail' : 'pass';
    if (record.status === 'fail') {
      this.blocked.add(id);
    }
    this.records.push(record);
    await this.jsonl.write(`${JSON.stringify(record)}\n`);
    const marks = record.checks.map((check) => (check.ok ? '✓' : '✗')).join('');
    console.log(
      `${record.status === 'pass' ? '✓' : '✗'} ${id} ${meta.title} [点击 ${record.metrics.clicks} / 输入 ${record.metrics.fills} / 跳转 ${record.metrics.navigations}] ${marks}`,
    );
    if (record.error) {
      console.log(`    error: ${record.error.split('\n')[0]}`);
    }
    for (const check of failedChecks) {
      console.log(`    ✗ ${check.label}：期望 ${JSON.stringify(check.expected)}，实际 ${check.actual}`);
    }
  }

  async finish() {
    await this.jsonl.close();
    const summary = {
      finishedAt: new Date().toISOString(),
      total: this.records.length,
      pass: this.records.filter((r) => r.status === 'pass').length,
      fail: this.records.filter((r) => r.status === 'fail').length,
      skip: this.records.filter((r) => r.status === 'skip').length,
      failedSteps: this.records.filter((r) => r.status === 'fail').map((r) => r.id),
      steps: this.records.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        clicks: r.metrics?.clicks ?? 0,
        fills: r.metrics?.fills ?? 0,
        navigations: r.metrics?.navigations ?? 0,
      })),
    };
    await fs.writeFile(path.join(EVIDENCE, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(
      `\n合计 ${summary.total}：通过 ${summary.pass}、失败 ${summary.fail}、跳过 ${summary.skip}`,
    );
    return summary;
  }
}
