// 页面通道全流程 driver（2026-12-04 备用金轮）。
// 用法：node design/web-driven/rounds/2026-12-04-advance/driver/run.mjs
// 前置：空库 + scripts/rmb-agent-dev.sh up（8081 跑当前 UI 构建产物）。
// 判据与取值见 ../剧本.md 与 ../数据.md；本文件只写「怎么点」与「看什么」。
import path from 'node:path';
import {
  ROOT,
  launchBrowser,
  newActor,
  devLogin,
  settle,
  btn,
  link,
  modal,
  modalBtn,
  confirmBtn,
  popBtn,
  drawer,
  field,
  toastTexts,
  Recorder,
} from './lib.mjs';

const REPO = path.resolve(ROOT, '../../../..');
const FIXTURES = process.env.RMB_FIXTURES
  ?? path.join(REPO, 'design/agent-driven/rounds/2026-12-04-advance/fixtures');
const FIXTURE_3400 = path.join(FIXTURES, '放款错额3400.xlsx');
const FIXTURE_3500 = path.join(FIXTURES, '放款3500.xlsx');
const FIXTURE_REFUND = path.join(FIXTURES, '退款200.xlsx');

const PURPOSE = '12月赴北京出差备用金';
const COST_CENTER = 'CC-RD-PLATFORM';
const AMOUNT = '3500';
const COMMENT = '同意';

const ENTRIES = [
  { occurredAt: '2026-11-30', amount: '1200', scene: '北京出差-往返机票', expenseType: '交通费', paymentMethod: '备用金' },
  { occurredAt: '2026-11-30', amount: '1500', scene: '北京出差-住宿两晚', expenseType: '住宿费', paymentMethod: '备用金' },
  { occurredAt: '2026-12-01', amount: '600', scene: '北京出差-工作餐', expenseType: '餐饮费', paymentMethod: '备用金' },
];

const INVOICES = [
  { no: 'DEV-INV-0001', code: 'DEV-CODE-0001', issuedAt: '2026-11-30', amount: '1200' },
  { no: 'DEV-INV-0101', code: 'DEV-CODE-0101', issuedAt: '2026-11-30', amount: '1500' },
  { no: 'DEV-INV-0102', code: 'DEV-CODE-0102', issuedAt: '2026-12-01', amount: '600' },
];

const REJECTED_INVOICE = { no: 'DEV-INV-9999', code: 'DEV-CODE-9999', issuedAt: '2026-12-01', amount: '88' };

const browser = await launchBrowser();
const zs = await newActor(browser, { accountId: 'E1001', name: '张三' });
const ls = await newActor(browser, { accountId: 'E1002', name: '李四' });
const rec = new Recorder();
await rec.prepare();

let filingId = null;

async function login(c) {
  await c.goto('/login', '登录页');
  await c.click(btn(c.page, c.actor.name), `快捷登录 ${c.actor.name}`);
  await c.page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15000 });
  await settle(c.page, 600);
}

async function tasksOf(c) {
  const result = await c.readApi('/api/tasks');
  return result.body?.items ?? [];
}

async function taskDetail(c, taskType) {
  const items = await tasksOf(c);
  const item = items.find((task) => task.taskType === taskType);
  if (!item) {
    return null;
  }
  const detail = await c.readApi(`/api/tasks/${item.taskId}`);
  return { item, detail: detail.body };
}

async function importStatement(c, file, label) {
  await c.goto('/fundexecution/statement-import', '菜单：资金执行 → 流水导入');
  await c.note(`上传文件：${path.basename(file)}`);
  await c.page.locator('input[type=file]').first().setInputFiles(file);
  await settle(c.page, 1200);
  const previewText = await c.read('body');
  c.expect(`预览回显（${label}）`, previewText, ['98990078801700003226', '共 1 行', '可入库 1']);
  await c.shot(`preview-${label}`);
  await c.click(btn(c.page, '确认导入'), '确认导入');
  await c.expectToast('整批流水已入库');
  const batches = await c.readApi('/api/fundexecution/statements/batches');
  c.expect(`批次已入库（${label}）`, JSON.stringify(batches.body), ['"result":"stored"']);
}

async function openMatchDialog(c) {
  await c.openTask('资金匹配');
  const detailText = await c.read(drawer(c.page));
  c.expect('资金匹配详情', detailText, ['3,500.00', '核对流水']);
  await c.click(btn(drawer(c.page), '核对流水', { exact: true }), '核对流水');
  await modal(c.page).waitFor({ timeout: 10000 });
  await settle(c.page, 800);
  return modal(c.page);
}

async function registerEntry(c, entry) {
  await c.click(btn(c.page, '登记消费'), '登记消费');
  await modal(c.page).waitFor({ timeout: 8000 });
  await c.fill(field(c.page, '消费日期').locator('input[type=date]'), entry.occurredAt, '消费日期');
  await c.fill(field(c.page, '消费金额（CNY）').locator('.ant-input-number-input'), entry.amount, '消费金额');
  await c.fill(field(c.page, '消费场景').locator('input'), entry.scene, '消费场景');
  await c.fill(field(c.page, '费用类型').locator('input'), entry.expenseType, '费用类型');
  await c.fill(field(c.page, '支付方式').locator('input'), entry.paymentMethod, '支付方式');
  await c.click(modalBtn(c.page, '保存'), '保存消费');
  await settle(c.page, 800);
  const toasts = (await toastTexts(c.page)).join(' | ');
  const ok = c.expect(`消费登记成功（${entry.scene}）`, toasts, ['消费已登记']);
  if (!ok) {
    throw new Error(`登记消费未成功：${toasts}`);
  }
}

async function receiveInvoice(c, invoice) {
  await c.click(btn(c.page, '收票'), '收票');
  await modal(c.page).waitFor({ timeout: 8000 });
  await c.fill(field(c.page, '发票号码').locator('input'), invoice.no, '发票号码');
  await c.fill(field(c.page, '发票代码').locator('input'), invoice.code, '发票代码');
  await c.fill(field(c.page, '开票日期').locator('input[type=date]'), invoice.issuedAt, '开票日期');
  await c.fill(field(c.page, '票面金额').locator('.ant-input-number-input'), invoice.amount, '票面金额');
  const buyer = await field(c.page, '购买方名称').locator('input').inputValue();
  const taxNo = await field(c.page, '购买方纳税人识别号').locator('input').inputValue();
  c.expect('购买方预填公司登记', `${buyer}|${taxNo}`, ['示例公司', '91310000TEST']);
  await c.click(modalBtn(c.page, '收票并验真'), '收票并验真');
  await settle(c.page, 900);
  return (await toastTexts(c.page)).join(' | ');
}

async function addLine(c, entry, invoice) {
  await c.click(btn(c.page, '添加明细'), '添加明细');
  await modal(c.page).waitFor({ timeout: 8000 });
  await c.select(field(c.page, '消费'), entry.scene, '选择消费');
  await c.select(field(c.page, '票据'), invoice.no, '选择票据');
  await c.page.keyboard.press('Escape');
  await settle(c.page, 400);
  await c.click(modalBtn(c.page, '添加'), '添加');
  await settle(c.page, 500);
}

async function filingDetail(c) {
  const result = await c.readApi(`/api/reimbursement/advance-filings/${filingId}`);
  return result.body;
}

// ================= 幕 A · 申请（张三） =================

await rec.run('A1', { actor: zs, title: '张三登录并确认空待办', entry: '/login' }, async (c) => {
  await login(c);
  const body = await c.read('body');
  c.expect('待办空态', body, ['待办', '当前没有需要我处理的任务']);
  const tasks = await tasksOf(c);
  c.expect('清单为空', JSON.stringify(tasks), ['[]']);
  await c.shot('todo-empty');
});

await rec.run('A2', { actor: zs, title: '新建备用金申请草稿', entry: '菜单：备用金 → 申请', needs: ['A1'] }, async (c) => {
  await c.goto('/authorder/advance-applications', '菜单：备用金 → 申请');
  await c.click(btn(c.page, '新建备用金申请'), '新建备用金申请');
  await modal(c.page).waitFor({ timeout: 8000 });
  await settle(c.page, 600);
  const modalText = await c.read(modal(c.page));
  // 收款账户是只读 Input，值不在 innerText 里，须读 input 的 value
  const accountValue = await field(c.page, '收款账户').locator('input').inputValue();
  c.expect('弹层提示额度与收款账户', `${accountValue}\n${modalText}`, [
    '6222 0202 0000 1234',
    '10,000.00',
  ]);
  await c.fill(field(c.page, '公务事由').locator('textarea'), PURPOSE, '公务事由');
  await c.fill(field(c.page, '申请金额（CNY）').locator('.ant-input-number-input'), AMOUNT, '申请金额');
  await c.select(field(c.page, '费用归属'), COST_CENTER, '费用归属');
  await c.shot('create-modal');
  await c.click(modalBtn(c.page, '保存草稿'), '保存草稿');
  await c.expectToast('草稿已保存');
  const table = await c.read('.ant-table');
  c.expect('列表出现草稿行', table, [PURPOSE, '草稿', '3,500.00']);
  const api = await c.readApi('/api/authorder/advance-applications?page=0&size=10');
  c.expect('读回 status=draft', JSON.stringify(api.body), ['"status":"draft"']);
  await c.shot('draft-row');
});

await rec.run('A3', { actor: zs, title: '提交受理', entry: '申请列表行内', needs: ['A2'] }, async (c) => {
  await c.goto('/authorder/advance-applications', '菜单：备用金 → 申请');
  const row = c.page.locator('.ant-table-tbody tr:visible').filter({ hasText: PURPOSE }).first();
  await c.click(link(row, '提交受理'), '提交受理');
  await c.click(popBtn(c.page, '提交受理'), 'Popconfirm：提交受理');
  await c.expectToast('已提交受理');
  const api = await c.readApi('/api/authorder/advance-applications?page=0&size=10');
  c.expect('读回 status=pending', JSON.stringify(api.body), ['"status":"pending"']);
  await c.shot('submitted');
});

// ================= 幕 B · 审批（李四） =================

await rec.run('B1', { actor: ls, title: '李四登录并在待办打开备用金审批', entry: '待办', needs: ['A3'] }, async (c) => {
  await login(c);
  await c.openTask('备用金申请审批');
  const text = await c.read(drawer(c.page));
  c.expect('审批详情字段', text, ['张三', PURPOSE, '研发中心-平台组', '3,500.00', '批准', '驳回']);
  await c.shot('approval-drawer');
});

await rec.run('B2', { actor: ls, title: '批准备用金申请', entry: '待办抽屉', needs: ['B1'] }, async (c) => {
  await c.openTask('备用金申请审批');
  await c.click(btn(drawer(c.page), '批准', { exact: true }), '批准');
  await modal(c.page).waitFor({ timeout: 8000 });
  const modalText = await c.read(modal(c.page));
  c.expect('后果提示', modalText, ['放款安排']);
  await c.fill(field(c.page, '审批意见').locator('textarea'), COMMENT, '审批意见');
  await c.shot('approve-modal');
  await c.click(modalBtn(c.page, '全额批准'), '全额批准');
  await c.expectToast('已批准');
  const tasks = await tasksOf(c);
  c.expect('出现资金办理任务', JSON.stringify(tasks), ['arrangementPending']);
  await c.shot('todo-after-approve');
});

// ================= 幕 C · 放款声明（李四） =================

await rec.run('C1', { actor: ls, title: '待办打开资金办理任务', entry: '待办', needs: ['B2'] }, async (c) => {
  await c.openTask('资金办理');
  const text = await c.read(drawer(c.page));
  c.expect('资金办理详情', text, ['3,500.00', '6222 0202 0000 1234', '登记已办理']);
  await c.shot('arrangement-drawer');
});

await rec.run('C2', { actor: ls, title: '登记已办理（放款声明）', entry: '待办抽屉', needs: ['C1'] }, async (c) => {
  await c.openTask('资金办理');
  await c.click(btn(drawer(c.page), '登记已办理', { exact: true }), '登记已办理');
  await c.click(popBtn(c.page, '确认已办理'), 'Popconfirm：确认已办理');
  await c.expectToast('已登记办理声明');
  const matching = await taskDetail(c, 'arrangementMatching');
  c.expect('出现资金匹配任务', JSON.stringify(matching?.item ?? null), ['arrangementMatching']);
  const matchingDate = matching?.detail?.detail?.matchingDate ?? null;
  c.note(`安排 matchingDate=${matchingDate}`);
  c.expect('matchingDate 落在今天（与流水文件日期一致）', String(matchingDate), [new Date().toISOString().slice(0, 10)]);
  await c.shot('todo-after-declare');
});

// ================= 幕 D · 流水导入与匹配（李四） =================

await rec.run('D1', { actor: ls, title: '导入错额流水 3400', entry: '菜单：资金执行 → 流水导入', needs: ['C2'] }, async (c) => {
  await importStatement(c, FIXTURE_3400, '3400');
});

await rec.run('D2', { actor: ls, title: '自动匹配错额流水应失败并给出下一步', entry: '待办 → 资金匹配', needs: ['D1'] }, async (c) => {
  const dialog = await openMatchDialog(c);
  const text = await c.read(dialog);
  c.expect('候选含错额流水', text, ['WALK-ADV-3400']);
  await c.shot('candidates-3400');
  await c.click(btn(dialog, '自动匹配'), '自动匹配');
  await settle(c.page, 900);
  const after = await c.read(dialog);
  c.expect('失败提示可行动', after, ['可改由人工选择流水']);
  await c.shot('match-failed');
  await c.click(btn(dialog, '关闭'), '关闭');
  const matches = await c.readApi('/api/fundexecution/matches/active');
  c.expect('未产生匹配组', JSON.stringify(matches.body), ['"items":[]']);
});

await rec.run('D3', { actor: ls, title: '导入放款流水 3500', entry: '菜单：资金执行 → 流水导入', needs: ['D2'] }, async (c) => {
  await importStatement(c, FIXTURE_3500, '3500');
});

await rec.run('D4', { actor: ls, title: '自动匹配放款流水', entry: '待办 → 资金匹配', needs: ['D3'] }, async (c) => {
  const dialog = await openMatchDialog(c);
  const text = await c.read(dialog);
  c.expect('候选含两笔流水', text, ['WALK-ADV-3400', 'WALK-ADV-3500']);
  await c.shot('candidates-both');
  await c.click(btn(dialog, '自动匹配'), '自动匹配');
  await c.expectToast(['自动匹配成立', '3,500.00']);
  const matches = await c.readApi('/api/fundexecution/matches/active');
  c.expect('匹配组成立', JSON.stringify(matches.body), ['WALK-ADV-3500']);
  await c.shot('matched');
});

await rec.run('N1', { actor: zs, title: '放款后张三侧状态与任务', entry: '待办', needs: ['D4'] }, async (c) => {
  await c.goto('/', '待办');
  const api = await c.readApi('/api/authorder/advance-applications?page=0&size=10');
  c.expect('申请已放款', JSON.stringify(api.body), ['"status":"disbursed"']);
  const tasks = await tasksOf(c);
  c.expect('出现报销填报草稿任务', JSON.stringify(tasks), ['filingDraft']);
  const body = await c.read('body');
  c.expect('界面未声称已到账', body.includes('已到账') ? '出现「已到账」' : '未出现「已到账」', ['未出现「已到账」']);
  await c.shot('todo-filing-draft');
});

// ================= 幕 E · 报销填报（张三） =================

await rec.run('E1', { actor: zs, title: '从待办进入报销填报编辑器', entry: '待办 → 报销填报草稿', needs: ['N1'] }, async (c) => {
  await c.openTask('报销填报草稿');
  const text = await c.read(drawer(c.page));
  c.expect('草稿任务详情', text, ['报销填报草稿', '到填报页办理']);
  await c.click(btn(drawer(c.page), '到填报页办理', { exact: true }), '到填报页办理');
  await c.page.waitForURL((url) => url.pathname.includes('/reimbursement/advance-filings/'), { timeout: 10000 });
  await settle(c.page, 800);
  filingId = Number(c.page.url().match(/advance-filings\/(\d+)/)?.[1] ?? 0);
  c.note(`报销单 id=${filingId}`);
  const body = await c.read('body');
  c.expect('编辑器草稿态', body, ['备用金填报', '草稿', '沿备用金申请定格']);
  c.expect('尚无明细', body, ['还没有明细']);
  await c.shot('editor-empty');
});

await rec.run('E2', { actor: zs, title: '登记 3 笔消费', entry: '填报页 → 材料 → 消费登记', needs: ['E1'] }, async (c) => {
  for (const entry of ENTRIES) {
    await registerEntry(c, entry);
  }
  const entries = await c.readApi('/api/reimbursement/entries');
  c.expect('3 笔消费已登记', JSON.stringify(entries.body), ['北京出差-往返机票', '北京出差-住宿两晚', '北京出差-工作餐']);
  await c.shot('entries');
});

await rec.run('E3', { actor: zs, title: '收票 3 张并验真', entry: '填报页 → 材料 → 票据登记', needs: ['E2'] }, async (c) => {
  await c.click(c.page.locator('.ant-tabs-tab:visible', { hasText: '票据登记' }), '切到票据登记');
  for (const invoice of INVOICES) {
    const toasts = await receiveInvoice(c, invoice);
    c.expect(`票据准入（${invoice.no}）`, toasts, ['票据已准入']);
  }
  const invoices = await c.readApi('/api/reimbursement/invoices');
  c.expect('3 张已准入', JSON.stringify(invoices.body), ['DEV-INV-0001', 'DEV-INV-0101', 'DEV-INV-0102', 'admitted']);
  await c.shot('invoices');
});

await rec.run('N4', { actor: zs, title: '收一张验真不通过的票', entry: '填报页 → 材料 → 票据登记', needs: ['E3'] }, async (c) => {
  const toasts = await receiveInvoice(c, REJECTED_INVOICE);
  c.expect('被拒提示', toasts, ['票据被拒', '税务验真未通过']);
  const row = c.page.locator('.ant-table-tbody tr:visible').filter({ hasText: REJECTED_INVOICE.no }).first();
  const rowText = await c.read(row);
  c.expect('被拒票可重验且未占用', rowText, ['被拒', '重验']);
  await c.shot('invoice-rejected');
});

await rec.run('E4', { actor: zs, title: '把 3 张票选入本单', entry: '填报页 → 票据登记', needs: ['E3'] }, async (c) => {
  for (const invoice of INVOICES) {
    const row = c.page.locator('.ant-table-tbody tr:visible').filter({ hasText: invoice.no }).first();
    await c.click(link(row, '选入本单'), `选入本单 ${invoice.no}`);
    await settle(c.page, 600);
  }
  const body = await c.read('body');
  c.expect('未配对告警', body, ['本单有 3 张已选未配对票据']);
  await c.shot('selected-invoices');
});

await rec.run('E5', { actor: zs, title: '只保存两行明细', entry: '填报页 → 报销明细', needs: ['E4'] }, async (c) => {
  await addLine(c, ENTRIES[0], INVOICES[0]);
  await addLine(c, ENTRIES[1], INVOICES[1]);
  const body = await c.read('body');
  c.expect('未保存提示', body, ['有未保存的修改']);
  await c.shot('dirty');
  await c.click(btn(c.page, '保存草稿', { exact: true }), '保存草稿');
  await c.expectToast('草稿已保存');
  const detail = await filingDetail(c);
  c.expect('2 行 2700 且 1 张未配对', JSON.stringify(detail), ['"lineCount":2', '2700', 'DEV-INV-0102']);
  const after = await c.read('body');
  c.expect('界面合计 2,700.00', after, ['2,700.00']);
  await c.shot('two-lines');
});

await rec.run('N2', { actor: zs, title: '未配对时提交应被拒且材料保留', entry: '填报页页头', needs: ['E5'] }, async (c) => {
  await c.click(btn(c.page, '提交填报', { exact: true }), '提交填报');
  await confirmBtn(c.page, '确认提交').waitFor({ timeout: 8000 });
  await c.shot('submit-confirm');
  await c.click(confirmBtn(c.page, '确认提交'), '确认提交');
  await settle(c.page, 900);
  const toasts = (await toastTexts(c.page)).join(' | ');
  c.expect('被拒原因', toasts, ['未配对']);
  const detail = await filingDetail(c);
  c.expect('材料保留', JSON.stringify(detail), ['"status":"draft"', '"lineCount":2']);
  await c.shot('submit-rejected');
});

await rec.run('E6', { actor: zs, title: '补齐第三行并保存', entry: '填报页 → 报销明细', needs: ['N2'] }, async (c) => {
  await addLine(c, ENTRIES[2], INVOICES[2]);
  await c.click(btn(c.page, '保存草稿', { exact: true }), '保存草稿');
  await c.expectToast('草稿已保存');
  const detail = await filingDetail(c);
  c.expect('3 行 3300 且未配对为 0', JSON.stringify(detail), ['"lineCount":3', '3300', '"unpairedInvoices":[]']);
  const body = await c.read('body');
  c.expect('界面合计 3,300.00', body, ['3,300.00']);
  await c.shot('three-lines');
});

await rec.run('E7', { actor: zs, title: '提交报销填报', entry: '填报页页头', needs: ['E6'] }, async (c) => {
  await c.click(btn(c.page, '提交填报', { exact: true }), '提交填报');
  await confirmBtn(c.page, '确认提交').waitFor({ timeout: 8000 });
  await c.click(confirmBtn(c.page, '确认提交'), '确认提交');
  await c.expectToast('已提交');
  const detail = await filingDetail(c);
  c.expect('状态 submitted', JSON.stringify(detail), ['"status":"submitted"']);
  const tasks = await tasksOf(c);
  c.expect('张三清单清空', JSON.stringify(tasks), ['[]']);
  await c.shot('submitted');
});

// ================= 幕 F · 报销审批（李四） =================

await rec.run('F1', { actor: ls, title: '待办打开报销审批并查看整单', entry: '待办 → 报销审批', needs: ['E7'] }, async (c) => {
  await c.openTask('报销审批');
  const text = await c.read(drawer(c.page));
  c.expect('审批详情', text, [PURPOSE, '3,300.00', '查看整单', '批准', '驳回']);
  await c.shot('filing-approval-drawer');
  await c.click(btn(drawer(c.page), '查看整单', { exact: true }), '查看整单');
  await settle(c.page, 900);
  const filingText = await c.read(drawer(c.page));
  c.expect('整单 3 行 3 票', filingText, ['报销单详情', 'DEV-INV-0001', 'DEV-INV-0101', 'DEV-INV-0102', '3,300.00']);
  await c.shot('filing-detail-drawer');
  await c.click(drawer(c.page).locator('.ant-drawer-close').first(), '关闭整单抽屉');
  await settle(c.page, 500);
});

await rec.run('F2', { actor: ls, title: '批准报销单', entry: '待办抽屉', needs: ['F1'] }, async (c) => {
  await c.openTask('报销审批');
  await c.click(btn(drawer(c.page), '批准', { exact: true }), '批准');
  await modal(c.page).waitFor({ timeout: 8000 });
  await c.fill(field(c.page, '审批意见').locator('textarea'), COMMENT, '审批意见');
  await c.click(modalBtn(c.page, '批准并认账'), '批准并认账');
  await c.expectToast('已批准');
  await c.shot('approved');
});

// ================= 幕 G · 结清与退款 =================

await rec.run('G1', { actor: zs, title: '待办打开备用金余额并发起结清', entry: '待办 → 备用金余额', needs: ['F2'] }, async (c) => {
  await c.openTask('备用金余额');
  const text = await c.read(drawer(c.page));
  c.expect('余额详情', text, ['200.00', '继续报销', '发起结清']);
  await c.shot('balance-drawer');
  await c.click(btn(drawer(c.page), '发起结清', { exact: true }), '发起结清');
  await c.click(popBtn(c.page, '发起结清'), 'Popconfirm：发起结清');
  await c.expectToast('已发起结清退款');
  const tasks = await tasksOf(c);
  c.expect('出现备用金退款任务', JSON.stringify(tasks), ['advanceRefund']);
  await c.shot('todo-refund');
});

await rec.run('G2', { actor: zs, title: '待办打开备用金退款任务', entry: '待办 → 备用金退款', needs: ['G1'] }, async (c) => {
  await c.openTask('备用金退款');
  const text = await c.read(drawer(c.page));
  c.expect('退款详情', text, ['200.00', '98990078801700003226', '示例公司', '登记已办理']);
  await c.shot('refund-drawer');
});

await rec.run('G3', { actor: zs, title: '声明退款已办理', entry: '待办抽屉', needs: ['G2'] }, async (c) => {
  await c.openTask('备用金退款');
  await c.click(btn(drawer(c.page), '登记已办理', { exact: true }), '登记已办理');
  await c.click(popBtn(c.page, '确认已办理'), 'Popconfirm：确认已办理');
  await c.expectToast('已声明退款已办理');
  const tasks = await tasksOf(c);
  c.expect('张三清单清空', JSON.stringify(tasks), ['[]']);
  await c.shot('refund-declared');
});

await rec.run('G4', { actor: ls, title: '导入退款流水 200', entry: '菜单：资金执行 → 流水导入', needs: ['G3'] }, async (c) => {
  await importStatement(c, FIXTURE_REFUND, 'refund200');
});

await rec.run('G5', { actor: ls, title: '自动匹配退款流水', entry: '待办 → 资金匹配', needs: ['G4'] }, async (c) => {
  await c.openTask('资金匹配');
  const text = await c.read(drawer(c.page));
  c.expect('退款匹配详情', text, ['200.00', '核对流水']);
  await c.click(btn(drawer(c.page), '核对流水', { exact: true }), '核对流水');
  await modal(c.page).waitFor({ timeout: 10000 });
  await settle(c.page, 800);
  const dialog = modal(c.page);
  c.expect('候选含退款流水', await c.read(dialog), ['WALK-ADV-REF-200']);
  await c.click(btn(dialog, '自动匹配'), '自动匹配');
  await c.expectToast(['自动匹配成立', '200.00']);
  await c.shot('refund-matched');
});

await rec.run('G6', { actor: zs, title: '终态核对（张三）', entry: '待办 + 申请页', needs: ['G5'] }, async (c) => {
  await c.goto('/', '待办');
  c.expect('张三待办为空', await c.read('body'), ['当前没有需要我处理的任务']);
  const apps = await c.readApi('/api/authorder/advance-applications?page=0&size=10');
  c.expect('申请经济结清', JSON.stringify(apps.body), ['"status":"settled"']);
  const settlements = await c.readApi('/api/authorder/advance-settlements');
  c.expect('余额归零', JSON.stringify(settlements.body), ['"balance":0']);
  const filing = await filingDetail(c);
  c.expect('报销单认账 3300', JSON.stringify(filing), ['3300', '"lineCount":3']);
  await c.goto('/authorder/advance-applications', '菜单：备用金 → 申请');
  await c.shot('final-applications');
});

await rec.run('G7', { actor: ls, title: '终态核对（李四）', entry: '待办 + 资金办理页', needs: ['G6'] }, async (c) => {
  await c.goto('/', '待办');
  c.expect('李四待办为空', await c.read('body'), ['当前没有需要我处理的任务']);
  const matches = await c.readApi('/api/fundexecution/matches/active');
  c.expect('2 个有效匹配组', JSON.stringify(matches.body), ['WALK-ADV-3500', 'WALK-ADV-REF-200']);
  await c.goto('/fundexecution/arrangements?tab=matched', '菜单：资金执行 → 资金办理 → 已匹配');
  const table = await c.read('.ant-table');
  c.expect('已匹配页签两条', table, ['WALK-ADV-3500', 'WALK-ADV-REF-200']);
  await c.shot('final-matches');
});

// ================= N5 · 越权与纪律 =================

await rec.run('N5', { actor: ls, title: '越权直链与清单纪律', entry: '直链', needs: ['G7'] }, async (c) => {
  await c.goto(`/reimbursement/advance-filings/${filingId}`, '直链张三的报销单');
  const body = await c.read('body');
  c.expect('无权限页而非空白', body, ['无权限']);
  await c.shot('forbidden-filing');
  const tasks = await tasksOf(c);
  c.expect('清单不含匹配组', JSON.stringify(tasks), ['[]']);
});

await rec.run('N6', { actor: zs, title: '张三直链资金办理页', entry: '直链', needs: ['G7'] }, async (c) => {
  await c.goto('/fundexecution/arrangements', '直链资金办理');
  c.expect('无权限页', await c.read('body'), ['无权限']);
  await c.shot('forbidden-arrangements');
});

const summary = await rec.finish();
await browser.close();
process.exit(summary.fail > 0 ? 1 : 0);
