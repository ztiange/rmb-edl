// 由 scripts/build-client.mjs 生成，勿手改；源码在 src/client/。
window.__ModuleLoader__.load({
	id: "dsh-rmb-agent",
	factory: (require) => {
		var __modules = {
		"api": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspaceApiError = void 0;
exports.fetchStatus = fetchStatus;
exports.fetchTasks = fetchTasks;
exports.selectTask = selectTask;
exports.settleProposal = settleProposal;
exports.sendDraftHandoff = sendDraftHandoff;
exports.fetchTaskDetail = fetchTaskDetail;
exports.fetchApplications = fetchApplications;
exports.fetchApplication = fetchApplication;
exports.composeReferenceQuestion = composeReferenceQuestion;
exports.acknowledgeNavigation = acknowledgeNavigation;
exports.subscribeTaskEvents = subscribeTaskEvents;
exports.fetchFormSpecs = fetchFormSpecs;
exports.fetchApplicationOptions = fetchApplicationOptions;
exports.createApplication = createApplication;
exports.saveApplication = saveApplication;
exports.abandonApplication = abandonApplication;
exports.fetchFilingEditor = fetchFilingEditor;
exports.saveFilingLines = saveFilingLines;
exports.selectFilingEvidence = selectFilingEvidence;
exports.removeFilingEvidence = removeFilingEvidence;
exports.abandonFiling = abandonFiling;
exports.fetchInvoiceBoard = fetchInvoiceBoard;
exports.receiveInvoice = receiveInvoice;
exports.recheckInvoice = recheckInvoice;
exports.fetchEntries = fetchEntries;
exports.createEntry = createEntry;
exports.fetchStatementPreview = fetchStatementPreview;
exports.importStatements = importStatements;
exports.fetchInvoicePreview = fetchInvoicePreview;
exports.importInvoices = importInvoices;
exports.fetchMatchEditor = fetchMatchEditor;
exports.confirmTask = confirmTask;
exports.bindSession = bindSession;
/** 工作台请求失败：code 稳定、message 给人看。 */
class WorkspaceApiError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
exports.WorkspaceApiError = WorkspaceApiError;
async function request(path, init) {
    let response;
    try {
        response = await fetch(path, {
            credentials: 'same-origin',
            cache: 'no-store',
            ...init,
            headers: { accept: 'application/json', ...(init?.headers ?? {}) },
        });
    }
    catch (error) {
        throw new WorkspaceApiError(0, 'unreachable', `连不上工作台后端：${String(error?.message ?? error)}`);
    }
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('application/json')) {
        // 插件没挂载时请求会落到 SPA fallback，返回 index.html——这不是「空清单」
        throw new WorkspaceApiError(response.status, 'not-mounted', '工作台后端未挂载（/rmb/workspace 未返回 JSON）；确认插件在 Web 组合里加载成功');
    }
    const body = (await response.json());
    if (!response.ok || body?.ok === false) {
        throw new WorkspaceApiError(response.ok ? 500 : response.status, typeof body?.code === 'string' ? body.code : 'error', typeof body?.message === 'string' ? body.message : `请求失败（${response.status}）`);
    }
    return body;
}
/**
 * 读 host 状态：**不把 `ok:false` 当请求失败**。
 *
 * `/status` 用 200 + `ok:false` 报告「没配令牌／令牌失效／未就绪」，这些都要原样交给横幅区分；
 * 只有网络不通、非 JSON 或形状不符才算读不到状态。
 */
async function fetchStatus() {
    let response;
    try {
        response = await fetch('/rmb/workspace/status', {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json' },
        });
    }
    catch (error) {
        throw new WorkspaceApiError(0, 'unreachable', `连不上工作台后端：${String(error?.message ?? error)}`);
    }
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('application/json')) {
        throw new WorkspaceApiError(response.status, 'not-mounted', '工作台后端未挂载（/rmb/workspace 未返回 JSON）；确认插件在 Web 组合里加载成功');
    }
    const body = (await response.json());
    if (typeof body?.backend !== 'string' || typeof body?.token?.configured !== 'boolean') {
        throw new WorkspaceApiError(502, 'contract', 'status 响应形状不符');
    }
    return body;
}
async function fetchTasks() {
    const body = await request('/rmb/workspace/tasks');
    if (!Array.isArray(body?.items))
        throw new WorkspaceApiError(502, 'contract', '任务清单没有 items');
    return { ...body, items: body.items.map(assertTask) };
}
async function selectTask(taskId) {
    const body = await request('/rmb/workspace/select', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taskId }),
    });
    if (body?.detail === undefined || body?.binding === undefined) {
        throw new WorkspaceApiError(502, 'contract', 'select 响应缺少 detail 或 binding');
    }
    const detail = { ...body.detail, task: assertTask(body.detail.task) };
    return { ...body, detail, binding: assertBinding(body.binding) };
}
/** 人采用/丢弃提案：只收卡片，不写业务。 */
async function settleProposal(sessionId, proposalId, outcome) {
    await request('/rmb/workspace/proposals/settle', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, proposalId, outcome }),
    });
}
async function sendDraftHandoff(input) {
    const body = await request('/rmb/workspace/drafts/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
    });
    const handoff = body?.handoff;
    if (handoff === undefined || typeof handoff.text !== 'string' || typeof handoff.fields !== 'object') {
        throw new WorkspaceApiError(502, 'contract', '草稿交接响应缺少 handoff 或正文');
    }
    return handoff;
}
/** 单条任务详情（刷新用；不建会话）。 */
async function fetchTaskDetail(taskId) {
    const body = await request(`/rmb/workspace/tasks/${taskId}`);
    if (body?.detail === undefined)
        throw new WorkspaceApiError(502, 'contract', '详情响应缺少 detail');
    return { ...body.detail, task: assertTask(body.detail.task) };
}
/** 备用金申请列表的一页（只读，零业务写）。 */
async function fetchApplications(page = 0, size = 20) {
    const body = await request(`/rmb/workspace/applications?page=${page}&size=${size}`);
    if (!Array.isArray(body?.items))
        throw new WorkspaceApiError(502, 'contract', '申请列表没有 items');
    return body;
}
/** 单笔备用金申请详情（只读，零业务写）。 */
async function fetchApplication(applicationId) {
    const body = await request(`/rmb/workspace/applications/${applicationId}`);
    if (body?.application === undefined || body.application === null) {
        throw new WorkspaceApiError(502, 'contract', '申请详情缺少 application');
    }
    return body;
}
/**
 * 把「问题 + 所选申请引用」交给 host 校验并生成正文。
 *
 * host 按当前身份逐条重读，任务会话还要核对绑定范围；浏览器不上传标签作为事实，
 * 也不自己拼出处。一条都读不到时 host 直接拒绝，不生成空引用消息。
 */
async function composeReferenceQuestion(input) {
    const body = await request('/rmb/workspace/references/compose', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
    });
    const handoff = body?.handoff;
    if (handoff === undefined || typeof handoff.text !== 'string' || !Array.isArray(handoff.references)) {
        throw new WorkspaceApiError(502, 'contract', '引用交接响应缺少 handoff 或引用列表');
    }
    return handoff;
}
/** 导航指令的回执：宿主登记过 commandId，这里只报应用结果。 */
async function acknowledgeNavigation(commandId, sessionId, status, viewKey, params) {
    await request('/rmb/workspace/navigate/ack', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ commandId, sessionId, status, viewKey, params }),
    });
}
/**
 * 订阅写操作后的变化通知（同源 SSE）。
 * @param handler 收到事件时调用
 * @returns 取消订阅
 */
function subscribeTaskEvents(handler) {
    const source = new EventSource('/rmb/workspace/events', { withCredentials: true });
    source.onmessage = (message) => {
        try {
            const event = JSON.parse(message.data);
            if (typeof event?.kind === 'string')
                handler(event);
        }
        catch {
            // 坏事件不打断订阅：下一次通知还会来
        }
    };
    // 连接失败由浏览器自己重连；这里不弹错，页面其它数据照常用
    return () => source.close();
}
async function fetchFormSpecs() {
    const body = await request('/rmb/workspace/forms');
    if (!Array.isArray(body?.forms))
        throw new WorkspaceApiError(502, 'contract', '表单规格响应没有 forms');
    return body.forms;
}
async function fetchApplicationOptions() {
    const body = await request('/rmb/workspace/applications/options');
    if (body?.options === undefined)
        throw new WorkspaceApiError(502, 'contract', '选项响应缺少 options');
    return body.options;
}
/** 保存材料：字段由 host 按表单白名单再清洗一次，客户端不负责裁剪。 */
async function createApplication(material) {
    await request('/rmb/workspace/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(material),
    });
}
async function saveApplication(applicationId, material, mode = 'update') {
    await request(`/rmb/workspace/applications/${applicationId}${mode === 'revise' ? '/revise' : ''}`, {
        method: mode === 'revise' ? 'POST' : 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(material),
    });
}
async function abandonApplication(applicationId, reason) {
    await request(`/rmb/workspace/applications/${applicationId}/abandon`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason }),
    });
}
async function fetchFilingEditor(orderId, sessionId) {
    const body = await request(`/rmb/workspace/filings/${orderId}/editor?sessionId=${encodeURIComponent(sessionId)}`);
    const editor = body?.editor;
    if (editor === undefined || editor.filing === undefined || typeof editor.filing.id !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '填报编辑器响应缺少 editor 或 filing');
    }
    return {
        ...editor,
        filing: assertFiling(editor.filing),
        entries: assertPool(editor.entries),
        invoices: assertPool(editor.invoices),
    };
}
/** 整单替换明细与行级配对；返回后端此刻的单据事实。 */
async function saveFilingLines(orderId, sessionId, lines) {
    const body = await request(`/rmb/workspace/filings/${orderId}/lines`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, lines }),
    });
    return assertFiling(body?.filing);
}
/** 选入一张票据（会占用它）；配对不改，随「保存整单」一起写。 */
async function selectFilingEvidence(orderId, sessionId, invoiceId) {
    const body = await request(`/rmb/workspace/filings/${orderId}/evidences/${invoiceId}/select?sessionId=${encodeURIComponent(sessionId)}`, { method: 'POST' });
    return assertFiling(body?.filing);
}
/** 移出一张票据（解除它的全部行级配对并释放占用）。 */
async function removeFilingEvidence(orderId, sessionId, invoiceId) {
    const body = await request(`/rmb/workspace/filings/${orderId}/evidences/${invoiceId}?sessionId=${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    return assertFiling(body?.filing);
}
async function abandonFiling(orderId, sessionId, reason) {
    const body = await request(`/rmb/workspace/filings/${orderId}/abandon`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, reason }),
    });
    return assertFiling(body?.filing);
}
function assertFiling(raw) {
    if (raw === null || typeof raw !== 'object' || typeof raw.id !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '报销单事实响应没有 filing');
    }
    return {
        ...raw,
        selectedInvoices: Array.isArray(raw.selectedInvoices) ? raw.selectedInvoices : [],
        unpairedInvoices: Array.isArray(raw.unpairedInvoices) ? raw.unpairedInvoices : [],
        lines: Array.isArray(raw.lines) ? raw.lines : [],
    };
}
function assertPool(raw) {
    if (raw === null || typeof raw !== 'object') {
        throw new WorkspaceApiError(502, 'contract', '候选池响应形状不符');
    }
    if (raw.ok === false)
        return { ok: false, message: typeof raw.message === 'string' ? raw.message : '候选读不到' };
    return { ok: true, items: Array.isArray(raw.items) ? raw.items : [] };
}
async function fetchInvoiceBoard() {
    const body = await request('/rmb/workspace/invoices');
    if (!Array.isArray(body?.items))
        throw new WorkspaceApiError(502, 'contract', '票据板没有 items');
    return {
        ...body,
        company: body.company === null || body.company === undefined ? null : body.company,
    };
}
/** 收票：验真并判定准入；被拒时后端给出原因（票面可纠正后重验）。 */
async function receiveInvoice(material) {
    const body = await request('/rmb/workspace/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(material),
    });
    if (body?.invoice === undefined || typeof body.invoice.id !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '收票响应缺少 invoice');
    }
    return body.invoice;
}
/** 纠正票面后重验：只对被拒票据有意义，后端会再判一次。 */
async function recheckInvoice(invoiceId, material) {
    const body = await request(`/rmb/workspace/invoices/${invoiceId}/recheck`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(material),
    });
    if (body?.invoice === undefined || typeof body.invoice.id !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '重验响应缺少 invoice');
    }
    return body.invoice;
}
async function fetchEntries(sessionId) {
    const body = await request(`/rmb/workspace/entries?sessionId=${encodeURIComponent(sessionId)}`);
    if (typeof body?.taskId !== 'number' || typeof body?.orderId !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '消费清单响应缺少 taskId 或 orderId');
    }
    return { ...body, entries: assertPool(body.entries) };
}
/** 在绑定的草稿报销单里登记一笔消费；返回后端此刻的消费事实。 */
async function createEntry(sessionId, material) {
    const body = await request('/rmb/workspace/entries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, ...material }),
    });
    if (body?.entry === undefined || typeof body.entry.id !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '消费登记响应缺少 entry');
    }
    return body.entry;
}
/** 读取工作区里的流水文件并试算：只读，不落库。 */
async function fetchStatementPreview(file) {
    const body = await request(`/rmb/workspace/statements?file=${encodeURIComponent(file)}`);
    if (body?.preview === undefined || !Array.isArray(body.preview.items)) {
        throw new WorkspaceApiError(502, 'contract', '流水试算响应缺少 preview');
    }
    return body;
}
/** 整批导入：首次可能只拿到待确认摘要，带 confirmationId 重试才落库。 */
async function importStatements(input) {
    return request('/rmb/workspace/statements/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
    });
}
/** 读取工作区里的发票记录文件并试算：只读，不落库。 */
async function fetchInvoicePreview(file) {
    const body = await request(`/rmb/workspace/invoices/import?file=${encodeURIComponent(file)}`);
    if (body?.preview === undefined || !Array.isArray(body.preview.items)) {
        throw new WorkspaceApiError(502, 'contract', '发票试算响应缺少 preview');
    }
    return body;
}
/** 整批导入：首次可能只拿到待确认摘要，带 confirmationId 重试才落库。 */
async function importInvoices(input) {
    return request('/rmb/workspace/invoices/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
    });
}
async function fetchMatchEditor(arrangementId, sessionId) {
    const body = await request(`/rmb/workspace/arrangements/${arrangementId}/match?sessionId=${encodeURIComponent(sessionId)}`);
    const editor = body?.editor;
    if (editor === undefined || typeof editor.arrangement?.id !== 'number') {
        throw new WorkspaceApiError(502, 'contract', '流水匹配编辑器响应缺少 editor 或 arrangement');
    }
    return { ...editor, candidates: assertPool(editor.candidates) };
}
/**
 * 在工作台内完成一次落锤（走助手通道，不碰页面通道）。
 *
 * 第一次调用可能只拿到待确认摘要；带 `confirmationId`（Host 发的一次性句柄）再调一次才真正执行。
 * `sessionId` 必填：host 用它核对「这条会话绑定的就是 taskId」，不匹配直接 409。
 * `statementIds` 只对人工匹配（`matchManual`）有意义：选中的流水组，形状由 host 校验。
 */
async function confirmTask(input) {
    return request('/rmb/workspace/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
    });
}
async function bindSession(taskId, sessionId) {
    const body = await request('/rmb/workspace/bind', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taskId, sessionId }),
    });
    return { ...body, binding: assertBinding(body.binding) };
}
function assertTask(raw) {
    if (raw === null || typeof raw !== 'object')
        throw new WorkspaceApiError(502, 'contract', '任务条目不是对象');
    if (typeof raw.taskId !== 'number' || typeof raw.taskType !== 'string') {
        throw new WorkspaceApiError(502, 'contract', '任务条目缺少 taskId 或 taskType');
    }
    return {
        ...raw,
        taskName: typeof raw.taskName === 'string' ? raw.taskName : '',
    };
}
function assertBinding(raw) {
    if (raw === null || typeof raw !== 'object')
        throw new WorkspaceApiError(502, 'contract', '绑定不是对象');
    if (typeof raw.defaultSessionId !== 'string' || !Array.isArray(raw.sessions)) {
        throw new WorkspaceApiError(502, 'contract', '绑定缺少 defaultSessionId 或 sessions');
    }
    return raw;
}
		},
		"filing-editor": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FilingEditor = FilingEditor;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * 报销填报（`advanceFiling`）编辑器：选票 → 配对 → 明细。
 *
 * 三件事各有各的写入口，不能混：
 * - **选票**（把票据选入/移出本单）立刻写后端——它会占用或释放票据，是别人也看得见的；
 * - **配对与明细**是整单替换，只在点「保存整单」时写；本地草稿行在保存前不生效；
 * - **提交**不在这里：它是落锤，走确认通道（见 `index.tsx` 的办理区）。
 *
 * 契约与校验都在 host（`lib/workspace/filing.mjs`）：这里只渲染 host 给的候选与可选项，
 * 本地预检只挡「拼不出来的输入」（没选消费、金额不是十进制数），业务拒绝（票据须先选入、
 * 同一消费/票据不得重复、票面勾稽）由后端给，界面不自己判一遍——两处各判一次会给出不同结论。
 */
const react_1 = require("react");
const DECIMAL = /^\d+(\.\d{1,2})?$/;
let rowCounter = 0;
function nextKey() {
    rowCounter += 1;
    return `row-${rowCounter}`;
}
function FilingEditor(props) {
    const { editor } = props;
    const filing = editor.filing;
    const [rows, setRows] = (0, react_1.useState)(() => rowsOf(filing));
    const [busy, setBusy] = (0, react_1.useState)(null);
    const [error, setError] = (0, react_1.useState)(null);
    const [note, setNote] = (0, react_1.useState)(null);
    const lastReset = (0, react_1.useRef)(props.resetSeq);
    // 票据被移出本单后，草稿里对它的配对必须跟着消失（后端已经解除了行级配对）。
    (0, react_1.useEffect)(() => {
        if (lastReset.current !== props.resetSeq) {
            lastReset.current = props.resetSeq;
            setRows(rowsOf(filing));
            setError(null);
            setNote(null);
            return;
        }
        const selected = new Set(filing.selectedInvoices.map((invoice) => invoice.id));
        setRows((current) => current.map((row) => ({ ...row, paired: row.paired.filter((id) => selected.has(id)) })));
    }, [filing, props.resetSeq]);
    const baseline = (0, react_1.useMemo)(() => rowsOf(filing), [filing]);
    const dirty = (0, react_1.useMemo)(() => !sameRows(rows, baseline), [rows, baseline]);
    (0, react_1.useEffect)(() => {
        props.onDirty(dirty);
    }, [dirty]);
    const entries = editor.entries.ok ? editor.entries.items : [];
    const entryById = (0, react_1.useMemo)(() => new Map(entries.map((entry) => [entry.id, entry])), [entries]);
    const selectedInvoices = filing.selectedInvoices;
    const usedEntries = new Set(rows.map((row) => row.entryId).filter((id) => id !== null));
    const pairedElsewhere = (rowKey) => {
        const taken = new Set();
        for (const row of rows) {
            if (row.key === rowKey)
                continue;
            for (const id of row.paired)
                taken.add(id);
        }
        return taken;
    };
    /** 本单已选但没配到任何草稿行的票据：提交前必须清零，保存前先提醒。 */
    const unpaired = selectedInvoices.filter((invoice) => !rows.some((row) => row.paired.includes(invoice.id)));
    const problems = rows
        .map((row, index) => problemOf(row, index + 1, entryById))
        .filter((problem) => problem !== null);
    const warnings = rows
        .map((row, index) => warningOf(row, index + 1))
        .filter((warning) => warning !== null);
    const canSave = busy === null && problems.length === 0;
    const run = async (label, task) => {
        if (busy !== null)
            return;
        setBusy(label);
        setError(null);
        try {
            await task();
        }
        catch (failure) {
            setError(failure instanceof Error ? failure.message : String(failure));
        }
        finally {
            setBusy(null);
        }
    };
    const save = () => {
        void run('保存中…', async () => {
            await props.onSaveLines(rows.map((row) => ({
                entryId: row.entryId,
                pairedInvoiceIds: [...row.paired],
                reimburseAmount: row.amount.trim() === '' ? null : row.amount.trim(),
            })));
            setNote('已保存整单：明细与配对按后端此刻的事实重置。');
        });
    };
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card rmb-filing", "aria-label": "\u62A5\u9500\u586B\u62A5\u7F16\u8F91\u5668", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u62A5\u9500\u586B\u62A5 \u00B7 \u9009\u7968 / \u914D\u5BF9 / \u660E\u7EC6" }), (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u9009\u7968\u7ACB\u5373\u751F\u6548\uFF08\u4F1A\u5360\u7528\u7968\u636E\uFF09\uFF1B\u660E\u7EC6\u4E0E\u914D\u5BF9\u662F\u6574\u5355\u66FF\u6362\uFF0C\u70B9\u300C\u4FDD\u5B58\u6574\u5355\u300D\u624D\u5199\u3002 \u4E8B\u5B9E\u8BFB\u53D6\u4E8E ", editor.asOf ?? '未知', "\u3002"] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-block", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-head", children: [(0, jsx_runtime_1.jsxs)("strong", { children: ["\u5DF2\u9009\u5165\u672C\u5355\u7684\u7968\u636E\uFF08", selectedInvoices.length, "\uFF09"] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u914D\u5BF9\u53EA\u80FD\u4ECE\u8FD9\u91CC\u9762\u6311" })] }), selectedInvoices.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u672C\u5355\u8FD8\u6CA1\u6709\u9009\u5165\u4EFB\u4F55\u7968\u636E\u3002\u5148\u5728\u4E0B\u9762\u7684\u5019\u9009\u91CC\u9009\u5165\uFF0C\u518D\u914D\u5230\u660E\u7EC6\u884C\u3002" })) : ((0, jsx_runtime_1.jsx)("ul", { className: "rmb-filing-list", children: selectedInvoices.map((invoice) => ((0, jsx_runtime_1.jsxs)("li", { children: [(0, jsx_runtime_1.jsx)("span", { children: invoiceLabel(invoice.invoiceNo, invoice.invoiceCode, invoice.id) }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null, onClick: () => void run('移出中…', async () => {
                                        await props.onRemoveEvidence(invoice.id);
                                        setNote('已移出本单：它占用的票据已释放，草稿里对它的配对也一并去掉。');
                                    }), children: "\u79FB\u51FA\u672C\u5355" })] }, invoice.id))) })), unpaired.length > 0 ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-error", children: ["\u8FD8\u6709 ", unpaired.length, " \u5F20\u5DF2\u9009\u7968\u636E\u6CA1\u914D\u5230\u4EFB\u4F55\u4E00\u884C\uFF1B\u63D0\u4EA4\u524D\u5FC5\u987B\u5168\u90E8\u914D\u5B8C\uFF0C\u5426\u5219\u540E\u7AEF\u4F1A\u62D2\u7EDD\u63D0\u4EA4\u3002"] })) : null] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-block", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-head", children: [(0, jsx_runtime_1.jsxs)("strong", { children: ["\u660E\u7EC6\u884C\uFF08", rows.length, "\uFF09"] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null || editor.entries.ok === false || entries.length === 0, onClick: () => setRows((current) => [...current, { key: nextKey(), entryId: null, amount: '', paired: [] }]), children: "+ \u52A0\u4E00\u884C" })] }), editor.entries.ok === false ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-error", children: ["\u5019\u9009\u6D88\u8D39\u8BFB\u4E0D\u5230\uFF1A", editor.entries.message, "\uFF08\u4E0D\u80FD\u52A0\u65B0\u884C\uFF0C\u5DF2\u6709\u884C\u4ECD\u53EF\u4FDD\u5B58\uFF09"] })) : entries.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u672C\u5355\u8FD8\u6CA1\u6709\u767B\u8BB0\u6D88\u8D39\uFF1A\u5148\u5728\u4E0B\u65B9\u300C\u767B\u8BB0\u6D88\u8D39\u300D\u8865\u8BB0\uFF0C\u518D\u56DE\u5230\u8FD9\u91CC\u52A0\u660E\u7EC6\u884C\u3002" })) : null, rows.length === 0 ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8FD8\u6CA1\u6709\u660E\u7EC6\u884C\u3002" }) : null, rows.map((row, index) => {
                        const taken = pairedElsewhere(row.key);
                        const entry = row.entryId === null ? undefined : entryById.get(row.entryId);
                        return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-row", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-row-head", children: [(0, jsx_runtime_1.jsxs)("strong", { children: ["\u7B2C ", index + 1, " \u884C"] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null, onClick: () => setRows((current) => current.filter((item) => item.key !== row.key)), children: "\u5220\u6389\u8FD9\u4E00\u884C" })] }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u6D88\u8D39\u660E\u7EC6\uFF08\u5FC5\u586B\uFF09" }), editor.entries.ok ? ((0, jsx_runtime_1.jsxs)("select", { className: "rmb-input", value: row.entryId === null ? '' : String(row.entryId), onChange: (event) => setRows((current) => current.map((item) => item.key === row.key
                                                ? { ...item, entryId: event.target.value === '' ? null : Number(event.target.value) }
                                                : item)), children: [(0, jsx_runtime_1.jsx)("option", { value: "", children: "\u2014 \u9009\u4E00\u6761\u6D88\u8D39 \u2014" }), entries.map((candidate) => ((0, jsx_runtime_1.jsx)("option", { value: candidate.id, disabled: usedEntries.has(candidate.id) && candidate.id !== row.entryId, children: entryLabel(candidate) }, candidate.id)))] })) : ((0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: entry === undefined ? `消费 #${row.entryId ?? '?'}` : entryLabel(entry) }))] }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsxs)("span", { children: ["\u62A5\u9500\u91D1\u989D\uFF08\u7559\u7A7A\u5219\u6CBF\u7528\u6D88\u8D39\u91D1\u989D", entry?.amount == null ? '' : `：${entry.amount}`, "\uFF09"] }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", inputMode: "decimal", value: row.amount, onChange: (event) => setRows((current) => current.map((item) => (item.key === row.key ? { ...item, amount: event.target.value } : item))) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u914D\u5BF9\u7968\u636E\uFF08\u53EA\u80FD\u9009\u5DF2\u9009\u5165\u672C\u5355\u7684\uFF1B\u4E00\u5F20\u7968\u53EA\u80FD\u914D\u4E00\u884C\uFF09" }), selectedInvoices.length === 0 ? ((0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u672C\u5355\u8FD8\u6CA1\u6709\u5DF2\u9009\u7968\u636E\u53EF\u914D\u3002" })) : ((0, jsx_runtime_1.jsx)("div", { className: "rmb-handoff-fields", children: selectedInvoices.map((invoice) => ((0, jsx_runtime_1.jsxs)("label", { className: "rmb-check", children: [(0, jsx_runtime_1.jsx)("input", { type: "checkbox", checked: row.paired.includes(invoice.id), disabled: busy !== null || (taken.has(invoice.id) && !row.paired.includes(invoice.id)), onChange: (event) => {
                                                            const checked = event.target.checked;
                                                            setRows((current) => current.map((item) => {
                                                                if (item.key !== row.key)
                                                                    return item;
                                                                const paired = checked
                                                                    ? [...item.paired, invoice.id]
                                                                    : item.paired.filter((id) => id !== invoice.id);
                                                                return { ...item, paired };
                                                            }));
                                                        } }), (0, jsx_runtime_1.jsx)("span", { children: invoiceLabel(invoice.invoiceNo, invoice.invoiceCode, invoice.id) })] }, invoice.id))) }))] })] }, row.key));
                    })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-block", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5019\u9009\u7968\u636E" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u80FD\u4E0D\u80FD\u9009\u5165\u7531 host \u5224\u5B9A\uFF1B\u7070\u6389\u7684\u9879\u540E\u9762\u5199\u7740\u539F\u56E0" })] }), editor.invoices.ok === false ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-error", children: ["\u5019\u9009\u7968\u636E\u8BFB\u4E0D\u5230\uFF1A", editor.invoices.message, "\uFF08\u4ECD\u53EF\u5728\u672C\u5355\u5DF2\u9009\u7968\u636E\u4E4B\u95F4\u914D\u5BF9\uFF09"] })) : editor.invoices.items.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u540D\u4E0B\u8FD8\u6CA1\u6709\u7968\u636E\uFF1A\u5148\u5728\u5DE6\u680F\u300C\u6536\u7968\u300D\u9A8C\u771F\u6536\u7968\uFF0C\u518D\u56DE\u6765\u9009\u5165\u672C\u5355\u3002" })) : ((0, jsx_runtime_1.jsx)("ul", { className: "rmb-filing-list", children: editor.invoices.items.map((invoice) => ((0, jsx_runtime_1.jsxs)("li", { children: [(0, jsx_runtime_1.jsxs)("span", { children: [invoiceLabel(invoice.invoiceNo, invoice.invoiceCode, invoice.id), invoice.faceAmount == null ? '' : ` · 票面 ${invoice.faceAmount} ${invoice.faceCurrency ?? ''}`, invoice.status === null ? '' : ` · ${invoice.status}`] }), invoice.selected ? ((0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u5DF2\u5728\u672C\u5355" })) : ((0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null || !invoice.selectable, title: invoice.blockedReason ?? undefined, onClick: () => void run('选入中…', async () => {
                                        await props.onSelectEvidence(invoice.id);
                                        setNote('已选入本单并占用；配对仍要靠「保存整单」写。');
                                    }), children: invoice.selectable ? '选入本单' : '不能选入' })), invoice.blockedReason === null ? null : ((0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: invoice.blockedReason }))] }, invoice.id))) }))] }), problems.map((problem) => ((0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: problem }, problem))), warnings.map((warning) => ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: warning }, warning))), error === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: error }), note === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: note }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: !canSave, onClick: save, children: busy ?? '保存整单' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null, onClick: () => void run('重读中…', () => props.onReload()), children: "\u91CD\u65B0\u8BFB\u53D6\uFF08\u4E22\u5F03\u672A\u4FDD\u5B58\u7684\u884C\uFF09" }), dirty ? (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6709\u672A\u4FDD\u5B58\u7684\u660E\u7EC6\u6539\u52A8\uFF1A\u4FDD\u5B58\u524D\u4E0D\u80FD\u63D0\u4EA4\u62A5\u9500\u3002" }) : null] })] }));
}
/** 草稿行的初值：后端此刻的明细与行级配对。 */
function rowsOf(filing) {
    return filing.lines.map((line, index) => ({
        key: `line-${line.id}-${index}`,
        entryId: line.entryId,
        amount: line.reimburseAmount === null || line.reimburseAmount === undefined ? '' : String(line.reimburseAmount),
        paired: line.invoices.map((invoice) => invoice.id),
    }));
}
function sameRows(left, right) {
    if (left.length !== right.length)
        return false;
    return left.every((row, index) => {
        const other = right[index];
        if (row.entryId !== other.entryId)
            return false;
        if (row.amount.trim() !== other.amount.trim())
            return false;
        if (row.paired.length !== other.paired.length)
            return false;
        const sorted = [...row.paired].sort((a, b) => a - b);
        const otherSorted = [...other.paired].sort((a, b) => a - b);
        return sorted.every((id, position) => id === otherSorted[position]);
    });
}
/** 拼不出来的输入（本地就挡）；业务规则不在这里判。 */
function problemOf(row, position, entryById) {
    if (row.entryId === null)
        return `第 ${position} 行还没选消费明细`;
    if (entryById.size > 0 && !entryById.has(row.entryId)) {
        return `第 ${position} 行的消费 #${row.entryId} 不在本单名下`;
    }
    const amount = row.amount.trim();
    if (amount !== '' && (!DECIMAL.test(amount) || Number(amount) <= 0)) {
        return `第 ${position} 行的报销金额要写成大于零的十进制数（最多两位小数）`;
    }
    return null;
}
/** 后端一定会拒、但本地不替它判的情况：先说清，免得点了保存才知道。 */
function warningOf(row, position) {
    if (row.paired.length === 0)
        return `第 ${position} 行还没配票据：后端要求每行至少配一张，配了才能保存`;
    return null;
}
function invoiceLabel(invoiceNo, invoiceCode, id) {
    if (invoiceNo !== null && invoiceNo !== '')
        return `票 ${invoiceNo}${invoiceCode ? `（${invoiceCode}）` : ''}`;
    return `票据 #${id}`;
}
function entryLabel(entry) {
    const parts = [`消费 #${entry.id}`];
    if (entry.occurredAt !== null)
        parts.push(entry.occurredAt.slice(0, 10));
    if (entry.amount !== null)
        parts.push(`${entry.amount} ${entry.currency ?? ''}`.trim());
    if (entry.scene !== null)
        parts.push(entry.scene);
    if (entry.expenseType !== null)
        parts.push(entry.expenseType);
    return parts.join(' · ');
}
		},
		"index": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inject = exports.name = void 0;
exports.apply = apply;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * RMB 工作台的 client 半面。
 *
 * 布局：路线 A —— 接管左栏（业务菜单 + 本人任务），中央注册自有 `main` key，
 * 面板内是「业务区 + 右侧原生会话」。会话面板（`main.conversation`）不再渲染，
 * 因此全页只有一个可编辑 Composer。
 *
 * 数据：任务清单、任务详情与会话绑定都来自 host 的 `/rmb/workspace/*`
 * （`lib/workspace/routes.mjs`）；浏览器不持有助手令牌，也不直连助手通道。
 *
 * 本文件只依赖平台模块表里的 react；所有 @deepseek-ai/* 都是 `import type`，
 * 编译期擦除，运行时不需要它们出现在模块表里。
 */
const react_1 = require("react");
const api_1 = require("./api");
const filing_editor_1 = require("./filing-editor");
const match_editor_1 = require("./match-editor");
const object_form_1 = require("./object-form");
const statement_import_1 = require("./statement-import");
const invoice_import_1 = require("./invoice-import");
const toolviews_1 = require("./toolviews");
const renderers_1 = require("./renderers");
const session_1 = require("./session");
const store_1 = require("./store");
exports.name = 'rmb-workspace';
exports.inject = ['slots', 'layout', 'sessions'];
const PANEL_ID = 'rmb-workspace';
/** apply 期间挂上的实例，供面板组件取用（单页单实例）。 */
let clientCtx = null;
const CSS_TAG = 'dsh-rmb-workspace';
const STYLES = `
.rmb-sidebar { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #173229; color: #cad8d0; }
.rmb-brand { display: flex; align-items: center; gap: 10px; padding: 18px 16px 14px; }
.rmb-brand-mark { width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid #789084; border-radius: 5px; font-size: 17px; color: #f4e8cf; }
.rmb-brand-name { font-size: 14px; font-weight: 600; }
.rmb-brand-sub { display: block; font-size: 9px; letter-spacing: 1.6px; color: #9db3a8; }
.rmb-nav { display: flex; flex-direction: column; gap: 2px; padding: 4px 10px 12px; }
.rmb-nav-label { padding: 0 8px 6px; font-size: 10px; letter-spacing: 1.2px; color: #9db3a8; text-transform: uppercase; }
.rmb-nav-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 0; border-radius: 4px; background: none; color: #cad8d0; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.rmb-nav-item:hover { background: #24443a; color: #fff; }
.rmb-nav-item[aria-current="page"] { background: #2c493d; color: #fff; }
.rmb-tasks { display: flex; flex-direction: column; min-height: 0; flex: 1; border-top: 1px solid #2c4438; padding-top: 12px; }
.rmb-tasks-head { display: flex; align-items: center; gap: 8px; padding: 0 16px 8px; font-size: 12px; color: #edf1ed; }
.rmb-tasks-head button { margin-left: auto; border: 1px solid #3f5a4d; border-radius: 3px; background: none; color: #cad8d0; font: inherit; font-size: 10px; padding: 2px 6px; cursor: pointer; }
.rmb-tasks-head button:hover { background: #24443a; color: #fff; }
.rmb-task-count { padding: 0 6px; border-radius: 999px; background: #3a5a4b; font-size: 10px; }
.rmb-task-list { display: flex; flex-direction: column; gap: 4px; padding: 0 10px 12px; overflow: auto; }
.rmb-task { display: block; width: 100%; padding: 9px 10px; border: 1px solid transparent; border-left: 2px solid transparent; border-radius: 3px; background: none; color: #dce5df; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.rmb-task:hover { background: #1e4034; }
.rmb-task[aria-current="true"] { background: #2c493d; border-color: #415b4d; border-left-color: #dfbd83; }
.rmb-task-kind { display: block; font-size: 10px; color: #9db3a8; }
.rmb-task-name { display: block; margin-top: 2px; }
.rmb-task-sub { display: block; margin-top: 2px; font-size: 11px; color: #9db3a8; }
.rmb-task-note { display: block; margin-top: 3px; font-size: 10px; color: #c8a86a; }
.rmb-new-row { padding: 0 10px 10px; }
.rmb-btn-block { width: 100%; text-align: center; }
.rmb-form { display: flex; flex-direction: column; gap: 10px; max-width: 520px; }
.rmb-proposal { margin: 10px 0; padding: 10px 12px; border: 1px solid #dfd3b4; border-left: 3px solid #c8a86a; border-radius: 4px; background: #fdf8ec; }
.rmb-proposal-title { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #5c4a22; }
.rmb-proposal-fields { margin: 0 0 6px; padding-left: 18px; font-size: 12px; color: #5c4a22; }
.rmb-proposal-fields li { line-height: 1.7; }
.rmb-static { padding: 6px 8px; border: 1px dashed #d8d3c4; border-radius: 4px; font-size: 12px; color: #43514b; }
.rmb-task-hint { padding: 4px 16px 10px; font-size: 11px; color: #9db3a8; line-height: 1.6; }
.rmb-task-hint[data-tone="error"] { color: #f0b0a0; }
.rmb-foot { padding: 10px 14px 14px; border-top: 1px solid #2c4438; font-size: 11px; color: #9db3a8; }
.rmb-user { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid #2c4438; }
.rmb-avatar { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: #3a5a4b; font-size: 12px; }
.rmb-user-meta { display: flex; flex-direction: column; line-height: 1.4; }
.rmb-user-name { font-size: 12px; color: #edf1ed; }
.rmb-user-role { font-size: 10px; color: #9db3a8; }
.rmb-rail { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 14px 0; }
.rmb-rail-btn { width: 32px; height: 32px; display: grid; place-items: center; border: 1px solid #3f5a4d; border-radius: 4px; background: none; color: #cad8d0; font: inherit; cursor: pointer; }
.rmb-rail-btn:hover { background: #24443a; color: #fff; }
.rmb-rail-mark { width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid #789084; border-radius: 5px; font-size: 17px; color: #f4e8cf; }
@media (max-width: 1180px) { .rmb-chat-col { width: 320px; } }
.rmb-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-canvas, #f7f6f2); color: var(--dsw-alias-label-primary, #23312b); }
.rmb-panel-head { display: flex; align-items: center; gap: 12px; padding: 14px 22px; border-bottom: 1px solid #e2e0d8; }
.rmb-panel-title { font-size: 15px; font-weight: 600; }
.rmb-panel-sub { font-size: 12px; color: #7b8a83; }
.rmb-panel-head .rmb-btn { margin-left: auto; }
.rmb-panel-body { flex: 1; min-height: 0; display: flex; overflow: hidden; }
.rmb-main-col { flex: 1; min-width: 0; overflow: auto; padding: 24px 22px; display: flex; flex-direction: column; gap: 14px; }
.rmb-chat-col { width: 390px; flex: 0 0 auto; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid #e2e0d8; background: #fdfdfa; }
.rmb-chat-head { position: relative; z-index: 20; display: flex; align-items: center; gap: 9px; padding: 12px 14px; border-bottom: 1px solid #e2e0d8; flex: 0 0 auto; }
.rmb-chat-head h2 { margin: 0; font-size: 13px; font-weight: 600; }
.rmb-chat-mode { font-size: 10px; color: #7b8a83; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rmb-chat-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.rmb-chat-body > * { min-height: 0; }
.rmb-chat-empty { padding: 18px 16px; font-size: 12px; color: #7b8a83; }
.rmb-chat-tools { position: relative; margin-left: auto; display: flex; gap: 6px; }
.rmb-chat-head button { margin-left: 0; }
.rmb-history { position: absolute; top: 30px; right: 0; z-index: 5; width: 260px; max-height: 320px; overflow: auto; padding: 6px; border: 1px solid #ddd8ca; border-radius: 6px; background: #fff; box-shadow: 0 8px 24px #0000001a; }
.rmb-history-item { display: block; width: 100%; padding: 7px 8px; border: 0; border-radius: 4px; background: none; font: inherit; font-size: 12px; text-align: left; color: #23312b; cursor: pointer; }
.rmb-history-item:hover { background: #f1efe7; }
.rmb-history-item[aria-current="true"] { background: #eee9db; font-weight: 600; }
.rmb-history-empty { padding: 8px; font-size: 12px; color: #7b8a83; }
.rmb-card { border: 1px solid #e2e0d8; border-radius: 6px; background: #fff; padding: 16px 18px; max-width: 760px; }
.rmb-card h3 { margin: 0 0 8px; font-size: 14px; }
.rmb-card p { margin: 0 0 6px; font-size: 13px; line-height: 1.7; color: #43514b; }
.rmb-card .rmb-muted { color: #7b8a83; font-size: 12px; }
.rmb-btn { align-self: flex-start; border: 1px solid #cdc8ba; border-radius: 4px; background: #fff; padding: 6px 12px; font: inherit; font-size: 12px; cursor: pointer; }
.rmb-btn:hover { border-color: #a8a191; }
.rmb-btn:disabled { opacity: .55; cursor: default; }
.rmb-btn-primary { border-color: #173229; background: #173229; color: #f4e8cf; }
.rmb-btn-primary:hover { border-color: #2c493d; background: #2c493d; }
.rmb-action-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
.rmb-handoff { margin: 10px 0 4px; padding: 10px 12px; border: 1px dashed #d8d3c4; border-radius: 4px; }
.rmb-handoff-title { font-size: 12px; font-weight: 600; color: #43514b; }
.rmb-handoff-fields { display: flex; gap: 14px; flex-wrap: wrap; margin: 6px 0; }
.rmb-check { display: flex; align-items: center; gap: 5px; font-size: 12px; color: #43514b; cursor: pointer; }
.rmb-confirm { display: flex; flex-direction: column; gap: 6px; }
.rmb-confirm-title { margin: 0; font-size: 13px; font-weight: 600; }
.rmb-input { border: 1px solid #cdc8ba; border-radius: 4px; background: #fff; padding: 6px 8px; font: inherit; font-size: 12px; min-width: 200px; }
.rmb-input:focus { outline: 2px solid #dfbd83; outline-offset: 1px; }
.rmb-field { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #7b8a83; }
.rmb-field textarea { min-width: 0; width: 100%; resize: vertical; }
.rmb-error { margin: 0; font-size: 12px; color: #b4573f; }
.rmb-link { border: 0; background: none; padding: 0 2px; font: inherit; font-size: 12px; color: #2c5f2d; text-decoration: underline; cursor: pointer; }
.rmb-banner { display: flex; flex-direction: column; gap: 4px; max-width: 760px; border: 1px solid #dfd3b4; border-left: 3px solid #c8a86a; border-radius: 4px; background: #fdf8ec; padding: 10px 12px; font-size: 12px; color: #5c4a22; }
.rmb-banner[data-tone="error"] { border-color: #e0c3ba; border-left-color: #b4573f; background: #fdf1ee; color: #6d2f21; }
.rmb-banner strong { font-size: 12px; }
.rmb-banner p { margin: 0; line-height: 1.6; }
.rmb-kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 0; font-size: 12px; }
.rmb-kv dt { color: #7b8a83; }
.rmb-kv dd { margin: 0; color: #2b3a33; word-break: break-word; }
.rmb-facts { max-height: 320px; overflow: auto; border-top: 1px dashed #e2e0d8; padding-top: 8px; }
.rmb-filing { display: flex; flex-direction: column; gap: 12px; }
.rmb-filing-block { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px dashed #e2e0d8; }
.rmb-filing-head { display: flex; align-items: center; gap: 10px; font-size: 12px; }
.rmb-filing-head .rmb-btn { margin-left: auto; }
.rmb-filing-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.rmb-filing-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rmb-filing-list li .rmb-btn { margin-left: auto; }
.rmb-filing-row { display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; border: 1px solid #e2e0d8; border-radius: 4px; background: #fdfdfa; }
.rmb-filing-row-head { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.rmb-filing-row-head .rmb-btn { margin-left: auto; }
.rmb-loading { font-size: 12px; color: #7b8a83; }
.rmb-browse-head { display: flex; align-items: center; gap: 10px; }
.rmb-browse-head h3 { margin: 0; font-size: 14px; }
.rmb-browse-head .rmb-btn { margin-left: auto; }
.rmb-list { display: flex; flex-direction: column; border: 1px solid #e2e0d8; border-radius: 6px; background: #fff; overflow: hidden; max-width: 760px; }
.rmb-list-row { display: flex; align-items: stretch; gap: 8px; padding-right: 10px; border-top: 1px solid #f0eee6; }
.rmb-list-row:first-child { border-top: 0; }
.rmb-list-row:hover { background: #f7f5ee; }
.rmb-list-open { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 10px 14px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.rmb-list-main { display: flex; align-items: baseline; gap: 12px; }
.rmb-list-purpose { font-size: 13px; color: #23312b; }
.rmb-list-amount { margin-left: auto; font-size: 13px; font-variant-numeric: tabular-nums; }
.rmb-list-sub { display: flex; gap: 12px; font-size: 11px; color: #7b8a83; }
.rmb-ref-toggle { align-self: center; white-space: nowrap; }
.rmb-pager { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #7b8a83; }
.rmb-pager .rmb-btn { align-self: auto; }
.rmb-detail-head { display: flex; align-items: center; gap: 10px; }
.rmb-detail-head .rmb-ref-toggle { margin-left: auto; }
.rmb-refs { flex: 0 0 auto; display: flex; flex-direction: column; gap: 6px; padding: 10px 14px; border-bottom: 1px solid #e2e0d8; background: #faf6ea; }
.rmb-refs-head { display: flex; align-items: baseline; gap: 8px; font-size: 12px; }
.rmb-refs-head .rmb-muted { font-size: 11px; }
.rmb-ref-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.rmb-ref-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 6px 3px 8px; border: 1px solid #d8cfb4; border-radius: 999px; background: #fff; font-size: 11px; color: #43514b; }
.rmb-ref-remove { border: 0; background: none; padding: 0 2px; font: inherit; font-size: 13px; line-height: 1; color: #7b8a83; cursor: pointer; }
.rmb-ref-remove:hover { color: #b4573f; }
.rmb-ref-question { width: 100%; min-width: 0; resize: vertical; }
.rmb-refs .rmb-action-row { margin: 0; }
.rmb-refs .rmb-muted { font-size: 11px; }
.rmb-tool-card { display: flex; flex-direction: column; gap: 6px; border: 1px solid #e2e0d8; border-radius: 6px; background: #fff; padding: 10px 12px; font-size: 12px; }
.rmb-tool-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.rmb-tool-head strong { font-size: 12px; }
.rmb-tool-head .rmb-muted { font-size: 11px; }
.rmb-tool-card p { margin: 0; }
.rmb-tool-card details { font-size: 11px; color: #5c6a63; }
.rmb-tool-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
.rmb-tool-item { display: flex; justify-content: space-between; gap: 8px; border: 1px solid #ece9df; border-radius: 4px; background: #fdfdfa; padding: 5px 8px; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.rmb-tool-item:hover { background: #f4f1e7; }
.rmb-tool-item span:last-child { color: #7b8a83; white-space: nowrap; }
.rmb-tool-raw { margin: 4px 0 0; max-height: 160px; overflow: auto; font-size: 11px; white-space: pre-wrap; word-break: break-word; color: #5c6a63; }
`;
const MENUS = [
    { id: 'overview', label: '工作概览' },
    { id: 'reports', label: '报销单据' },
    { id: 'advances', label: '备用金申请' },
    { id: 'invoices', label: '收票' },
    { id: 'invoices-import', label: '发票导入' },
    { id: 'statements', label: '流水导入' },
];
/** 订阅工作台状态（左栏与面板共用同一份）。 */
function useWorkbench() {
    return (0, react_1.useSyncExternalStore)(store_1.workbench.subscribe, store_1.workbench.getState, store_1.workbench.getState);
}
/** 来源：流程任务 / Case 任务；未知就原样，不编。 */
function sourceLabel(kind) {
    if (kind === 'process')
        return '流程任务';
    if (kind === 'case')
        return 'Case 任务';
    return kind ?? '未知';
}
/** 任务状态码 → 中文；没登记的原样显示。 */
const TASK_STATUS_LABELS = {
    processing: '处理中',
    pending: '待办理',
    draft: '草稿',
    done: '已完成',
    cancelled: '已取消',
};
function statusLabel(status) {
    return TASK_STATUS_LABELS[status] ?? status;
}
/** ISO → 本地 yyyy-MM-dd HH:mm；解析不了原样返回。 */
function clockOf(value) {
    if (value === null || value === '')
        return '未知';
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed))
        return value;
    const date = new Date(parsed);
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
/** 历史条目里的时间：只显示时分，日期对同一天的会话没有信息量。 */
function timeOf(iso) {
    const parsed = Date.parse(iso);
    if (Number.isNaN(parsed))
        return iso;
    const date = new Date(parsed);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
function messageOf(error) {
    return error instanceof Error && error.message !== '' ? error.message : String(error);
}
/**
 * 浏览器自建会话（页面会话、「新建会话」）要落在哪。
 *
 * 工作区由 host 在启动时配置好：能归属 DSH 工作区就用 `workspaceId`，否则退到同一个目录的 `cwd`。
 * 没配置就返回 null——这时不建会话，因为会话的 cwd 会悄悄落到进程目录（仓库根），
 * @ 候选与文件工具也就跟着指错地方。
 */
function sessionTargetOf(status) {
    if (status.phase !== 'ready')
        return null;
    const workspace = status.value?.workspace;
    if (workspace === undefined || !workspace.configured)
        return null;
    if (workspace.workspaceId !== null)
        return { workspaceId: workspace.workspaceId };
    return workspace.path === null ? null : { cwd: workspace.path };
}
function Sidebar(props) {
    const state = useWorkbench();
    if (props.collapsed) {
        return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-sidebar rmb-rail", "aria-label": "\u4E3B\u5BFC\u822A\uFF08\u6536\u8D77\uFF09", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-rail-btn", "aria-label": "\u5C55\u5F00\u5BFC\u822A", onClick: () => clientCtx?.layout.toggleSidebar(), children: "\u2630" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-rail-mark", children: "\u8D26" })] }));
    }
    const { tasks, selection, status } = state;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-sidebar", "aria-label": "\u4E3B\u5BFC\u822A\u4E0E\u4EFB\u52A1", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-brand", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-brand-mark", children: "\u8D26" }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-brand-name", children: "\u8D39\u7528\u5DE5\u4F5C\u53F0" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-brand-sub", children: "RMB \u00B7 AGENT WORKSPACE" })] })] }), (0, jsx_runtime_1.jsxs)("nav", { className: "rmb-nav", "aria-label": "\u4E1A\u52A1\u5BFC\u822A", children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-nav-label", children: "Workspace" }), MENUS.map((menu) => ((0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-nav-item", "aria-current": state.menu === menu.id ? 'page' : undefined, onClick: () => void store_1.workbench.openMenu(menu.id), children: menu.label }, menu.id)))] }), (0, jsx_runtime_1.jsxs)("section", { className: "rmb-tasks", "aria-label": "\u6211\u7684\u4EFB\u52A1", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-tasks-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u6211\u7684\u4EFB\u52A1" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-count", children: tasks.phase === 'ready' ? tasks.items.length : '–' }), (0, jsx_runtime_1.jsx)("button", { type: "button", onClick: () => void store_1.workbench.refreshTasks(), "aria-label": "\u5237\u65B0\u4EFB\u52A1\u6E05\u5355", children: "\u5237\u65B0" })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-new-row", children: [(state.formSpecs ?? [])
                                .filter((spec) => spec.creatable)
                                .map((spec) => ((0, jsx_runtime_1.jsxs)("button", { type: "button", className: "rmb-btn rmb-btn-primary rmb-btn-block", onClick: () => void store_1.workbench.startCreate(spec.objectType).catch((error) => store_1.workbench.sessionFailed(String(error))), children: ["+ ", spec.createLabel ?? spec.title] }, spec.objectType))), state.specError === null ? null : ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-task-hint", "data-tone": "error", children: ["\u8868\u5355\u89C4\u683C\u8BFB\u53D6\u5931\u8D25\uFF1A", state.specError] }))] }), tasks.phase === 'loading' && tasks.items.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-task-hint", children: "\u6B63\u5728\u8BFB\u53D6\u4EFB\u52A1\u2026" })) : null, tasks.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-task-hint", "data-tone": "error", children: ["\u4EFB\u52A1\u6E05\u5355\u8BFB\u53D6\u5931\u8D25\uFF1A", tasks.error, status.phase === 'ready' && status.value?.token.configured === false
                                ? '（host 没有配置助手令牌）'
                                : ''] })) : null, tasks.phase === 'ready' && tasks.items.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-task-hint", children: "\u5F53\u524D\u6CA1\u6709\u5728\u529E\u4EFB\u52A1\u3002" })) : null, (0, jsx_runtime_1.jsx)("nav", { className: "rmb-task-list", "aria-label": "\u4EFB\u52A1\u5217\u8868", children: tasks.items.map((task) => {
                            const active = selection.taskId === task.taskId;
                            const unsupported = !(0, store_1.isSupportedTask)(task);
                            return ((0, jsx_runtime_1.jsxs)("button", { type: "button", className: "rmb-task", "aria-current": active ? 'true' : undefined, onClick: () => void store_1.workbench.select(task.taskId), children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-task-kind", children: (0, store_1.taskTypeLabel)(task.taskType) }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-name", children: task.taskName || `任务 ${task.taskId}` }), task.description ? (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-sub", children: task.description }) : null, unsupported ? (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-note", children: "\u8BE5\u7C7B\u578B\u6682\u672A\u63A5\u5165\u8BE6\u60C5" }) : null] }, task.taskId));
                        }) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-foot", children: [status.phase === 'ready' && status.value?.ok
                        ? `DSH PROFILE · rmb-workspace · ${status.value.employeeName ?? status.value.accountId ?? '未知账号'}`
                        : 'DSH PROFILE · rmb-workspace', status.phase === 'ready' && status.value?.workspace.configured && status.value.workspace.path
                        ? ` · 工作区 ${status.value.workspace.path.split('/').pop()}`
                        : ''] }), props.renderSlot ? props.renderSlot('sidebar.settings', { wide: true }) : null, (0, jsx_runtime_1.jsxs)("div", { className: "rmb-user", children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-avatar", children: (status.phase === 'ready' ? (status.value?.employeeName ?? '').slice(0, 1) : '') || '账' }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-user-meta", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-user-name", children: status.phase === 'ready' && status.value?.employeeName
                                    ? status.value.employeeName
                                    : '未识别身份' }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-user-role", children: status.phase === 'ready' && status.value?.accountId
                                    ? `${status.value.accountId} · 令牌身份`
                                    : '等待 host 核实令牌' })] })] })] }));
}
/** 状态横幅：把「没配令牌」「令牌过期」「后端不通」「未挂载」分开说清。 */
function StatusBanners() {
    const state = useWorkbench();
    const { status } = state;
    if (status.phase === 'loading')
        return (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6 host \u72B6\u6001\u2026" });
    if (status.phase === 'error') {
        return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u8BFB\u4E0D\u5230\u5DE5\u4F5C\u53F0\u540E\u7AEF" }), (0, jsx_runtime_1.jsx)("p", { children: status.error }), (0, jsx_runtime_1.jsx)("p", { children: "\u9875\u9762\u4ECD\u53EF\u4F7F\u7528\u539F\u751F\u4F1A\u8BDD\uFF0C\u4F46\u4EFB\u52A1\u6E05\u5355\u4E0E\u7ED1\u5B9A\u4E0D\u53EF\u7528\u3002" })] }));
    }
    const value = status.value;
    // 工作区是启动配置：没配好就没有会话、@ 没有候选、助手读不了文件——先说清这一条
    if (value !== undefined && value.workspace !== undefined && !value.workspace.configured) {
        return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u672A\u914D\u7F6E\u5DE5\u4F5C\u533A\u76EE\u5F55" }), (0, jsx_runtime_1.jsx)("p", { children: value.workspace.error?.message
                        ?? '启动实例时设置 RMB_WORKSPACE_DIR（绝对路径，指向一个已存在的目录）。' }), (0, jsx_runtime_1.jsx)("p", { children: "\u672A\u914D\u7F6E\u65F6\u4E0D\u4F1A\u65B0\u5EFA\u4F1A\u8BDD\uFF08\u5426\u5219\u4F1A\u9759\u9ED8\u843D\u5728\u4ED3\u5E93\u6839\u4E0A\uFF09\uFF0C@ \u6CA1\u6709\u6587\u4EF6\u5019\u9009\uFF0C\u52A9\u624B\u4E5F\u8BFB\u4E0D\u4E86\u6587\u4EF6\u3002\u914D\u7F6E\u540E\u91CD\u542F\u5B9E\u4F8B\u5373\u53EF\u3002" })] }));
    }
    if (value === undefined || value.ok) {
        if (value !== undefined && value.ok && value.token.expired === true) {
            return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u52A9\u624B\u4EE4\u724C\u5DF2\u8FC7\u671F" }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u8FC7\u671F\u65F6\u95F4 ", value.token.expiresAt ?? '未知', "\u3002\u8BFB\u4E0E\u5199\u90FD\u4F1A\u5931\u8D25\uFF1B\u8BF7\u5230\u9875\u9762\u901A\u9053\u300C\u52A9\u624B\u63A5\u5165\u300D\u91CD\u65B0\u7B7E\u53D1\uFF0C \u7136\u540E\u91CD\u542F DSH \u5B9E\u4F8B\uFF08host \u53EA\u4ECE\u8FDB\u7A0B\u73AF\u5883\u8BFB\u53D6\u4EE4\u724C\uFF0C\u4E0D\u652F\u6301\u5728\u9875\u9762\u5185\u7EED\u671F\uFF09\u3002"] })] }));
        }
        return null;
    }
    if (value.token.invalid === true || (value.token.configured && value.error?.code === 'agent-token')) {
        return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u52A9\u624B\u4EE4\u724C\u5DF2\u5931\u6548" }), (0, jsx_runtime_1.jsx)("p", { children: value.error?.message ?? '令牌已过期或被撤销，读与写都会被拒绝。' }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u5230\u9875\u9762\u901A\u9053\u300C\u52A9\u624B\u63A5\u5165\u300D\u91CD\u65B0\u7B7E\u53D1\uFF0C\u7136\u540E\u8FD0\u884C ", (0, jsx_runtime_1.jsx)("code", { children: "scripts/rmb-workspace.sh reissue" }), "\uFF08\u6216\u91CD\u542F\u5BF9\u5E94 DSH \u5B9E\u4F8B\uFF09\uFF1Bhost \u53EA\u4ECE\u8FDB\u7A0B\u73AF\u5883\u8BFB\u53D6\u4EE4\u724C\uFF0C\u4E0D\u652F\u6301\u5728\u9875\u9762\u5185\u7EED\u671F\u3002"] })] }));
    }
    return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5DE5\u4F5C\u53F0\u540E\u7AEF\u672A\u5C31\u7EEA" }), (0, jsx_runtime_1.jsx)("p", { children: value.error?.message ?? '未知原因' }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u540E\u7AEF\uFF1A", value.backend, "\uFF08", value.serverNamespace, "\uFF09"] })] }));
}
/**
 * 助手的填表建议卡片。
 *
 * 两种情形共用一张卡：表单已经开着就「采用并填入」；表单没开（比如在草稿任务页说
 * 「修改金额到 4000」）就先「打开修改并填入」——打开的表单预填建议值，之后和新建时一样可改可存。
 * 字段名按 host 给的目标表单规格显示；规格里没有的键原样显示，不假装认识。
 */
function ProposalCard(props) {
    const fields = props.proposal.fields;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-proposal", role: "group", "aria-label": "\u52A9\u624B\u7684\u586B\u8868\u5EFA\u8BAE", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-proposal-title", children: props.blocked
                    ? '助手的填表建议（当前没有可填的表单）'
                    : props.canOpenEditor
                        ? `助手建议填写这张${props.spec === null ? '单据' : `「${props.spec.title}」`}（还没打开表单）`
                        : '助手的填表建议（还没填进表单）' }), (0, jsx_runtime_1.jsx)("ul", { className: "rmb-proposal-fields", children: Object.entries(fields).map(([key, value]) => ((0, jsx_runtime_1.jsxs)("li", { children: [props.spec?.fields.find((field) => field.key === key)?.label ?? key, "\uFF1A", value] }, key))) }), props.blocked ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8FD9\u4E9B\u5B57\u6BB5\u4E0D\u5C5E\u4E8E\u5F53\u524D\u663E\u793A\u7684\u8868\u5355\uFF1B\u5148\u6253\u5F00\u5BF9\u5E94\u8868\u5355\uFF08\u5982\u672C\u5355\u7684\u300C+ \u767B\u8BB0\u6D88\u8D39\u300D\uFF09\u518D\u91C7\u7528\u3002" })) : null, props.note === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: props.note }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: props.blocked, title: props.blocked ? '先在对应界面打开表单，再采用建议' : undefined, onClick: props.onApply, children: props.canOpenEditor ? '打开并填入' : '采用并填入' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: props.onDismiss, children: "\u5FFD\u7565" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u91C7\u7528\u53EA\u6539\u672C\u5730\u8868\u5355\uFF1B\u63D0\u4EA4\u5BA1\u6279\u4ECD\u8981\u4F60\u81EA\u5DF1\u6309\u3002" })] })] }));
}
/**
 * 助手的办理建议卡片。
 *
 * 与填表建议同档：卡片只说明「助手建议办什么、意见写什么、建议勾哪几笔流水」。
 * 点「展开办理」只是把建议填进办理框／就地原因框／匹配编辑器的勾选——不发任何业务请求，
 * 摘要与落锤仍由员工自己按。服务端此刻没给这个动作时按钮不给点：建议是按建议那一刻的
 * actions 给的，可能已过期。
 */
function ActionProposalCard(props) {
    const { proposal } = props;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-proposal", role: "group", "aria-label": "\u52A9\u624B\u7684\u529E\u7406\u5EFA\u8BAE", children: [(0, jsx_runtime_1.jsxs)("p", { className: "rmb-proposal-title", children: ["\u52A9\u624B\u5EFA\u8BAE\u300C", proposal.label, "\u300D\uFF08\u8FD8\u6CA1\u6267\u884C\uFF09"] }), (0, jsx_runtime_1.jsxs)("ul", { className: "rmb-proposal-fields", children: [proposal.comment === '' ? null : (0, jsx_runtime_1.jsx)("li", { children: proposal.comment }), proposal.statementIds.length === 0 ? null : ((0, jsx_runtime_1.jsxs)("li", { children: ["\u5EFA\u8BAE\u52FE\u9009\u6D41\u6C34\uFF1A", proposal.statementIds.map((id) => `#${id}`).join('、')] }))] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: props.offered === undefined, title: props.offered === undefined ? '服务端此刻没有给这个动作：先刷新这条任务' : undefined, onClick: props.onOpen, children: "\u5C55\u5F00\u529E\u7406" }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: props.onDismiss, children: "\u5FFD\u7565" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u5C55\u5F00\u53EA\u628A\u5EFA\u8BAE\u586B\u8FDB\u529E\u7406\u6846\uFF1B\u63D0\u4EA4\u4ECD\u8981\u4F60\u81EA\u5DF1\u6309\u3002" })] }), props.offered === undefined ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u670D\u52A1\u7AEF\u6B64\u523B\u6CA1\u6709\u7ED9\u8FD9\u4E2A\u52A8\u4F5C\uFF1A\u53EF\u80FD\u5DF2\u88AB\u529E\u7406\u6216\u72B6\u6001\u5DF2\u53D8\uFF0C\u5237\u65B0\u540E\u518D\u770B\u3002" })) : null] }));
}
/** 改稿/修订时的初值：按表单规格的字段从对象事实里取，不写死字段名。 */
function initialOf(spec, detail) {
    const facts = (detail?.detail ?? {});
    const initial = {};
    for (const field of spec.fields) {
        const value = facts[field.key];
        initial[field.key] = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    }
    return initial;
}
/** 申请金额：后端给十进制字符串，这里只格式化，不改口径。 */
function applicationAmount(facts) {
    const amount = typeof facts.amount === 'string' ? facts.amount.trim() : '';
    if (amount === '')
        return '金额未知';
    const numeric = Number(amount);
    const shown = Number.isFinite(numeric)
        ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : amount;
    const currency = typeof facts.currency === 'string' && facts.currency.trim() !== '' ? facts.currency : 'CNY';
    return `${shown} ${currency}`;
}
function applicationStatus(facts) {
    const raw = typeof facts.status === 'string' ? facts.status.trim() : '';
    if (raw === '')
        return '状态未知';
    return renderers_1.APPLICATION_STATUS[raw] ?? raw;
}
/** 引用标签只供人核对；发送时 host 会按 id 重读，不以这段文字作为事实。 */
function applicationRefLabel(facts) {
    const purpose = typeof facts.purpose === 'string' && facts.purpose.trim() !== '' ? facts.purpose.trim() : `申请 #${facts.id}`;
    return `${purpose} · ${applicationAmount(facts)}`;
}
function applicationReference(facts) {
    return { objectType: 'expenseApplication', objectId: facts.id, label: applicationRefLabel(facts) };
}
/**
 * 备用金申请浏览页（只读）。
 *
 * 列表与详情是两次独立读取：点开一笔不重新拉列表，退回来也不重新请求。
 * 页面上没有任何写业务的动作——真提交仍走办理或页面通道。
 */
function ApplicationBrowse() {
    const state = useWorkbench();
    const list = state.applications;
    const detail = state.applicationDetail;
    const references = store_1.workbench.currentReferences();
    const isReferenced = (applicationId) => references.some((item) => item.objectType === 'expenseApplication' && item.objectId === applicationId);
    const toggleReference = (facts) => store_1.workbench.toggleReference(applicationReference(facts));
    if (detail.phase !== 'idle') {
        return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-detail-head", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => {
                                // 直接打开的详情背后可能还没有列表：退回时补读第一页，别把空缓存说成「暂无申请」
                                if (list.phase === 'idle')
                                    void store_1.workbench.openApplications(0);
                                else
                                    store_1.workbench.closeApplication();
                            }, children: "\u2190 \u8FD4\u56DE\u5217\u8868" }), (0, jsx_runtime_1.jsxs)("span", { className: "rmb-muted", children: ["\u7533\u8BF7 #", detail.applicationId] }), detail.phase === 'ready' && detail.application !== undefined ? ((0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-ref-toggle", "aria-pressed": isReferenced(detail.application.id), onClick: () => {
                                if (detail.application !== undefined)
                                    toggleReference(detail.application);
                            }, children: isReferenced(detail.application.id) ? '移出提问' : '就此提问' })) : null] }), detail.phase === 'loading' ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u7533\u8BF7\u8BE6\u60C5\u2026" }) : null, detail.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u7533\u8BF7\u8BE6\u60C5\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: detail.error }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: detail.applicationId === null, onClick: () => {
                                    if (detail.applicationId !== null)
                                        void store_1.workbench.openApplication(detail.applicationId);
                                }, children: "\u91CD\u8BD5" }) })] })) : null, detail.phase === 'ready' && detail.application !== undefined ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(renderers_1.DetailCard, { objectType: "expenseApplication", facts: detail.application, blockedReason: null }), (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u4E8B\u5B9E\u8BFB\u53D6\u4E8E ", clockOf(detail.asOf ?? null), "\uFF1B\u8FD9\u91CC\u53EA\u8BFB\uFF0C\u4E0D\u6539\u53D8\u7533\u8BF7\u72B6\u6001\u3002"] })] })) : null] }));
    }
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-browse-head", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u5907\u7528\u91D1\u7533\u8BF7" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u53EA\u663E\u793A\u672C\u4EBA\u53EF\u89C1\u7684\u7533\u8BF7\uFF1B\u9009\u4E2D\u300C\u5C31\u6B64\u63D0\u95EE\u300D\u4E0D\u4F1A\u81EA\u52A8\u53D1\u9001" }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: list.phase === 'loading', onClick: () => void store_1.workbench.openApplications(list.page, list.size), children: "\u5237\u65B0" })] }), list.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u7533\u8BF7\u5217\u8868\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: list.error }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.openApplications(list.page, list.size), children: "\u91CD\u8BD5" }) })] })) : null, list.phase === 'loading' && list.items.length === 0 ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u7533\u8BF7\u5217\u8868\u2026" }) : null, list.phase !== 'error' && list.items.length > 0 ? ((0, jsx_runtime_1.jsx)("div", { className: "rmb-list", "aria-label": "\u5907\u7528\u91D1\u7533\u8BF7\u5217\u8868", children: list.items.map((item) => ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-list-row", children: [(0, jsx_runtime_1.jsxs)("button", { type: "button", className: "rmb-list-open", onClick: () => void store_1.workbench.openApplication(item.id), children: [(0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-main", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-list-purpose", children: typeof item.purpose === 'string' && item.purpose.trim() !== '' ? item.purpose : `申请 #${item.id}` }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-amount", children: applicationAmount(item) })] }), (0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-sub", children: [(0, jsx_runtime_1.jsx)("span", { children: applicationStatus(item) }), (0, jsx_runtime_1.jsxs)("span", { children: ["#", item.id] }), typeof item.submittedAt === 'string' && item.submittedAt !== '' ? ((0, jsx_runtime_1.jsxs)("span", { children: ["\u63D0\u4EA4\u4E8E ", clockOf(item.submittedAt)] })) : null] })] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-ref-toggle", "aria-pressed": isReferenced(item.id), onClick: () => toggleReference(item), children: isReferenced(item.id) ? '移出提问' : '就此提问' })] }, item.id))) })) : null, list.phase === 'ready' && list.items.length === 0 ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u672C\u4EBA\u540D\u4E0B\u6682\u65E0\u5907\u7528\u91D1\u7533\u8BF7\u3002" }) : null, list.phase !== 'error' && (list.page > 0 || list.hasMore) ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-pager", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: list.page === 0 || list.phase === 'loading', onClick: () => void store_1.workbench.openApplications(list.page - 1, list.size), children: "\u4E0A\u4E00\u9875" }), (0, jsx_runtime_1.jsxs)("span", { children: ["\u7B2C ", list.page + 1, " \u9875"] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: !list.hasMore || list.phase === 'loading', onClick: () => void store_1.workbench.openApplications(list.page + 1, list.size), children: "\u4E0B\u4E00\u9875" }), (0, jsx_runtime_1.jsxs)("span", { children: ["\u6BCF\u9875 ", list.size, " \u6761 \u00B7 \u4E0D\u663E\u793A\u603B\u6570\uFF0C\u7FFB\u5230\u6CA1\u6709\u4E3A\u6B62"] })] })) : null, list.asOf !== undefined ? (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u5217\u8868\u8BFB\u53D6\u4E8E ", clockOf(list.asOf)] }) : null] }));
}
const INVOICE_STATUS = {
    admitted: '已准入',
    rejected: '被拒',
    received: '待验',
};
function datePartOf(value) {
    if (value === null || value === '')
        return '日期未知';
    return value.slice(0, 10);
}
function moneyOf(amount, currency) {
    if (amount === null || amount === '')
        return '金额未知';
    return `${String(amount)} ${currency ?? ''}`.trim();
}
function buyerPrefill(company) {
    if (company === null || !company.configured)
        return {};
    const fill = {};
    if (company.fullName !== null)
        fill.buyerName = company.fullName;
    if (company.taxpayerNo !== null)
        fill.buyerTaxpayerNo = company.taxpayerNo;
    return fill;
}
/** 重验初值：票面字段取票据事实，购买方回到公司登记（票据事实里没有购买方）。 */
function initialOfInvoice(item, company) {
    const initial = buyerPrefill(company);
    if (item === null)
        return initial;
    return {
        ...initial,
        invoiceNo: item.invoiceNo ?? '',
        invoiceCode: item.invoiceCode ?? '',
        issuedAt: item.issuedAt === null ? '' : item.issuedAt.slice(0, 10),
        faceAmount: item.faceAmount === null ? '' : String(item.faceAmount),
    };
}
/**
 * 收票（UC-16-01）：本人票据板 + 收票/重验表单。
 *
 * 验真与准入判定都在服务端；这里只摆事实、收票面。新票按「验真并收票」落库，
 * 被拒票可纠正票面后「纠正后重验」。抬头与税号默认取公司登记，未配置时如实提示。
 */
function InvoiceBoard() {
    const state = useWorkbench();
    const board = state.invoiceBoard;
    const editing = state.invoiceEditing;
    const spec = (state.formSpecs ?? []).find((item) => item.objectType === 'invoice') ?? null;
    const editingItem = editing === null || editing.id === null
        ? null
        : (board.items.find((item) => item.id === editing.id) ?? null);
    const company = board.company;
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-browse-head", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u6536\u7968" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u9A8C\u771F\u4E0E\u51C6\u5165\u7531\u670D\u52A1\u7AEF\u5224\u5B9A\uFF1B\u7968\u9762\u7EA0\u6B63\u540E\u53EF\u91CD\u9A8C" }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: board.phase === 'loading', onClick: () => void store_1.workbench.openInvoices(), children: "\u5237\u65B0" }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: editing !== null, onClick: () => store_1.workbench.startInvoiceIntake(), children: "+ \u6536\u7968" })] }), company !== null && !company.configured ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u516C\u53F8\u767B\u8BB0\u672A\u914D\u7F6E" }), (0, jsx_runtime_1.jsx)("p", { children: "\u5F00\u7968\u62AC\u5934\u4E0E\u7A0E\u53F7\u8FD8\u6CA1\u767B\u8BB0\uFF1A\u6536\u7968\u4E0E\u63D0\u4EA4\u90FD\u4F1A\u88AB\u62D2\uFF1B\u8BF7\u5148\u5230\u9875\u9762\u901A\u9053\u8865\u5168\u516C\u53F8\u767B\u8BB0\u3002" })] })) : null, state.invoiceNote === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: state.invoiceNote }), editing === null ? null : spec === null ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u5BF9\u8C61\u7C7B\u578B\u300Cinvoice\u300D\u6CA1\u6709\u53EF\u7F16\u8F91\u8868\u5355\u3002" })) : ((0, jsx_runtime_1.jsx)(object_form_1.ObjectForm, { spec: spec, options: null, initial: editing.id === null ? buyerPrefill(company) : initialOfInvoice(editingItem, company), pendingFill: state.pendingFill, onFillResult: (result) => void store_1.workbench.reportFill(result), saveLabel: editing.id === null ? '验真并收票' : '纠正后重验', onSave: (material) => store_1.workbench.saveInvoice(material), onCancel: () => store_1.workbench.closeInvoiceEditor() }, `invoice:${editing.id ?? 'new'}`)), state.fillNote === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: state.fillNote }), board.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u7968\u636E\u677F\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: board.error }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.openInvoices(), children: "\u91CD\u8BD5" }) })] })) : null, board.phase === 'loading' && board.items.length === 0 ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u7968\u636E\u677F\u2026" }) : null, board.phase !== 'error' && board.items.length > 0 ? ((0, jsx_runtime_1.jsx)("div", { className: "rmb-list", "aria-label": "\u672C\u4EBA\u7968\u636E", children: board.items.map((item) => ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-list-row", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-list-open", children: [(0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-main", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-list-purpose", children: item.invoiceNo ?? `票据 #${item.id}` }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-amount", children: moneyOf(item.faceAmount, item.faceCurrency) })] }), (0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-sub", children: [(0, jsx_runtime_1.jsx)("span", { children: item.status === null ? '状态未知' : (INVOICE_STATUS[item.status] ?? item.status) }), (0, jsx_runtime_1.jsx)("span", { children: datePartOf(item.issuedAt) }), item.invoiceCode ? (0, jsx_runtime_1.jsxs)("span", { children: ["\u4EE3\u7801 ", item.invoiceCode] }) : null, item.occupied ? (0, jsx_runtime_1.jsx)("span", { children: "\u5DF2\u88AB\u62A5\u9500\u5355\u5360\u7528" }) : null] }), item.status === 'rejected' && item.rejectionReason ? ((0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-sub", children: ["\u88AB\u62D2\u539F\u56E0\uFF1A", item.rejectionReason] })) : null] }), item.status === 'rejected' ? ((0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-ref-toggle", disabled: editing !== null, onClick: () => {
                                try {
                                    store_1.workbench.startInvoiceRecheck(item.id);
                                }
                                catch (error) {
                                    store_1.workbench.sessionFailed(messageOf(error));
                                }
                            }, children: "\u7EA0\u6B63\u540E\u91CD\u9A8C" })) : null] }, item.id))) })) : null, board.phase === 'ready' && board.items.length === 0 ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u672C\u4EBA\u540D\u4E0B\u6682\u65E0\u7968\u636E\u3002" }) : null, board.asOf === undefined ? null : (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u7968\u636E\u8BFB\u53D6\u4E8E ", clockOf(board.asOf)] })] }));
}
/**
 * 消费登记（UC-02-01）：登记在会话绑定的草稿报销单上。
 *
 * 消费必须属于一张报销单，`filingId` 由 host 按任务锚定，界面给不了；
 * 登记后它成为本单明细候选，一旦被征召成行就不能改、不能作废。
 */
function EntryIntakeCard() {
    const state = useWorkbench();
    const board = state.entryBoard;
    const spec = (state.formSpecs ?? []).find((item) => item.objectType === 'expenseEntry') ?? null;
    const pool = board.entries;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u6D88\u8D39\u767B\u8BB0\uFF08\u767B\u8BB0\u5230\u672C\u5355\uFF09" }), (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u6D88\u8D39\u5FC5\u987B\u767B\u8BB0\u5728\u672C\u5355\uFF1A\u767B\u8BB0\u540E\u5B83\u6210\u4E3A\u8FD9\u5F20\u62A5\u9500\u5355\u7684\u660E\u7EC6\u5019\u9009\uFF1B\u4E00\u65E6\u88AB\u5F81\u53EC\u6210\u660E\u7EC6\u884C\uFF0C\u5C31\u4E0D\u80FD\u6539\u3001\u4E0D\u80FD\u4F5C\u5E9F\u3002" }), board.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u672C\u5355\u6D88\u8D39\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: board.error }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.loadEntryBoard(), children: "\u91CD\u8BD5" }) })] })) : null, board.phase === 'loading' && pool === undefined ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u672C\u5355\u6D88\u8D39\u2026" }) : null, pool !== undefined && pool.ok === false ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u672C\u5355\u6D88\u8D39\u8BFB\u4E0D\u5230\uFF1A", pool.message] })) : null, pool !== undefined && pool.ok && pool.items.length > 0 ? ((0, jsx_runtime_1.jsx)("ul", { className: "rmb-filing-list", "aria-label": "\u672C\u5355\u5DF2\u767B\u8BB0\u7684\u6D88\u8D39", children: pool.items.map((entry) => ((0, jsx_runtime_1.jsxs)("li", { children: [(0, jsx_runtime_1.jsxs)("span", { children: [datePartOf(entry.occurredAt), " \u00B7 ", moneyOf(entry.amount, entry.currency), " \u00B7 ", entry.scene ?? '场景未填', " /", ' ', entry.expenseType ?? '类型未填', " / ", entry.paymentMethod ?? '支付方式未填'] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: entry.used ? '已成明细行' : '可作明细' })] }, entry.id))) })) : null, pool !== undefined && pool.ok && pool.items.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u672C\u5355\u8FD8\u6CA1\u6709\u767B\u8BB0\u6D88\u8D39\u3002" })) : null, state.entryFormOpen ? (spec === null ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u5BF9\u8C61\u7C7B\u578B\u300CexpenseEntry\u300D\u6CA1\u6709\u53EF\u7F16\u8F91\u8868\u5355\u3002" })) : ((0, jsx_runtime_1.jsx)(object_form_1.ObjectForm, { spec: spec, options: null, initial: {}, pendingFill: state.pendingFill, onFillResult: (result) => void store_1.workbench.reportFill(result), saveLabel: "\u767B\u8BB0\u6D88\u8D39", onSave: (material) => store_1.workbench.saveEntry(material), onCancel: () => store_1.workbench.closeEntryIntake() }, "expenseEntry:new"))) : ((0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => {
                        try {
                            store_1.workbench.startEntryIntake();
                        }
                        catch (error) {
                            store_1.workbench.sessionFailed(messageOf(error));
                        }
                    }, children: "+ \u767B\u8BB0\u6D88\u8D39" }) }))] }));
}
function WorkbenchPanel(props) {
    const state = useWorkbench();
    const { selection, tasks, status } = state;
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [historyOpen, setHistoryOpen] = (0, react_1.useState)(false);
    const [pendingAction, setPendingAction] = (0, react_1.useState)(null);
    /** 人工匹配的流水组：重试确认时必须带同一组，不能第二次再挑。 */
    const [pendingStatementIds, setPendingStatementIds] = (0, react_1.useState)(null);
    const [comment, setComment] = (0, react_1.useState)('');
    const [confirmBusy, setConfirmBusy] = (0, react_1.useState)(false);
    const [confirmError, setConfirmError] = (0, react_1.useState)(null);
    const [pendingAbandon, setPendingAbandon] = (0, react_1.useState)(false);
    const [abandonReason, setAbandonReason] = (0, react_1.useState)('');
    /**
     * 助手建议勾选的流水：只交给匹配编辑器预选，不发任何业务请求。
     * `seq` 每次加一，同一条建议重复展开也能重新套用。
     */
    const [matchSelection, setMatchSelection] = (0, react_1.useState)(null);
    /** 采用填表建议失败时的说明；换一条提案就清掉。 */
    const [proposalNote, setProposalNote] = (0, react_1.useState)(null);
    const proposalId = state.proposal?.proposalId ?? null;
    (0, react_1.useEffect)(() => {
        setProposalNote(null);
    }, [proposalId]);
    const [refQuestion, setRefQuestion] = (0, react_1.useState)('');
    const [refBusy, setRefBusy] = (0, react_1.useState)(false);
    const [refError, setRefError] = (0, react_1.useState)(null);
    const [refNote, setRefNote] = (0, react_1.useState)(null);
    // 换任务就清掉面板本地的「正在办什么」：待确认动作、备注、作废原因都属于上一条任务
    (0, react_1.useEffect)(() => {
        setPendingAction(null);
        setPendingStatementIds(null);
        setComment('');
        setConfirmError(null);
        setPendingAbandon(false);
        setAbandonReason('');
        setMatchSelection(null);
    }, [selection.taskId]);
    const Provider = props.SessionProvider;
    const renderFactory = props.renderFactorySlot;
    const task = tasks.items.find((item) => item.taskId === selection.taskId);
    const detail = selection.detail;
    // 会话引用：跟随 store 里的 sessionId（换任务/换历史会话都只是换它）
    const session = (0, session_1.useSessionReference)(clientCtx, state.sessionId ?? state.pageSessionId, (0, react_1.useCallback)((message) => store_1.workbench.sessionFailed(message), []));
    const referenceSessionId = state.sessionId ?? state.pageSessionId;
    // 异步发送完成后要确认还停在同一会话；闭包里的 referenceSessionId 不会跟着切换更新
    const referenceSessionIdRef = (0, react_1.useRef)(referenceSessionId);
    referenceSessionIdRef.current = referenceSessionId;
    // 换会话就是换一份待发引用：问题草稿与上一轮提示都不跟过去
    (0, react_1.useEffect)(() => {
        setRefQuestion('');
        setRefError(null);
        setRefNote(null);
    }, [referenceSessionId]);
    // 开表单或打开浏览页时如果还没有会话，就建一条「页面会话」：
    // 可以边聊边看/边填，不绑定任何任务（助手通过它做导航与提问）。
    // 工作区没配置时不建：会话的 cwd 会悄悄落到进程目录（仓库根），那正是要避免的静默错答案。
    (0, react_1.useEffect)(() => {
        const ctx = clientCtx;
        if (ctx === null)
            return;
        if (state.editing === null && state.menu !== 'advances' && state.menu !== 'invoices' && state.menu !== 'invoices-import' && state.menu !== 'statements')
            return;
        if (state.sessionId !== null || state.pageSessionId !== null)
            return;
        const target = sessionTargetOf(state.status);
        if (target === null)
            return;
        void ctx.sessions
            .create(target)
            .then((created) => store_1.workbench.setPageSession(String(created)))
            .catch(() => {
            // 建不出来就只是没有会话可用，不影响浏览或填表
        });
    }, [state.editing, state.menu, state.sessionId, state.pageSessionId, state.status]);
    const startNewSession = (0, react_1.useCallback)(async () => {
        const ctx = clientCtx;
        const taskId = selection.taskId;
        if (!ctx || taskId === null || busy)
            return;
        const target = sessionTargetOf(state.status);
        if (target === null) {
            store_1.workbench.sessionFailed('未配置工作区目录：不能新建会话（启动实例时设置 RMB_WORKSPACE_DIR）');
            return;
        }
        const version = store_1.workbench.selectionVersion();
        setBusy(true);
        try {
            const created = await ctx.sessions.create(target);
            const sessionId = String(created);
            const response = await (0, api_1.bindSession)(taskId, sessionId);
            // 绑定照旧记账；但员工已经切走时，不能把这条会话显示到当前任务旁边
            store_1.workbench.updateBinding(response.binding);
            if (store_1.workbench.selectionVersion() !== version)
                return;
            store_1.workbench.showSession(sessionId);
            setHistoryOpen(false);
        }
        catch (error) {
            if (store_1.workbench.selectionVersion() === version) {
                store_1.workbench.sessionFailed(`新建会话失败：${messageOf(error)}`);
            }
        }
        finally {
            setBusy(false);
        }
    }, [busy, selection.taskId, state.status]);
    const actions = detail === undefined ? [] : (0, renderers_1.actionsOf)(detail.detail);
    const specs = state.formSpecs ?? [];
    /** 这条任务的对象类型有没有可编辑表单（没有就不给「修改」入口，不假装能改）。 */
    const taskSpec = detail?.objectType == null ? null : (specs.find((spec) => spec.objectType === detail.objectType) ?? null);
    /** 这条任务的申请对象能不能在工作台里改（草稿 / 驳回后修订）。 */
    const draftMode = actions.some((item) => item.action === 'revise') ? 'revise' : 'update';
    const editable = taskSpec !== null && actions.some((item) => item.action === 'update' || item.action === 'revise');
    /** 正在编辑的表单规格；类型没登记就如实说明。 */
    const editingSpec = state.editing === null ? null : (specs.find((spec) => spec.objectType === state.editing?.objectType) ?? null);
    /**
     * 提案的落点：采用后要填的是提案自己的对象类型，不是当前这条任务的申请表单。
     *
     * 之前只看「这条任务能不能改申请」，于是消费登记/收票建议在报销填报页点「采用并填入」
     * 只会设一个没人消费的 pendingFill——静默无反应。这里先判断提案对应的表单开着没有，
     * 关着再由卡片按目标把表单打开。
     */
    const proposalObjectType = state.proposal?.objectType ?? null;
    const proposalFormOpen = proposalObjectType === null
        ? false
        : proposalObjectType === 'expenseEntry'
            ? state.entryFormOpen
            : proposalObjectType === 'invoice'
                ? state.invoiceEditing !== null
                : state.editing !== null && state.editing.objectType === proposalObjectType;
    const filingTask = detail?.objectType === 'advanceFiling' || detail?.objectType === 'directFiling';
    const proposalCanOpen = proposalObjectType === null
        ? false
        : proposalObjectType === 'expenseEntry'
            ? filingTask && state.sessionId !== null
            : proposalObjectType === 'invoice'
                ? true
                : editable && state.editing === null;
    const proposalBlocked = !proposalFormOpen && !proposalCanOpen;
    /**
     * 「草稿交给助手」（§3.4）：只发员工勾选的字段，正文与校验都在 host。
     *
     * 三步是有意的：host 先核对对象归属、按白名单清洗并生成带「未保存」标识的正文；
     * 浏览器再把这段正文原样送进会话（`beginSubmission` 先落本地回显，`prompt` 用同一个
     * requestId 送达）。浏览器不自己拼措辞，也不会顺手把整张表单发出去。
     */
    const sendDraft = (0, react_1.useCallback)(async (fields) => {
        const sessionId = state.sessionId ?? state.pageSessionId;
        const editing = state.editing;
        const reference = session;
        if (editing === null)
            throw new Error('表单已经关闭，没有可发送的草稿');
        if (sessionId === null || reference === null)
            throw new Error('会话还没准备好，稍后再试');
        const handoff = await (0, api_1.sendDraftHandoff)({ sessionId, objectId: editing.objectId, fields });
        const binding = await reference.ready;
        const handle = binding.session.beginSubmission({ mode: 'queue', text: handoff.text, attachments: [] });
        try {
            const admitted = await binding.session.prompt([{ type: 'text', text: handoff.text }], 'queue', undefined, handle.requestId);
            if (!admitted.ok)
                throw new Error(`助手没收到：${admitted.error.message}`);
        }
        catch (failure) {
            handle.abandon();
            throw failure;
        }
        const labelOfKey = (key) => editingSpec?.fields.find((field) => field.key === key)?.label ?? key;
        const sent = Object.entries(handoff.fields).map(([key, value]) => `${labelOfKey(key)} ${value}`);
        const dropped = Object.keys(fields)
            .filter((key) => handoff.fields[key] === undefined)
            .map(labelOfKey);
        return (`已发给助手（未保存）：${sent.join('、')}` +
            (dropped.length > 0 ? `；没发出去（空或格式不对）：${dropped.join('、')}` : ''));
    }, [state.sessionId, state.pageSessionId, state.editing, session, editingSpec]);
    const pendingReferences = store_1.workbench.currentReferences();
    /**
     * 「引用提问」：问题与所选申请一起作为同一条用户消息。
     *
     * host 先按当前身份逐条重读、核对绑定范围并生成正文；浏览器只把正文原样送进会话。
     * 发送失败保留待发引用；发送成功才清——不能让员工以为已经问出去了。
     */
    const sendReferenceQuestion = async () => {
        const sessionId = state.sessionId ?? state.pageSessionId;
        const sessionKey = referenceSessionId;
        const sessionRef = session;
        const references = store_1.workbench.currentReferences();
        const question = refQuestion.trim();
        if (sessionId === null || sessionRef === null) {
            setRefError('会话还没准备好，稍后再试');
            return;
        }
        if (references.length === 0) {
            setRefError('先从列表或详情里选一笔申请');
            return;
        }
        if (question === '') {
            setRefError('先写下要问的问题');
            return;
        }
        setRefBusy(true);
        setRefError(null);
        setRefNote(null);
        try {
            const handoff = await (0, api_1.composeReferenceQuestion)({
                sessionId,
                question,
                references: references.map((item) => ({ objectType: item.objectType, objectId: item.objectId })),
            });
            const binding = await sessionRef.ready;
            const handle = binding.session.beginSubmission({ mode: 'queue', text: handoff.text, attachments: [] });
            try {
                const admitted = await binding.session.prompt([{ type: 'text', text: handoff.text }], 'queue', undefined, handle.requestId);
                if (!admitted.ok)
                    throw new Error(`助手没收到：${admitted.error.message}`);
            }
            catch (failure) {
                handle.abandon();
                throw failure;
            }
            // 只结算这一次发出去的引用；等待期间新选的、以及新输入的问题都保留
            store_1.workbench.settleSentReferences(sessionId, references);
            setRefQuestion((current) => (current.trim() === question ? '' : current));
            if (referenceSessionIdRef.current === sessionKey) {
                setRefNote(`已发出：引用 ${handoff.references.length} 笔申请` +
                    (handoff.dropped.length > 0 ? `；${handoff.dropped.length} 笔不可读，未写入消息` : ''));
            }
        }
        catch (error) {
            if (referenceSessionIdRef.current === sessionKey)
                setRefError(messageOf(error));
        }
        finally {
            setRefBusy(false);
        }
    };
    /** 审批类动作后端要求审批意见，界面先拦住，别让人点了才看到报错。 */
    const needsComment = pendingAction !== null && ['approve', 'reject', 'approveFiling', 'rejectFiling'].includes(pendingAction.action);
    /** 工作台里能直接落锤的动作（与 host 的 CONFIRM_CALLS 对齐）。 */
    const CONFIRMABLE_ACTIONS = [
        'approve',
        'reject',
        'approveFiling',
        'rejectFiling',
        'declare',
        'submit',
        'submitAdvanceFiling',
        'initiateRefund',
        'declareRefund',
        'matchAuto',
        'matchManual',
    ];
    /** 需要人填文字、且这段文字会进业务记录的动作（意见/说明）。 */
    const INPUT_ACTIONS = ['approve', 'reject', 'approveFiling', 'rejectFiling'];
    /** 会打开表单的动作。 */
    const FORM_ACTIONS = ['update', 'revise'];
    /** 就地处理、不弹确认框的动作。 */
    const INLINE_ACTIONS = ['abandon', 'abandonAdvanceFiling'];
    /**
     * 报销填报里**由上方编辑器负责**的动作：选票、配对、保存整单。
     *
     * 编辑器已经把它们做成一个整体（配对随「保存整单」写，单独调 pair/unpair 会被下一次整单保存冲掉），
     * 所以办理区不再重复给按钮——否则员工会以为点了就生效。
     */
    const FILING_EDITOR_ACTIONS = [
        'selectAdvanceFilingEvidence',
        'pairAdvanceFilingEvidence',
        'unpairAdvanceFilingEvidence',
        'removeAdvanceFilingEvidence',
        'saveAdvanceFiling',
    ];
    const filingEditor = state.filing.editor ?? null;
    const filingEditorShown = detail?.objectType === 'advanceFiling' && filingEditor !== null;
    /**
     * 流水匹配的两个动作由上方匹配编辑器负责（要先看候选、勾流水）。
     * 办理区不再重复给按钮——否则员工不知道「人工匹配」用的是哪几笔。
     */
    const MATCH_EDITOR_ACTIONS = ['matchAuto', 'matchManual'];
    const matchEditing = detail?.objectType === 'fundArrangement' &&
        actions.some((action) => MATCH_EDITOR_ACTIONS.includes(action.action));
    const matchEditor = state.match.editor ?? null;
    const visibleActions = filingEditorShown
        ? actions.filter((action) => !FILING_EDITOR_ACTIONS.includes(action.action))
        : matchEditing
            ? actions.filter((action) => !MATCH_EDITOR_ACTIONS.includes(action.action))
            : actions;
    /** 明细草稿有未保存改动时先拦下提交：否则员工会以为那些行已经保存过了。 */
    const blockedByDirty = (name) => name === 'submitAdvanceFiling' && state.filing.dirty;
    const isSupportedAction = (name) => {
        // 表单类动作要求这个对象类型有可编辑表单（host 规格里登记过），否则不假装能改
        if (FORM_ACTIONS.includes(name))
            return taskSpec !== null;
        return CONFIRMABLE_ACTIONS.includes(name) || INLINE_ACTIONS.includes(name);
    };
    /** 这个动作能不能在工作台内落锤（与 host 的 CONFIRM_CALLS 对齐）。 */
    const canConfirmHere = pendingAction !== null && CONFIRMABLE_ACTIONS.includes(pendingAction.action);
    const commentLabel = needsComment ? '审批意见（必填）' : pendingAction?.action === 'declare' ? '备注（可留空）' : '说明（可留空）';
    const binding = selection.binding;
    const sessions = binding?.sessions ?? [];
    const title = selection.phase === 'ready' && detail !== undefined
        ? `${(0, store_1.taskTypeLabel)(detail.task.taskType)} · ${detail.task.taskName}`
        : state.menu === null || state.menu === 'overview'
            ? '工作概览'
            : MENUS.find((menu) => menu.id === state.menu)?.label ?? '工作台';
    /**
     * 落锤的唯一入口。
     *
     * 两次调用是刻意的：第一次拿服务端摘要（不执行），第二次带 Host 句柄才执行。
     * 摘要是服务端**在那一刻**按对象事实生成的，界面不能改写——它保证「要执行什么被摊开」；
     * 后端确认凭据只在 Host 进程里，浏览器只拿一次性句柄，见计划 §4 的诚实说明。
     */
    const confirmFor = async (action, commentText, statementIds) => {
        if (confirmBusy)
            return;
        setConfirmBusy(true);
        setConfirmError(null);
        try {
            await store_1.workbench.confirm(action, commentText === '' ? undefined : commentText, state.confirmation?.confirmationId ?? undefined, statementIds);
            // 只拿到待确认摘要时**不能**收起确认框：下一步要把摘要摆出来让人点「确认并执行」
            if (store_1.workbench.getState().confirmation === null) {
                setPendingAction(null);
                setPendingStatementIds(null);
                setComment('');
            }
        }
        catch (error) {
            setConfirmError(messageOf(error));
        }
        finally {
            setConfirmBusy(false);
        }
    };
    const runConfirm = async () => {
        if (pendingAction === null)
            return;
        await confirmFor(pendingAction.action, comment.trim(), pendingStatementIds ?? undefined);
    };
    /**
     * 匹配编辑器的入口：把「哪个动作 + 哪几笔流水」固定下来，再走同一个确认通道。
     * 动作是否仍被服务端提供由确认通道重新核对；`statementIds` 会跟着重试一起带过去。
     */
    const startMatch = async (action, statementIds) => {
        const offered = actions.find((item) => item.action === action);
        if (offered === undefined)
            throw new Error('服务端此刻没有给这个动作：可能已被办理或状态已变');
        setPendingAction(offered);
        setPendingStatementIds(statementIds);
        setComment('');
        setConfirmError(null);
        store_1.workbench.closeConfirmation();
        await confirmFor(action, '', statementIds);
    };
    return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-panel", "aria-label": "\u4E1A\u52A1\u5185\u5BB9", "data-task-id": selection.taskId ?? '', children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-panel-head", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-panel-title", children: title }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-panel-sub", children: selection.phase === 'selecting'
                                    ? '正在读取任务详情与会话…'
                                    : selection.phase === 'error'
                                        ? '任务读取失败'
                                        : detail !== undefined
                                            ? `任务 ${detail.task.taskId}${detail.task.status ? ` · ${statusLabel(detail.task.status)}` : ''}`
                                            : state.menu === 'advances'
                                                ? '只读浏览 · 不改变申请状态'
                                                : state.menu === 'invoices'
                                                    ? '收票验真 · 提交由你按'
                                                    : state.menu === 'invoices-import'
                                                        ? '整批导入 · 确认由你按'
                                                        : state.menu === 'statements'
                                                            ? '整批导入 · 确认由你按'
                                                            : '从左侧选择一个任务' })] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", "aria-pressed": !state.chatCollapsed, onClick: () => store_1.workbench.toggleChat(), children: state.chatCollapsed ? '显示会话' : '收起会话' })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-panel-body", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-main-col", children: [(0, jsx_runtime_1.jsx)(StatusBanners, {}), selection.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u4EFB\u52A1\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: selection.error }), (0, jsx_runtime_1.jsx)("p", { children: "\u8FD9\u4E0D\u4EE3\u8868\u4EFB\u52A1\u5DF2\u5B8C\u6210\uFF1B\u53EF\u80FD\u662F\u65E0\u6743\u9650\u3001\u5DF2\u7ED3\u675F\u6216\u540E\u7AEF\u4E0D\u53EF\u8FBE\u3002" })] })) : null, selection.phase === 'selecting' ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u4EFB\u52A1\u8BE6\u60C5\u2026" }) : null, selection.phase === 'idle' && state.menu === 'advances' ? (0, jsx_runtime_1.jsx)(ApplicationBrowse, {}) : null, selection.phase === 'idle' && state.menu === 'invoices' ? (0, jsx_runtime_1.jsx)(InvoiceBoard, {}) : null, selection.phase === 'idle' && state.menu === 'invoices-import' ? (0, jsx_runtime_1.jsx)(invoice_import_1.InvoiceImport, {}) : null, selection.phase === 'idle' && state.menu === 'statements' ? (0, jsx_runtime_1.jsx)(statement_import_1.StatementImport, {}) : null, state.proposal === null ? null : ((0, jsx_runtime_1.jsx)(ProposalCard, { proposal: state.proposal, spec: specs.find((spec) => spec.objectType === state.proposal?.objectType) ?? null, canOpenEditor: !proposalFormOpen && proposalCanOpen, blocked: proposalBlocked, note: proposalNote, onApply: () => {
                                    const proposal = state.proposal;
                                    if (proposal === null)
                                        return;
                                    setProposalNote(null);
                                    // 消费登记：卡片自己把本单的登记表单打开，再交字段
                                    if (proposal.objectType === 'expenseEntry') {
                                        if (!state.entryFormOpen) {
                                            try {
                                                store_1.workbench.startEntryIntake();
                                            }
                                            catch (error) {
                                                setProposalNote(messageOf(error));
                                                return;
                                            }
                                        }
                                        void store_1.workbench.acceptProposal();
                                        return;
                                    }
                                    // 收票：票据板可能在另一个页面，切过去会连同提案卡片一起清掉
                                    if (proposal.objectType === 'invoice') {
                                        if (state.invoiceEditing !== null) {
                                            void store_1.workbench.acceptProposal();
                                            return;
                                        }
                                        void store_1.workbench.openInvoices().then((outcome) => {
                                            if (outcome !== 'applied') {
                                                setProposalNote(outcome === 'failed' ? '票据板读取失败，建议没有填入' : '页面已切走，建议没有填入');
                                                return;
                                            }
                                            store_1.workbench.startInvoiceIntake();
                                            void store_1.workbench.applyProposalFields(proposal);
                                        });
                                        return;
                                    }
                                    if (state.editing !== null) {
                                        void store_1.workbench.acceptProposal();
                                        return;
                                    }
                                    if (!editable) {
                                        setProposalNote('这条建议没有对应的可填表单：先打开对应任务或页面再采用');
                                        return;
                                    }
                                    // 先开表单（不带初值）再交提案：填哪些由表单按「没动过的才填」决定
                                    void store_1.workbench
                                        .startEdit(draftMode)
                                        .then((outcome) => {
                                        if (outcome === 'inactive') {
                                            setProposalNote('任务已切换，建议没有填入');
                                            return;
                                        }
                                        void store_1.workbench.acceptProposal();
                                    })
                                        .catch((error) => setProposalNote(messageOf(error)));
                                }, onDismiss: () => void store_1.workbench.dismissProposal() })), state.actionProposal === null ? null : ((0, jsx_runtime_1.jsx)(ActionProposalCard, { proposal: state.actionProposal, offered: actions.find((item) => item.action === state.actionProposal?.action), onOpen: () => {
                                    const proposal = state.actionProposal;
                                    if (proposal === null)
                                        return;
                                    const offered = actions.find((item) => item.action === proposal.action);
                                    if (offered === undefined)
                                        return;
                                    setConfirmError(null);
                                    store_1.workbench.closeConfirmation();
                                    store_1.workbench.dismissActionProposal();
                                    // 作废：只展开就地的原因框并预填原因；落锤由员工按「确认作废」
                                    if (INLINE_ACTIONS.includes(proposal.action)) {
                                        setPendingAction(null);
                                        setPendingStatementIds(null);
                                        setPendingAbandon(true);
                                        setAbandonReason(proposal.comment);
                                        return;
                                    }
                                    // 人工匹配：只把建议的流水预选进匹配编辑器；发起与落锤仍由员工按
                                    if (proposal.action === 'matchManual') {
                                        setPendingAction(null);
                                        setPendingStatementIds(null);
                                        setMatchSelection((current) => ({
                                            seq: (current?.seq ?? 0) + 1,
                                            statementIds: proposal.statementIds,
                                        }));
                                        return;
                                    }
                                    // 其余动作：只展开办理框并预填意见；摘要与落锤等员工自己按（这里不发请求）
                                    setPendingAction(offered);
                                    setPendingStatementIds(null);
                                    setComment(proposal.comment);
                                    setPendingAbandon(false);
                                }, onDismiss: () => store_1.workbench.dismissActionProposal() })), state.editing === null ? null : editingSpec === null ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u5BF9\u8C61\u7C7B\u578B\u300C", state.editing.objectType, "\u300D\u6CA1\u6709\u53EF\u7F16\u8F91\u8868\u5355\u3002"] })) : ((0, jsx_runtime_1.jsx)(object_form_1.ObjectForm, { spec: editingSpec, options: state.applicationOptions, initial: state.editing.mode === 'new' ? {} : initialOf(editingSpec, detail), pendingFill: state.pendingFill, onFillResult: (result) => void store_1.workbench.reportFill(result), onSendDraft: sendDraft, saveLabel: state.editing.mode === 'new' ? '保存草稿' : state.editing.mode === 'revise' ? '保存修订' : '保存修改', onSave: (material) => store_1.workbench.saveMaterial(material), onCancel: () => store_1.workbench.closeEditor() }, `${state.editing.objectType}:${state.editing.mode}:${state.editing.objectId ?? 'new'}`)), state.fillNote === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: state.fillNote }), detail !== undefined ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: detail.task.taskName || `任务 ${detail.task.taskId}` }), (0, jsx_runtime_1.jsxs)("dl", { className: "rmb-kv", children: [(0, jsx_runtime_1.jsx)("dt", { children: "\u4EFB\u52A1\u7C7B\u578B" }), (0, jsx_runtime_1.jsx)("dd", { children: (0, store_1.taskTypeLabel)(detail.task.taskType) }), (0, jsx_runtime_1.jsx)("dt", { children: "\u6765\u6E90" }), (0, jsx_runtime_1.jsx)("dd", { children: sourceLabel(detail.task.sourceKind) }), (0, jsx_runtime_1.jsx)("dt", { children: "\u751F\u6210\u65F6\u95F4" }), (0, jsx_runtime_1.jsx)("dd", { children: clockOf(detail.task.since) })] }), (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u4E8B\u5B9E\u8BFB\u53D6\u4E8E ", clockOf(detail.asOf), "\uFF1B\u529E\u7406\u524D\u4F1A\u91CD\u65B0\u6838\u5BF9\u3002"] })] }), detail.blockedReason ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u6682\u65F6\u65E0\u6CD5\u529E\u7406" }), (0, jsx_runtime_1.jsx)("p", { children: detail.blockedReason })] })) : null, (0, jsx_runtime_1.jsx)(renderers_1.DetailCard, { objectType: detail.objectType, facts: detail.detail, blockedReason: detail.blockedReason }), detail.objectType === 'advanceFiling' ? (state.filing.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u586B\u62A5\u7F16\u8F91\u5668\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: state.filing.error }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.loadFilingEditor(), children: "\u91CD\u8BD5" }) })] })) : filingEditor === null ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u586B\u62A5\u7F16\u8F91\u5668\u2026" })) : ((0, jsx_runtime_1.jsx)(filing_editor_1.FilingEditor, { editor: filingEditor, resetSeq: state.filing.resetSeq, onDirty: (dirty) => store_1.workbench.setFilingDirty(dirty), onSelectEvidence: (invoiceId) => store_1.workbench.selectFilingEvidence(invoiceId), onRemoveEvidence: (invoiceId) => store_1.workbench.removeFilingEvidence(invoiceId), onSaveLines: (lines) => store_1.workbench.saveFilingLines(lines), onReload: () => store_1.workbench.loadFilingEditor() }))) : null, matchEditing ? (state.match.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u6D41\u6C34\u5339\u914D\u7F16\u8F91\u5668\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: state.match.error }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.loadMatchEditor(), children: "\u91CD\u8BD5" }) })] })) : matchEditor === null ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u6D41\u6C34\u5339\u914D\u7F16\u8F91\u5668\u2026" })) : ((0, jsx_runtime_1.jsx)(match_editor_1.MatchEditor, { editor: matchEditor, resetSeq: state.match.resetSeq, pendingSelection: matchSelection, onMatch: startMatch, onReload: () => store_1.workbench.loadMatchEditor() }))) : null, detail.objectType === 'advanceFiling' || detail.objectType === 'directFiling' ? ((0, jsx_runtime_1.jsx)(EntryIntakeCard, {})) : null, (0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u529E\u7406" }), actions.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: (0, renderers_1.blockedReasonOf)(detail.detail) ?? '这条任务当前没有可办动作。' })) : pendingAction === null ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: visibleActions.map((action) => ((0, jsx_runtime_1.jsx)("button", { type: "button", className: ['approve', 'approveFiling', 'submit', 'submitAdvanceFiling'].includes(action.action) ? 'rmb-btn rmb-btn-primary' : 'rmb-btn', disabled: !isSupportedAction(action.action) || blockedByDirty(action.action), title: blockedByDirty(action.action)
                                                                ? '明细还有未保存的改动：先保存整单，再提交'
                                                                : isSupportedAction(action.action)
                                                                    ? undefined
                                                                    : '这个动作还没接入工作台，请到页面通道办理', onClick: () => {
                                                                if (!isSupportedAction(action.action) || blockedByDirty(action.action))
                                                                    return;
                                                                if (action.action === 'update' || action.action === 'revise') {
                                                                    void store_1.workbench
                                                                        .startEdit(action.action === 'revise' ? 'revise' : 'update')
                                                                        .catch((error) => setConfirmError(String(error)));
                                                                    return;
                                                                }
                                                                if (INLINE_ACTIONS.includes(action.action)) {
                                                                    setPendingAbandon(true);
                                                                    setAbandonReason('');
                                                                    setConfirmError(null);
                                                                    return;
                                                                }
                                                                setPendingAction(action);
                                                                setComment('');
                                                                setConfirmError(null);
                                                                store_1.workbench.closeConfirmation();
                                                                // 无输入的动作（声明已办理、提交审批）没有备注要填，后端也不收：
                                                                // 直接进「看服务端摘要」这一步，别让人先填一段没人要的文字
                                                                if (!INPUT_ACTIONS.includes(action.action))
                                                                    void confirmFor(action.action, '');
                                                            }, children: action.label }, action.action))) }), (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u786E\u8BA4\u7531\u4F60\u672C\u4EBA\u5B8C\u6210\uFF1A\u63D0\u4EA4\u524D host \u4F1A\u91CD\u65B0\u8BFB\u4E00\u6B21\u4EFB\u52A1\uFF0C\u6838\u5BF9\u52A8\u4F5C\u4E0E\u5BF9\u8C61\u518D\u843D\u9524\u3002" }), filingEditorShown ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u9009\u7968\u3001\u914D\u5BF9\u4E0E\u4FDD\u5B58\u6574\u5355\u5728\u4E0A\u65B9\u7684\u586B\u62A5\u7F16\u8F91\u5668\u91CC\uFF1B\u8FD9\u91CC\u53EA\u7559\u63D0\u4EA4\u4E0E\u4F5C\u5E9F\u3002" })) : null, matchEditing ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u81EA\u52A8/\u4EBA\u5DE5\u5339\u914D\u5728\u4E0A\u65B9\u7684\u6D41\u6C34\u6838\u5BF9\u7F16\u8F91\u5668\u91CC\uFF1B\u8FD9\u91CC\u53EA\u7559\u5176\u5B83\u52A8\u4F5C\u3002" })) : null, visibleActions.some((action) => !isSupportedAction(action.action)) ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u7070\u6389\u7684\u52A8\u4F5C\u8FD8\u6CA1\u63A5\u5165\u5DE5\u4F5C\u53F0\uFF0C\u8BF7\u5230\u9875\u9762\u901A\u9053\u5904\u7406\u3002" })) : null, pendingAbandon ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-confirm", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-confirm-title", children: "\u4F5C\u5E9F\u8FD9\u5F20\u5355\u636E\uFF08\u7559\u75D5\uFF0C\u4E0D\u53EF\u518D\u63D0\u4EA4\uFF09" }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u4F5C\u5E9F\u539F\u56E0\uFF08\u5FC5\u586B\uFF09" }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", value: abandonReason, onChange: (event) => setAbandonReason(event.target.value) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: confirmBusy || abandonReason.trim() === '', onClick: () => {
                                                                            setConfirmBusy(true);
                                                                            setConfirmError(null);
                                                                            const reason = abandonReason.trim();
                                                                            const done = detail.objectType === 'advanceFiling'
                                                                                ? store_1.workbench.abandonFiling(reason)
                                                                                : store_1.workbench.abandon(reason);
                                                                            void done
                                                                                .then(() => setPendingAbandon(false))
                                                                                .catch((error) => setConfirmError(String(error)))
                                                                                .finally(() => setConfirmBusy(false));
                                                                        }, children: confirmBusy ? '提交中…' : '确认作废' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => setPendingAbandon(false), children: "\u53D6\u6D88" })] }), confirmError === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: confirmError })] })) : null] })) : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-confirm", children: [(0, jsx_runtime_1.jsxs)("p", { className: "rmb-confirm-title", children: ["\u786E\u8BA4\u300C", pendingAction.label, "\u300D\uFF1A", detail.task.taskName, detail.objectType ? ` · ${detail.objectType} #${detail.objectId ?? '?'}` : ''] }), state.confirmation === null ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [INPUT_ACTIONS.includes(pendingAction.action) ? ((0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: commentLabel }), (0, jsx_runtime_1.jsx)("textarea", { className: "rmb-input", rows: 2, value: comment, onChange: (event) => setComment(event.target.value), placeholder: "\u4F8B\u5982\uFF1A\u540C\u610F\uFF0C\u6309\u7533\u8BF7\u91D1\u989D\u5BA1\u6279" })] })) : ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8FD9\u4E00\u6B65\u6CA1\u6709\u8981\u586B\u7684\u5185\u5BB9\uFF1B\u70B9\u4E0B\u9762\u7684\u6309\u94AE\u4F1A\u5148\u7ED9\u4F60\u770B\u670D\u52A1\u7AEF\u751F\u6210\u7684\u6458\u8981\u3002" })), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: confirmBusy || (needsComment && comment.trim() === ''), onClick: () => void runConfirm(), children: confirmBusy ? '提交中…' : `确认${pendingAction.label}` }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: confirmBusy, onClick: () => {
                                                                            setPendingAction(null);
                                                                            setPendingStatementIds(null);
                                                                        }, children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6309\u670D\u52A1\u7AEF\u6B64\u523B\u7ED9\u7684\u52A8\u4F5C\u843D\u9524\uFF1B\u754C\u9762\u4E0A\u7684\u65E7\u5FEB\u7167\u4E0D\u53C2\u4E0E\u5224\u65AD\u3002" })] })] })) : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-proposal", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-proposal-title", children: "\u670D\u52A1\u7AEF\u751F\u6210\u7684\u786E\u8BA4\u6458\u8981\uFF08\u8FD8\u6CA1\u6267\u884C\uFF09" }), (0, jsx_runtime_1.jsx)("ul", { className: "rmb-proposal-fields", children: state.confirmation.items.map((item) => ((0, jsx_runtime_1.jsxs)("li", { children: [item.label, "\uFF1A", item.value] }, item.label))) }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: confirmBusy, onClick: () => void runConfirm(), children: confirmBusy ? '执行中…' : '确认并执行' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: confirmBusy, onClick: () => store_1.workbench.closeConfirmation(), children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6458\u8981\u7531\u52A9\u624B\u901A\u9053\u751F\u6210\u3001\u754C\u9762\u4E0D\u6539\u5199\uFF1B\u786E\u8BA4\u51ED\u636E\u4E00\u6B21\u6027\u3001\u4E24\u5206\u949F\u6709\u6548\u3002" })] })] })), confirmError === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: confirmError }), selection.confirm ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u4E5F\u53EF\u4EE5", (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-link", onClick: () => window.open(selection.confirm?.url, '_blank', 'noopener,noreferrer'), children: "\u53BB\u9875\u9762\u901A\u9053" }), "\u529E\u7406\uFF08\u4E24\u4E2A\u5E94\u7528\u5404\u6709\u5165\u53E3\uFF0C\u672C\u5DE5\u4F5C\u53F0\u4E0D\u501F\u7528\u5B83\u7684\u767B\u5F55\u6001\uFF09\u3002"] })) : null] }))] })] })) : null, selection.phase === 'idle' && state.menu !== 'advances' && state.menu !== 'invoices' && state.menu !== 'invoices-import' && state.menu !== 'statements' ? ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: state.menu === null || state.menu === 'overview' ? '工作概览' : title }), (0, jsx_runtime_1.jsx)("p", { children: "\u5DE6\u4FA7\u300C\u6211\u7684\u4EFB\u52A1\u300D\u5217\u51FA\u672C\u4EBA\u540D\u4E0B\u5728\u529E\u4EFB\u52A1\u3002\u9009\u4E2D\u4E00\u6761\u540E\uFF0C\u8FD9\u91CC\u663E\u793A\u4EFB\u52A1\u8BE6\u60C5\u4E0E\u5141\u8BB8\u52A8\u4F5C\uFF0C \u53F3\u4FA7\u662F\u4E0E\u8BE5\u4EFB\u52A1\u7ED1\u5B9A\u7684\u52A9\u624B\u4F1A\u8BDD\u3002" }), state.menu !== null && state.menu !== 'overview' ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8BE5\u83DC\u5355\u7684\u4E1A\u52A1\u5217\u8868\u9875\u5C1A\u672A\u63A5\u5165\uFF1B\u5F53\u524D\u53EA\u7528\u4EFB\u52A1\u6E05\u5355\u4E0E\u4EFB\u52A1\u8BE6\u60C5\u3002" })) : null, status.phase === 'ready' && (status.value?.token.expired === true || status.value?.token.invalid === true) ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u4EE4\u724C\u5DF2\u5931\u6548\uFF0C\u91CD\u65B0\u7B7E\u53D1\u5E76\u91CD\u542F\u540E\u518D\u8BD5\u3002" })) : null] })) : null] }), state.chatCollapsed ? null : ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-chat-col", "aria-label": "\u5DE5\u4F5C\u52A9\u624B", children: [(0, jsx_runtime_1.jsxs)("header", { className: "rmb-chat-head", children: [(0, jsx_runtime_1.jsx)("h2", { children: "\u5DE5\u4F5C\u52A9\u624B" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-chat-mode", children: selection.phase === 'ready' && binding !== undefined
                                            ? binding.label
                                            : state.pageSessionId !== null
                                                ? '页面会话'
                                                : '未绑定任务' }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-chat-tools", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => setHistoryOpen((open) => !open), "aria-expanded": historyOpen, disabled: binding === undefined, children: "\u5386\u53F2" }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void startNewSession(), disabled: busy || selection.taskId === null, children: "\u65B0\u4F1A\u8BDD" }), historyOpen && binding !== undefined ? ((0, jsx_runtime_1.jsx)("div", { className: "rmb-history", role: "menu", "aria-label": "\u672C\u4EFB\u52A1\u7684\u4F1A\u8BDD", children: sessions.map((item, index) => ((0, jsx_runtime_1.jsx)("button", { type: "button", role: "menuitem", className: "rmb-history-item", "aria-current": state.sessionId === item.sessionId ? 'true' : undefined, onClick: () => {
                                                        store_1.workbench.showSession(item.sessionId);
                                                        setHistoryOpen(false);
                                                    }, children: item.sessionId === binding.defaultSessionId
                                                        ? `${binding.label} · 默认`
                                                        : `新建会话 ${index} · ${timeOf(item.createdAt)}` }, item.sessionId))) })) : null] })] }), state.menu === 'advances' && (pendingReferences.length > 0 || refNote !== null || refError !== null) ? ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-refs", "aria-label": "\u63D0\u95EE\u5F15\u7528", children: [pendingReferences.length > 0 ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-refs-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5C31\u8FD9\u4E9B\u7533\u8BF7\u63D0\u95EE" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u9009\u4E2D\u4E0D\u4F1A\u81EA\u52A8\u53D1\u9001" })] }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-ref-chips", children: pendingReferences.map((item) => ((0, jsx_runtime_1.jsxs)("span", { className: "rmb-ref-chip", children: [item.label, (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-ref-remove", "aria-label": `移出 ${item.label}`, onClick: () => store_1.workbench.removeReference(item), children: "\u00D7" })] }, `${item.objectType}:${item.objectId}`))) }), (0, jsx_runtime_1.jsx)("textarea", { className: "rmb-input rmb-ref-question", rows: 2, value: refQuestion, onChange: (event) => setRefQuestion(event.target.value), placeholder: "\u95EE\u4E00\u53E5\uFF0C\u4F8B\u5982\uFF1A\u8FD9\u51E0\u7B14\u73B0\u5728\u5404\u662F\u4EC0\u4E48\u72B6\u6001\uFF1F" }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: refBusy || refQuestion.trim() === '', onClick: () => void sendReferenceQuestion(), children: refBusy ? '发送中…' : '发送问题' }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u95EE\u9898\u4E0E\u5F15\u7528\u4E00\u8D77\u8FDB\u5165\u5F53\u524D\u4F1A\u8BDD\uFF1Bhost \u6309 id \u91CD\u8BFB\u540E\u518D\u56DE\u7B54\u3002" })] })] })) : null, refError === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: refError }), refNote === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: refNote })] })) : null, (0, jsx_runtime_1.jsxs)("div", { className: "rmb-chat-body", children: [state.sessionError ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u4F1A\u8BDD\u4E0D\u53EF\u7528" }), (0, jsx_runtime_1.jsx)("p", { children: state.sessionError })] })) : null, Provider !== undefined && renderFactory !== undefined && session !== null ? ((0, jsx_runtime_1.jsxs)(Provider, { session: session, children: [props.renderSlot?.('rmb.workbench.session', {}), renderFactory('conversation.content', {
                                                variant: 'embedded',
                                                phase: 'active',
                                                hero: false,
                                            })] })) : ((0, jsx_runtime_1.jsx)("p", { className: "rmb-chat-empty", children: selection.taskId === null && state.pageSessionId === null
                                            ? '选择一个任务，或打开表单，这里就会显示可用的助手会话。'
                                            : '正在准备会话…' }))] })] }))] })] }));
}
function apply(ctx) {
    clientCtx = ctx;
    ctx.effect(() => {
        if (document.querySelector(`style[data-plugin-css="${CSS_TAG}"]`))
            return () => { };
        const tag = document.createElement('style');
        tag.dataset.plugin = 'dsh-rmb-agent';
        tag.dataset.pluginCss = CSS_TAG;
        tag.textContent = STYLES;
        document.head.appendChild(tag);
        return () => tag.remove();
    }, 'rmb-workspace: styles');
    ctx.slots.inject('sidebar', () => ctx.slots.register({
        name: 'sidebar',
        children: {
            'sidebar.settings': { kind: 'single', scope: 'root' },
        },
    }, Sidebar));
    ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        children: { 'rmb.workbench.session': { kind: 'single', scope: 'session' } },
        inject: () => ({}),
    }, WorkbenchPanel));
    // 查询结果旁的可点击入口：按 wire 工具名接管这两张卡片，点一下直接打开登记视图
    ctx.slots.inject('tool.call.toolview', () => {
        const disposers = [
            ctx.slots.register({ name: 'tool.call.toolview', key: 'rmb_applications' }, toolviews_1.ApplicationListToolView),
            ctx.slots.register({ name: 'tool.call.toolview', key: 'rmb_application' }, toolviews_1.ApplicationDetailToolView),
        ];
        return () => {
            for (const dispose of disposers)
                dispose();
        };
    });
    // 清单与状态在页面加载时读一次；两个座位共用同一份 store，不会重复请求
    void store_1.workbench.boot();
    ctx.effect(() => {
        ctx.layout.selectPanel(PANEL_ID);
        return () => {
            ctx.layout.selectPanel(null);
            clientCtx = null;
        };
    }, 'rmb-workspace: select panel');
}
		},
		"invoice-import": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InvoiceImport = InvoiceImport;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * 发票导入：页面级入口，不挂任务（UC-16-01 V7、REV-EXP-59）。
 *
 * 文件是员工工作区里的发票记录原件：试算与导入都由 host 读字节、服务端解析，页面不自己拆行。
 * 整批原子：任何一行验真/主体/查重不通过就整批拒绝，改好原件再导；试算只读，
 * 第一次导入只拿服务端摘要，员工点「确认导入」才执行。
 */
const react_1 = require("react");
const store_1 = require("./store");
const KIND_LABELS = {
    newRow: '可入库',
    duplicate: '重复',
    error: '异常',
};
function useWorkbench() {
    return (0, react_1.useSyncExternalStore)(store_1.workbench.subscribe, store_1.workbench.getState, store_1.workbench.getState);
}
function messageOf(error) {
    if (error instanceof Error && error.message !== '')
        return error.message;
    return String(error);
}
function amountOf(row) {
    return row.amount === null ? '价税合计未知' : `¥${String(row.amount)}`;
}
function rowFacts(row) {
    const parts = [];
    if (row.invoiceNo !== null) {
        parts.push(row.invoiceCode === null ? row.invoiceNo : `${row.invoiceNo}（${row.invoiceCode}）`);
    }
    if (row.issuedAt !== null)
        parts.push(`开票 ${row.issuedAt}`);
    return parts.join(' · ');
}
function InvoiceImport() {
    const state = useWorkbench();
    const slice = state.invoiceImport;
    const preview = slice.preview ?? null;
    const confirmation = slice.confirmation;
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [error, setError] = (0, react_1.useState)(null);
    const canImport = preview !== null &&
        preview.errorCount === 0 &&
        preview.newCount > 0 &&
        slice.phase === 'ready' &&
        state.pageSessionId !== null &&
        confirmation === null;
    const run = async (action) => {
        if (busy)
            return;
        setBusy(true);
        setError(null);
        try {
            await action();
        }
        catch (caught) {
            setError(messageOf(caught));
        }
        finally {
            setBusy(false);
        }
    };
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-browse-head", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u53D1\u7968\u5BFC\u5165" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u670D\u52A1\u7AEF\u89E3\u6790\u539F\u4EF6\uFF1B\u6574\u6279\u539F\u5B50\u2014\u2014\u4EFB\u4F55\u4E00\u5F20\u9A8C\u771F\u6216\u4E3B\u4F53\u4E0D\u901A\u8FC7\u5C31\u6574\u6279\u62D2\u7EDD\uFF0C\u91CD\u590D\u884C\u53EA\u8DF3\u8FC7" })] }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u5DE5\u4F5C\u533A\u91CC\u7684\u53D1\u7968\u8BB0\u5F55\u6587\u4EF6\uFF08.xls / .xlsx\uFF0C\u76F8\u5BF9\u5DE5\u4F5C\u533A\u6839\u76EE\u5F55\uFF09" }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", value: slice.file, onChange: (event) => store_1.workbench.setInvoiceImportFile(event.target.value), placeholder: "\u4F8B\u5982\uFF1A\u53D1\u7968\u8BB0\u5F55-2026-11.xlsx", disabled: busy })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy || slice.phase === 'loading' || slice.file.trim() === '', onClick: () => void run(() => store_1.workbench.previewInvoiceImport().then(() => undefined)), children: slice.phase === 'loading' ? '试算中…' : '读取并试算' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: busy || !canImport, onClick: () => void run(() => store_1.workbench.importInvoices()), children: busy ? '导入中…' : '导入整批' }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: state.pageSessionId === null
                            ? '页面会话还没建好，暂时不能导入；稍等或按「读取并试算」重试。'
                            : '试算不落库；导入前的摘要由服务端生成。' })] }), error === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: error }), slice.phase === 'error' && slice.error !== undefined ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u8BD5\u7B97\u6CA1\u6709\u901A\u8FC7" }), (0, jsx_runtime_1.jsx)("p", { children: slice.error }), (0, jsx_runtime_1.jsx)("p", { children: "\u6587\u4EF6\u6CA1\u6709\u88AB\u5BFC\u5165\uFF1B\u6539\u597D\u539F\u4EF6\u6216\u8DEF\u5F84\u540E\u518D\u8BD5\u3002" })] })) : null, slice.phase === 'loading' ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u533A\u6587\u4EF6\u5E76\u8BD5\u7B97\u2026" }) : null, preview === null ? null : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: preview.fileName ?? slice.resolved?.relative ?? slice.file }), slice.resolved === undefined ? null : ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: [slice.resolved.relative, " \u00B7 ", (slice.resolved.size / 1024).toFixed(1), " KB"] })), (0, jsx_runtime_1.jsx)("p", { children: preview.headerRowNo === null ? '' : `表头在第 ${preview.headerRowNo} 行` }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u7968\u636E ", preview.total, " \u5F20\uFF1A\u53EF\u5165\u5E93 ", preview.newCount, "\uFF0C\u91CD\u590D ", preview.duplicateCount, "\uFF0C\u5F02\u5E38 ", preview.errorCount] }), preview.errorCount > 0 || preview.duplicateCount > 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u6574\u6279\u539F\u5B50\uFF1A\u5F02\u5E38\u884C\u4F1A\u8BA9\u6574\u6279\u88AB\u62D2\uFF1B\u91CD\u590D\u884C\u53EA\u8BA1\u6570\u3001\u4E0D\u518D\u5165\u5E93\u3002\u6539\u597D\u539F\u4EF6\u518D\u8BD5\u7B97\u3002" })) : null, preview.errorCount === 0 && preview.newCount === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u6CA1\u6709\u53EF\u5165\u5E93\u7684\u65B0\u7968\u636E\uFF0C\u6574\u6279\u4E0D\u4F1A\u6267\u884C\u3002" })) : null, preview.items.length === 0 ? null : ((0, jsx_runtime_1.jsx)("div", { className: "rmb-list", "aria-label": "\u8BD5\u7B97\u660E\u7EC6", children: preview.items.map((row, index) => ((0, jsx_runtime_1.jsx)("div", { className: "rmb-list-row", children: (0, jsx_runtime_1.jsxs)("div", { className: "rmb-list-open", children: [(0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-main", children: [(0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-purpose", children: [row.rowNo === null ? '行号未知' : `第 ${row.rowNo} 行`, row.kind === null ? '' : ` · ${KIND_LABELS[row.kind] ?? row.kind}`] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-amount", children: amountOf(row) })] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-sub", children: rowFacts(row) === '' ? '—' : rowFacts(row) }), row.reason === null ? null : (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-sub", children: row.reason })] }) }, `${row.rowNo ?? index}`))) }))] })), confirmation === null ? null : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-confirm", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-confirm-title", children: confirmation.title }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-proposal", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-proposal-title", children: "\u670D\u52A1\u7AEF\u751F\u6210\u7684\u786E\u8BA4\u6458\u8981\uFF08\u8FD8\u6CA1\u6267\u884C\uFF09" }), (0, jsx_runtime_1.jsx)("ul", { className: "rmb-proposal-fields", children: confirmation.items.map((item) => ((0, jsx_runtime_1.jsxs)("li", { children: [item.label, "\uFF1A", item.value] }, item.label))) }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: busy || confirmation.confirmationId === null, onClick: () => void run(() => store_1.workbench.confirmInvoiceImport()), children: busy ? '导入中…' : '确认导入' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy, onClick: () => store_1.workbench.closeInvoiceConfirmation(), children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6458\u8981\u7531\u52A9\u624B\u901A\u9053\u6309\u6587\u4EF6\u4E8B\u5B9E\u751F\u6210\uFF1B\u786E\u8BA4\u51ED\u636E\u4E00\u6B21\u6027\u3001\u4E24\u5206\u949F\u6709\u6548\uFF0C\u6587\u4EF6\u88AB\u6362\u8FC7\u5373\u5931\u6548\u3002" })] })] })] })), slice.note === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: slice.note })] }));
}
		},
		"match-editor": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MatchEditor = MatchEditor;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * 流水核对（UC-13-02）编辑器：看安排 → 勾流水 → 自动或人工匹配。
 *
 * 匹配只有两个入口，都走确认通道（`index.tsx` 的办理区）：
 * - **自动匹配**：由后端在候选内按净额选组，界面上没有可选集合；
 * - **人工匹配**：员工勾一组流水提交，净额必须等于安排金额——这里只做**前置试算**，
 *   把「同方向合计 − 反方向合计」提前摆出来并决定按钮能不能按（与页面通道同一口径），
 *   最终判定仍由后端做。勾不了任何流水时只能走自动匹配。
 *
 * 为什么不在界面里改安排：声明、匹配的写入口都在办理区；这张卡只负责给出候选与选择。
 */
const react_1 = require("react");
const renderers_1 = require("./renderers");
function MatchEditor(props) {
    const { editor } = props;
    const arrangement = editor.arrangement;
    const [selected, setSelected] = (0, react_1.useState)([]);
    const [busy, setBusy] = (0, react_1.useState)(null);
    const [error, setError] = (0, react_1.useState)(null);
    (0, react_1.useEffect)(() => {
        setSelected([]);
        setError(null);
    }, [props.resetSeq, editor.arrangementId]);
    const candidates = editor.candidates.ok ? editor.candidates.items : [];
    (0, react_1.useEffect)(() => {
        const pending = props.pendingSelection;
        if (pending === null || pending === undefined)
            return;
        // 只预选此刻仍在候选里的流水：建议是按建议那一刻的候选给的
        setSelected(pending.statementIds.filter((id) => candidates.some((item) => item.id === id)));
    }, [props.pendingSelection?.seq]);
    const selectedStatements = (0, react_1.useMemo)(() => candidates.filter((item) => selected.includes(item.id)), [candidates, selected]);
    const net = (0, react_1.useMemo)(() => netOf(selectedStatements, arrangement), [selectedStatements, arrangement]);
    const canManual = selected.length > 0 && (net === null || net.ok);
    const status = arrangement.status === null ? null : (renderers_1.ARRANGEMENT_STATUS[arrangement.status] ?? arrangement.status);
    const run = async (label, task) => {
        if (busy !== null)
            return;
        setBusy(label);
        setError(null);
        try {
            await task();
        }
        catch (failure) {
            setError(failure instanceof Error ? failure.message : String(failure));
        }
        finally {
            setBusy(null);
        }
    };
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card rmb-filing", "aria-label": "\u6D41\u6C34\u6838\u5BF9\u7F16\u8F91\u5668", children: [(0, jsx_runtime_1.jsxs)("h3", { children: ["\u6D41\u6C34\u6838\u5BF9 \u00B7 \u8D44\u91D1\u5B89\u6392 #", arrangement.id] }), (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u51C0\u989D\uFF1D\u540C\u65B9\u5411\u6D41\u6C34\u5408\u8BA1\uFF0D\u53CD\u65B9\u5411\u6D41\u6C34\u5408\u8BA1\uFF0C\u987B\u7B49\u4E8E\u5B89\u6392\u91D1\u989D\uFF1B\u6D41\u6C34\u6309\u539F\u91D1\u989D\u5168\u989D\u8BA1\u5165\u3001\u4E0D\u62C6\u5206\u3002 \u4E8B\u5B9E\u8BFB\u53D6\u4E8E ", editor.asOf ?? '未知', "\u3002"] }), (0, jsx_runtime_1.jsxs)("dl", { className: "rmb-kv", children: [row('来源', arrangement.sourceDescription), row('方向', arrangement.fundDirection === null ? null : (renderers_1.DIRECTION_LABELS[arrangement.fundDirection] ?? arrangement.fundDirection)), row('对手方账号', arrangement.counterpartyAccount), row('安排金额', moneyText(arrangement.amount, arrangement.currency)), row('匹配日', arrangement.matchingDate), row('状态', status), row('声明人', arrangement.declaredBy)] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-block", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-filing-head", children: [(0, jsx_runtime_1.jsxs)("strong", { children: ["\u5019\u9009\u6D41\u6C34\uFF08", editor.candidates.ok ? candidates.length : '—', "\uFF09"] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u540C\u5BF9\u65B9\u8D26\u53F7\u3001\u540C\u57FA\u51C6\u65E5\u671F\u3001\u672A\u88AB\u5360\u7528" })] }), editor.candidates.ok === false ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5019\u9009\u6D41\u6C34\u8BFB\u4E0D\u5230" }), (0, jsx_runtime_1.jsx)("p", { children: editor.candidates.message }), (0, jsx_runtime_1.jsx)("p", { children: "\u8BFB\u4E0D\u5230\u4E0D\u7B49\u4E8E\u6CA1\u6709\u5019\u9009\uFF1A\u5148\u6309\u4E0B\u9762\u7684\u6309\u94AE\u91CD\u8BFB\uFF0C\u6216\u8BA9\u5B89\u6392\u5148\u5B8C\u6210\u58F0\u660E\u3002" }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null, onClick: () => void run('重读中…', () => props.onReload()), children: "\u91CD\u8BFB\u5019\u9009" }) })] })) : candidates.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u6CA1\u6709\u53EF\u5339\u914D\u7684\u6D41\u6C34\uFF1A\u5BF9\u65B9\u8D26\u53F7\u4E0E\u57FA\u51C6\u65E5\u671F\u5BF9\u4E0D\u4E0A\uFF0C\u6216\u5019\u9009\u5DF2\u88AB\u5176\u4ED6\u5339\u914D\u5360\u7528\u3002" })) : ((0, jsx_runtime_1.jsx)("ul", { className: "rmb-filing-list", children: candidates.map((item) => {
                            const checked = selected.includes(item.id);
                            const same = item.fundDirection !== null && item.fundDirection === arrangement.fundDirection;
                            return ((0, jsx_runtime_1.jsxs)("li", { children: [(0, jsx_runtime_1.jsxs)("label", { className: "rmb-check", children: [(0, jsx_runtime_1.jsx)("input", { type: "checkbox", checked: checked, disabled: busy !== null, onChange: (event) => setSelected((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id)) }), (0, jsx_runtime_1.jsx)("span", { children: statementLabel(item) })] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: same ? '同方向' : '反方向' })] }, item.id));
                        }) })), editor.candidates.ok ? ((0, jsx_runtime_1.jsx)("p", { className: `rmb-muted`, children: selected.length === 0
                            ? '未勾选流水：只能自动匹配。'
                            : net === null
                                ? `已选 ${selected.length} 笔；有金额解析不了，净额交给后端核对。`
                                : net.ok
                                    ? `同方向 ${moneyText(net.same, arrangement.currency)} − 反方向 ${moneyText(net.opposite, arrangement.currency)} ＝ 净额 ${moneyText(net.net, arrangement.currency)}，等于安排金额，可人工匹配。`
                                    : `同方向 ${moneyText(net.same, arrangement.currency)} − 反方向 ${moneyText(net.opposite, arrangement.currency)} ＝ 净额 ${moneyText(net.net, arrangement.currency)}，不等于安排金额，不能人工匹配。` })) : null] }), error === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: error }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: busy !== null || editor.candidates.ok === false, title: editor.candidates.ok === false ? '候选流水还没读出来：先重读' : undefined, onClick: () => void run('发起自动匹配…', () => props.onMatch('matchAuto', [])), children: busy ?? '自动匹配' }), (0, jsx_runtime_1.jsxs)("button", { type: "button", className: "rmb-btn", disabled: busy !== null || !canManual, title: !canManual ? '至少勾一笔流水，且净额须等于安排金额' : undefined, onClick: () => void run('发起人工匹配…', () => props.onMatch('matchManual', selected)), children: ["\u4EBA\u5DE5\u5339\u914D\uFF08\u5DF2\u9009 ", selected.length, " \u7B14\uFF09"] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy !== null, onClick: () => void run('重读中…', () => props.onReload()), children: "\u91CD\u65B0\u8BFB\u53D6\uFF08\u6E05\u7A7A\u52FE\u9009\uFF09" })] }), (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u4E24\u4E2A\u6309\u94AE\u90FD\u4F1A\u5148\u51FA\u670D\u52A1\u7AEF\u6458\u8981\uFF0C\u4F60\u70B9\u5934\u540E\u624D\u843D\u9524\uFF1B\u51C0\u989D\u4E0E\u53EF\u7528\u6027\u7531\u540E\u7AEF\u6700\u7EC8\u5224\u5B9A\u3002" })] }));
}
/** 详情行：值为空就整行不渲染，不显示一串「-」。 */
function row(label, value) {
    if (value === null || value === undefined || value === '')
        return null;
    return ((0, jsx_runtime_1.jsxs)("div", { style: { display: 'contents' }, children: [(0, jsx_runtime_1.jsx)("dt", { children: label }), (0, jsx_runtime_1.jsx)("dd", { children: value })] }, label));
}
function moneyText(amount, currency) {
    if (amount === null)
        return '—';
    const text = typeof amount === 'number' ? String(amount) : amount;
    const numeric = Number(text);
    const shown = Number.isFinite(numeric)
        ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : text;
    return `${shown} ${currency ?? 'CNY'}`;
}
function statementLabel(item) {
    const parts = [item.bankRef === null ? `流水 #${item.id}` : `流水 ${item.bankRef}`];
    if (item.occurredAt !== null)
        parts.push(item.occurredAt.slice(0, 10));
    parts.push(moneyText(item.amount, item.currency));
    if (item.counterpartyName !== null)
        parts.push(item.counterpartyName);
    return parts.join(' · ');
}
/**
 * 净额试算（只在界面里把反馈提前，不替代后端判定）。
 *
 * 金额按十进制字符串转「分」再相加，避开浮点误差；任何一项解析不了就返回 null，
 * 交给后端核对，界面不给出未经证实的「可以匹配」。
 */
function netOf(selected, arrangement) {
    let same = 0;
    let opposite = 0;
    for (const item of selected) {
        const cents = centsOf(item.amount);
        if (cents === null)
            return null;
        if (item.fundDirection !== null && item.fundDirection === arrangement.fundDirection)
            same += cents;
        else
            opposite += cents;
    }
    const expected = centsOf(arrangement.amount);
    if (expected === null)
        return null;
    const net = same - opposite;
    return { same: centsText(same), opposite: centsText(opposite), net: centsText(net), ok: net === expected };
}
function centsOf(value) {
    if (value === null)
        return null;
    const text = typeof value === 'number' ? String(value) : value.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(text))
        return null;
    const [whole, fraction = ''] = text.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? cents : null;
}
function centsText(cents) {
    const sign = cents < 0 ? '-' : '';
    const abs = Math.abs(cents);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
		},
		"object-form": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ObjectForm = ObjectForm;
exports.resolveFieldValue = resolveFieldValue;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * 按对象类型的可编辑表单：字段、必填与格式都来自 host 的表单规格（`GET /forms`）。
 *
 * 为什么不让客户端自己定字段：白名单只有一个权威（host 的 `lib/workspace/forms.mjs`），
 * 客户端 bundler 又不能与 host 共享运行时模块，所以规格走网络；这里只负责渲染与本地校验，
 * 保存时 host 会按同一份白名单再清洗一次。
 *
 * 边界：
 * - 金额这类十进制字段只收十进制字符串（后端也要十进制字符串，避免浮点）。
 * - 候选清单与只读项来自表单前置事实（员工档案快照）；没有接入的来源如实说明，不假装有候选。
 * - 保存只落草稿；提交是落锤，走确认通道，不在这张表单里。
 */
const react_1 = require("react");
const DECIMAL = /^\d+(\.\d{1,2})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function ObjectForm(props) {
    const { spec, options } = props;
    const [values, setValues] = (0, react_1.useState)(() => initialValues(spec, props.initial, options));
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [error, setError] = (0, react_1.useState)(null);
    /** 「交给助手」勾了哪些字段；默认全不勾——不勾就不发。 */
    const [picked, setPicked] = (0, react_1.useState)({});
    const [sending, setSending] = (0, react_1.useState)(false);
    const [sendNote, setSendNote] = (0, react_1.useState)(null);
    const [sendError, setSendError] = (0, react_1.useState)(null);
    /** 用户动过哪些字段（只给填入判断用，不参与渲染）。 */
    const touched = (0, react_1.useRef)({});
    const fillKey = props.pendingFill === null || props.pendingFill === undefined ? '' : JSON.stringify(props.pendingFill);
    const onFillResult = props.onFillResult;
    (0, react_1.useEffect)(() => {
        const fill = props.pendingFill;
        if (fill === null || fill === undefined)
            return;
        const applied = [];
        const skipped = [];
        const unresolved = [];
        const next = {};
        for (const field of spec.fields) {
            const value = fill[field.key];
            if (value === undefined)
                continue;
            if (touched.current[field.key] === true) {
                skipped.push(field.label);
                continue;
            }
            const resolved = resolveFieldValue(field, options, value);
            if (resolved === null) {
                unresolved.push(field.label);
                continue;
            }
            next[field.key] = resolved;
            applied.push(field.label);
        }
        if (Object.keys(next).length > 0)
            setValues((current) => ({ ...current, ...next }));
        onFillResult?.({ applied, skipped, unresolved });
    }, [fillKey]);
    /** 只提示「填了但格式不对」的项。 */
    const problems = spec.fields
        .filter((field) => (values[field.key] ?? '').trim() !== '')
        .map((field) => problemOf(field, options, values[field.key] ?? ''))
        .filter((problem) => problem !== null);
    /** 必填但还空着的项：按钮禁用时给出可执行的原因，否则看不出还差什么。 */
    const missing = spec.fields
        .filter((field) => field.required && (values[field.key] ?? '').trim() === '')
        .map((field) => field.label);
    const canSave = spec.fields.every((field) => problemOf(field, options, values[field.key] ?? '') === null) && !busy;
    const submit = async () => {
        if (!canSave)
            return;
        setBusy(true);
        setError(null);
        try {
            const material = {};
            for (const field of spec.fields)
                material[field.key] = (values[field.key] ?? '').trim();
            await props.onSave(material);
        }
        catch (failure) {
            setError(failure instanceof Error ? failure.message : String(failure));
        }
        finally {
            setBusy(false);
        }
    };
    const set = (key, value) => {
        touched.current[key] = true;
        setValues((current) => ({ ...current, [key]: value }));
    };
    const pickedFields = spec.fields.filter((field) => picked[field.key] === true);
    const send = async () => {
        const onSendDraft = props.onSendDraft;
        if (onSendDraft === undefined || pickedFields.length === 0 || sending)
            return;
        setSending(true);
        setSendError(null);
        setSendNote(null);
        try {
            const fields = {};
            for (const field of pickedFields)
                fields[field.key] = (values[field.key] ?? '').trim();
            setSendNote(await onSendDraft(fields));
        }
        catch (failure) {
            setSendError(failure instanceof Error ? failure.message : String(failure));
        }
        finally {
            setSending(false);
        }
    };
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: spec.title }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-form", children: [spec.fields.map((field) => {
                        const candidates = optionListOf(field, options);
                        const value = values[field.key] ?? '';
                        return ((0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: labelOf(field, options) }), field.kind === 'select' && candidates !== null ? ((0, jsx_runtime_1.jsx)("select", { className: "rmb-input", value: value, onChange: (event) => set(field.key, event.target.value), children: candidates.map((candidate) => ((0, jsx_runtime_1.jsxs)("option", { value: candidate.code, children: [candidate.name, "\uFF08", candidate.code, "\uFF09"] }, candidate.code))) })) : field.kind === 'date' ? ((0, jsx_runtime_1.jsx)("input", { className: "rmb-input", type: "date", value: value, onChange: (event) => set(field.key, event.target.value) })) : ((0, jsx_runtime_1.jsx)("input", { className: "rmb-input", inputMode: field.kind === 'decimal' ? 'decimal' : undefined, value: value, maxLength: field.maxLength, placeholder: field.placeholder, onChange: (event) => set(field.key, event.target.value) })), field.kind === 'select' && candidates === null ? ((0, jsx_runtime_1.jsxs)("span", { className: "rmb-muted", children: ["\u5019\u9009\u6E05\u5355\u300C", field.options ?? '?', "\u300D\u6CA1\u8BFB\u5230\uFF0C\u5148\u624B\u586B\u3002"] })) : null] }, field.key));
                    }), spec.statics.map((item) => ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-field", children: [(0, jsx_runtime_1.jsxs)("span", { children: [item.label, item.note === undefined ? '' : `（${item.note}）`] }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-static", children: staticTextOf(item, options) })] }, item.source)))] }), problems.map((problem) => ((0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: problem }, problem))), missing.length === 0 ? null : ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u8FD8\u5DEE\u5FC5\u586B\u9879\uFF1A", missing.join('、'), "\u3002\u8865\u9F50\u540E\u624D\u80FD\u6309\u300C", props.saveLabel, "\u300D\u3002"] })), error === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: error }), props.onSendDraft === undefined ? null : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-handoff", children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-handoff-title", children: "\u628A\u8349\u7A3F\u4EA4\u7ED9\u52A9\u624B" }), (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u53EA\u53D1\u4F60\u52FE\u9009\u7684\u9879\uFF0C\u5E26\u300C\u672A\u4FDD\u5B58\u300D\u6807\u8BC6\uFF1B\u4E0D\u52FE\u5C31\u4E0D\u53D1\uFF0C\u6574\u5F20\u8868\u5355\u4E0D\u4F1A\u81EA\u52A8\u4E0A\u4F20\u3002" }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-handoff-fields", children: spec.fields.map((field) => ((0, jsx_runtime_1.jsxs)("label", { className: "rmb-check", children: [(0, jsx_runtime_1.jsx)("input", { type: "checkbox", checked: picked[field.key] === true, onChange: (event) => {
                                        const checked = event.target.checked;
                                        setSendNote(null);
                                        setPicked((current) => ({ ...current, [field.key]: checked }));
                                    } }), (0, jsx_runtime_1.jsx)("span", { children: field.label })] }, field.key))) }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: pickedFields.length === 0 || sending, onClick: () => void send(), children: sending ? '发送中…' : `把选中的 ${pickedFields.length} 项发给助手（未保存）` }) }), sendNote === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: sendNote }), sendError === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: sendError })] })), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: !canSave, onClick: () => void submit(), children: busy ? '保存中…' : props.saveLabel }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy, onClick: props.onCancel, children: "\u53D6\u6D88" }), spec.note === undefined ? null : (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: spec.note })] })] }));
}
/** 初值：详情给了就用详情；没给的下拉项取第一个候选（与旧表单一致）。 */
function initialValues(spec, initial, options) {
    const values = {};
    for (const field of spec.fields) {
        const given = initial?.[field.key];
        if (typeof given === 'string') {
            values[field.key] = given;
            continue;
        }
        values[field.key] = optionListOf(field, options)?.[0]?.code ?? '';
    }
    return values;
}
/** 候选清单：只认已接入的来源，没接入就返回 null（界面如实说明，不假装有候选）。 */
function optionListOf(field, options) {
    if (field.options !== 'costCenters')
        return null;
    return options?.costCenters ?? null;
}
function problemOf(field, options, raw) {
    const text = raw.trim();
    if (text === '')
        return field.required ? `${field.label}必填` : null;
    if (field.kind === 'date') {
        const instant = new Date(`${text}T00:00:00Z`);
        if (!DATE.test(text) || Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== text) {
            return `${field.label}要写成有效的 yyyy-MM-dd 日期`;
        }
        return null;
    }
    if (field.kind === 'decimal' && (!DECIMAL.test(text) || Number(text) <= 0)) {
        return `${field.label}要写成十进制数字（最多两位小数），且大于 0`;
    }
    const candidates = optionListOf(field, options);
    if (candidates !== null && !candidates.some((candidate) => candidate.code === text)) {
        return `${field.label}要选候选清单里的项`;
    }
    return null;
}
/**
 * 填入值归一：有候选清单的项只接受候选里的值——编码原样命中，否则按名称精确命中。
 *
 * 助手与员工都可能说名称（「研发中心-平台组」），而下拉项的值是编码；直接塞进去会让
 * 下拉显示成空、保存时又把名称当编码存进草稿，提交那一刻才被拒。命不中就返回 null，
 * 由调用方如实回报，不猜也不硬填。
 */
function resolveFieldValue(field, options, raw) {
    const candidates = optionListOf(field, options);
    if (candidates === null)
        return raw;
    const byCode = candidates.find((candidate) => candidate.code === raw);
    if (byCode !== undefined)
        return byCode.code;
    const byName = candidates.find((candidate) => candidate.name === raw);
    return byName === undefined ? null : byName.code;
}
function labelOf(field, options) {
    const parts = [field.label];
    if (field.required)
        parts.push('必填');
    if (field.unit !== undefined)
        parts.push(field.unit);
    const limit = limitOf(field.limitSource, options);
    if (limit !== null)
        parts.push(`${field.limitLabel ?? '上限'} ${limit}`);
    return parts.length === 1 ? parts[0] : `${parts[0]}（${parts.slice(1).join('，')}）`;
}
function limitOf(source, options) {
    if (source === undefined || options === null)
        return null;
    const value = options[source];
    return typeof value === 'number' || typeof value === 'string' ? value : null;
}
function staticTextOf(item, options) {
    if (item.source === 'receivingAccount') {
        if (options === null || options.receivingAccountName === null) {
            return '档案里还没有收款账号，先去页面通道补全';
        }
        return `${options.receivingAccountName} · ${options.receivingAccountNo ?? ''}`;
    }
    if (item.source === 'invoiceCurrency')
        return 'CNY（人民币）';
    return `（来源「${item.source}」未接入）`;
}
		},
		"renderers": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DIRECTION_LABELS = exports.APPLICATION_STATUS = exports.ARRANGEMENT_STATUS = void 0;
exports.actionsOf = actionsOf;
exports.blockedReasonOf = blockedReasonOf;
exports.DetailCard = DetailCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const OUTCOME_LABELS = {
    PENDING: '待审批',
    APPROVED: '已批准',
    REJECTED: '已驳回',
    WITHDRAWN: '已撤回',
};
exports.ARRANGEMENT_STATUS = {
    pending: '待办理',
    declared: '已声明',
    matched: '已匹配',
    settled: '已结清',
};
exports.APPLICATION_STATUS = {
    draft: '草稿',
    pending: '待审批',
    awaitingFund: '待放款',
    disbursed: '已放款',
    settled: '已结清',
    abandoned: '已作废',
    rejected: '已驳回',
};
/** 金额：两位小数 + 币种；后端给的是十进制字符串，这里只格式化不改口径。 */
function money(facts) {
    const amount = text(facts.amount);
    if (amount === null)
        return null;
    const currency = text(facts.currency) ?? 'CNY';
    const numeric = Number(amount);
    const shown = Number.isFinite(numeric)
        ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : amount;
    return `${shown} ${currency}`;
}
/** 时间：ISO → 本地 yyyy-MM-dd HH:mm；解析不了就原样显示，不猜。 */
function time(facts, key) {
    const raw = text(facts[key]);
    if (raw === null)
        return null;
    const parsed = Date.parse(raw);
    if (Number.isNaN(parsed))
        return raw;
    const date = new Date(parsed);
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function text(value) {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
function statusOf(facts, key, labels) {
    const raw = text(facts[key]);
    if (raw === null)
        return null;
    const label = labels[raw];
    return label === undefined ? raw : label;
}
exports.DIRECTION_LABELS = {
    payment: '付款（公司付出）',
    receipt: '收款（公司收到）',
    refund: '收退款',
};
/** 对象类型 → 渲染规则。键就是后端 TaskDetail.objectType。 */
const RENDERERS = {
    advanceApproval: {
        title: '备用金申请审批',
        fields: [
            { label: '申请人', value: (f) => join([text(f.applicantName), text(f.applicantId)]) },
            { label: '事由', value: (f) => text(f.purpose) },
            { label: '金额', value: money },
            { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
            { label: '轮次', value: (f) => (typeof f.roundNo === 'number' ? `第 ${f.roundNo} 轮` : null) },
            { label: '提交时间', value: (f) => time(f, 'submittedAt') },
            { label: '审批状态', value: (f) => statusOf(f, 'outcome', OUTCOME_LABELS) },
            { label: '审批意见', value: (f) => text(f.decisionComment) },
            { label: '办理时间', value: (f) => time(f, 'decidedAt') },
        ],
    },
    advanceBalance: {
        title: '备用金余额处理',
        fields: [
            { label: '事由', value: (f) => text(f.purpose) },
            { label: '金额', value: money },
            { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
            {
                label: '往来余额',
                value: (f) => (text(f.balance) === null ? null : `${f.balance} ${text(f.currency) ?? 'CNY'}`),
            },
            { label: '状态', value: (f) => statusOf(f, 'status', exports.APPLICATION_STATUS) },
            { label: '提交时间', value: (f) => time(f, 'submittedAt') },
        ],
    },
    filingApproval: {
        title: '报销审批',
        fields: [
            { label: '申请人', value: (f) => join([text(f.applicantName), text(f.applicantId)]) },
            { label: '事由', value: (f) => text(f.purpose) },
            { label: '金额', value: money },
            { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
            { label: '轮次', value: (f) => (typeof f.roundNo === 'number' ? `第 ${f.roundNo} 轮` : null) },
            { label: '提交时间', value: (f) => time(f, 'submittedAt') },
            { label: '审批状态', value: (f) => statusOf(f, 'outcome', OUTCOME_LABELS) },
            { label: '审批意见', value: (f) => text(f.decisionComment) },
        ],
    },
    fundArrangement: {
        title: '资金安排',
        fields: [
            { label: '来源', value: (f) => text(f.sourceDescription) },
            { label: '方向', value: (f) => {
                    const raw = text(f.fundDirection);
                    return raw === null ? null : exports.DIRECTION_LABELS[raw] ?? raw;
                } },
            { label: '对手方账号', value: (f) => text(f.counterpartyAccount) },
            { label: '金额', value: money },
            { label: '匹配日', value: (f) => time(f, 'matchingDate') },
            { label: '状态', value: (f) => statusOf(f, 'status', exports.ARRANGEMENT_STATUS) },
            { label: '声明人', value: (f) => text(f.declaredBy) },
            { label: '声明时间', value: (f) => time(f, 'declaredAt') },
        ],
    },
    expenseApplication: {
        title: '备用金申请',
        fields: [
            { label: '事由', value: (f) => text(f.purpose) },
            { label: '金额', value: money },
            { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
            { label: '状态', value: (f) => statusOf(f, 'status', exports.APPLICATION_STATUS) },
            { label: '往来余额', value: (f) => (text(f.balance) === null ? null : `${f.balance} ${text(f.currency) ?? 'CNY'}`) },
            { label: '提交时间', value: (f) => time(f, 'submittedAt') },
        ],
    },
    advanceFiling: {
        title: '备用金报销填报',
        fields: [
            { label: '事由', value: (f) => text(f.purpose) },
            { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
            { label: '报销合计', value: (f) => (text(f.reimburseTotal) === null ? null : `${f.reimburseTotal} ${text(f.currency) ?? 'CNY'}`) },
            { label: '明细条数', value: (f) => (typeof f.lineCount === 'number' ? String(f.lineCount) : null) },
            { label: '状态', value: (f) => statusOf(f, 'status', exports.APPLICATION_STATUS) },
            { label: '轮次', value: (f) => (typeof f.roundNo === 'number' ? `第 ${f.roundNo} 轮` : null) },
            { label: '提交时间', value: (f) => time(f, 'submittedAt') },
            { label: '驳回原因', value: (f) => text(f.rejectReason) },
        ],
    },
    advanceSettlement: {
        title: '备用金结清',
        fields: [
            { label: '借款人', value: (f) => join([text(f.applicantName), text(f.applicantEmployeeId)]) },
            { label: '事由', value: (f) => text(f.purpose) },
            { label: '应退金额', value: money },
            { label: '公司账户', value: (f) => join([text(f.companyName), text(f.companyAccountNo)]) },
            { label: '申请时间', value: (f) => time(f, 'requestedAt') },
        ],
    },
};
/** 把若干段拼成「主要（次要）」；全空返回 null，让整行消失。 */
function join(parts) {
    const main = parts[0] ?? null;
    const extra = parts[1] ?? null;
    if (main === null)
        return extra;
    return extra === null || extra === main ? main : `${main}（${extra}）`;
}
function actionsOf(detail) {
    if (detail === null || typeof detail !== 'object')
        return [];
    const value = detail.actions;
    const list = Array.isArray(value)
        ? value
        : value !== null && typeof value === 'object' && Array.isArray(value.actions)
            ? value.actions
            : [];
    return list
        .map((entry) => {
        if (entry === null || typeof entry !== 'object')
            return null;
        const item = entry;
        const action = text(item.action);
        if (action === null)
            return null;
        return {
            action,
            label: text(item.label) ?? action,
            requiresConfirmation: item.requiresConfirmation === true,
        };
    })
        .filter((item) => item !== null);
}
/** 后端给的动作被阻断时的原因（两种形状）。 */
function blockedReasonOf(detail) {
    if (detail === null || typeof detail !== 'object')
        return null;
    const value = detail.actions;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const reason = text(value.blockedReason);
        if (reason !== null)
            return reason;
    }
    return null;
}
/**
 * 渲染按对象类型的详情卡片。
 * 不认识的类型不猜字段：只给一句「没有结构化详情」，把判断交回给阻断原因。
 */
function DetailCard(props) {
    const renderer = props.objectType === null ? undefined : RENDERERS[props.objectType];
    const facts = props.facts !== null && typeof props.facts === 'object' ? props.facts : null;
    if (renderer === undefined || facts === null) {
        return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u529E\u7406\u5185\u5BB9" }), (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: props.blockedReason ?? '这个任务类型还没有对应的表单视图；可用助手了解情况，或到页面通道办理。' })] }));
    }
    const rows = renderer.fields
        .map((field) => ({ label: field.label, value: field.value(facts) }))
        .filter((row) => row.value !== null);
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: renderer.title }), (0, jsx_runtime_1.jsx)("dl", { className: "rmb-kv", children: rows.map((row) => ((0, jsx_runtime_1.jsxs)("div", { style: { display: 'contents' }, children: [(0, jsx_runtime_1.jsx)("dt", { children: row.label }), (0, jsx_runtime_1.jsx)("dd", { children: row.value })] }, row.label))) })] }));
}
		},
		"session": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REFERENCE_SOURCE = void 0;
exports.useSessionReference = useSessionReference;
/**
 * 会话引用：retain / 换代 / 释放。
 *
 * 为什么不写成一行 `useEffect(() => { const ref = retain(id); return () => ref.release() })`：
 * cleanup 与下一次渲染之间，旧的 Provider 子树还挂在树上，它会在渲染时读
 * `reference.binding`；先 release 会直接抛
 * `Session reference "session-…" is released`（真实组合里实测到）。
 * 所以换会话时把上一代引用先「退下来」，等新的一代提交之后的那次 effect 再释放。
 *
 * 卸载（插件销毁 / 页面 HMR）时延迟一拍释放，避免与 StrictMode 的重挂载抢同一个引用。
 */
const react_1 = require("react");
/** 本插件的引用来源；与 DSH 自带来源区分，便于排查引用泄漏。 */
exports.REFERENCE_SOURCE = 'rmbWorkbench';
/**
 * 跟随会话 id 维护一个活引用。
 *
 * `ctx` 传**值**而不是 getter：effect 的依赖里放一个每次渲染都新建的函数，会让 effect
 * 每轮渲染都重跑一次——retain 出一个新引用、setState、再渲染，实测在没有任何交互时
 * 也把主线程占满（3 秒窗口里脚本时间约 2.9 秒）。client context 在 apply 期间就位、
 * 之后同一个对象不变，所以直接按值比较即可。
 * @param ctx client context；还没就绪时为 null
 * @param sessionId 当前要显示的会话；null 表示没有
 * @param onError 引用拿不到时的回调
 * @returns 可直接交给 `SessionProvider` 的引用
 */
function useSessionReference(ctx, sessionId, onError) {
    const [reference, setReference] = (0, react_1.useState)(null);
    const live = (0, react_1.useRef)(null);
    /** 本次提交刚退下来的引用，下一次提交后才释放。 */
    const stepping = (0, react_1.useRef)([]);
    /** 上一轮退下来、已经可以释放的引用。 */
    const drainable = (0, react_1.useRef)([]);
    (0, react_1.useEffect)(() => {
        const client = ctx;
        if (!client || sessionId === null) {
            const previous = live.current;
            live.current = null;
            if (previous !== null)
                stepping.current.push(previous);
            setReference(null);
            return;
        }
        let next;
        try {
            next = client.sessions.retain(sessionId, { source: exports.REFERENCE_SOURCE });
        }
        catch (error) {
            onError(`会话 ${sessionId} 无法打开：${error instanceof Error ? error.message : String(error)}`);
            setReference(null);
            return;
        }
        const previous = live.current;
        live.current = next;
        setReference(next);
        if (previous !== null)
            stepping.current.push(previous);
        if (client.sessions.list.getSnapshot().byId[sessionId] === undefined) {
            // host 建的会话在客户端目录里可能还没有：拉一次，让原生历史与标题跟上
            void client.sessions.refresh().catch(() => { });
        }
    }, [sessionId, ctx, onError]);
    // 每次提交后释放上一轮退下来的引用：此时它的替代者（或 null）已经渲染完成。
    // 再延后一个宏任务：宿主推来的刷新可能正好在对话子树收尾的那一拍落地，
    // 同步 release 会被还没卸干净的子树读到（实测：SSE 刷新时抛 "Session reference … is released"）。
    (0, react_1.useEffect)(() => {
        const ready = drainable.current.splice(0);
        drainable.current = stepping.current;
        stepping.current = [];
        if (ready.length === 0)
            return;
        setTimeout(() => {
            for (const ref of ready)
                releaseQuietly(ref);
        }, 0);
    });
    // 卸载：延迟一拍，避开 StrictMode 的重挂载窗口
    (0, react_1.useEffect)(() => () => {
        const final = live.current;
        live.current = null;
        if (final === null)
            return;
        setTimeout(() => releaseQuietly(final), 0);
    }, []);
    return reference;
}
function releaseQuietly(reference) {
    try {
        reference.release();
    }
    catch {
        // 已经释放过：重复释放不是错误，也不需要惊动用户
    }
}
		},
		"statement-import": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StatementImport = StatementImport;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * 流水导入：页面级入口，不挂任务。
 *
 * 文件是员工工作区里的原件：试算与导入都由 host 读字节、服务端解析，页面不自己拆行。
 * 试算只读；导入是整批入库或整批拒绝，第一次调用只拿服务端摘要，员工点「确认导入」才执行。
 */
const react_1 = require("react");
const store_1 = require("./store");
function useWorkbench() {
    return (0, react_1.useSyncExternalStore)(store_1.workbench.subscribe, store_1.workbench.getState, store_1.workbench.getState);
}
function messageOf(error) {
    if (error instanceof Error && error.message !== '')
        return error.message;
    return String(error);
}
function amountOf(row) {
    const amount = row.amount === null ? '—' : String(row.amount);
    return row.currency === null ? amount : `${amount} ${row.currency}`;
}
function rowFacts(row) {
    const parts = [];
    if (row.fundDirection !== null)
        parts.push(row.fundDirection);
    if (row.kind !== null)
        parts.push(row.kind);
    if (row.occurredAt !== null)
        parts.push(row.occurredAt);
    if (row.bankRef !== null)
        parts.push(`流水号 ${row.bankRef}`);
    return parts.join(' · ');
}
function StatementImport() {
    const state = useWorkbench();
    const statement = state.statement;
    const preview = statement.preview ?? null;
    const confirmation = statement.confirmation;
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [error, setError] = (0, react_1.useState)(null);
    const canImport = preview !== null && statement.phase === 'ready' && state.pageSessionId !== null && confirmation === null;
    const run = async (action) => {
        if (busy)
            return;
        setBusy(true);
        setError(null);
        try {
            await action();
        }
        catch (caught) {
            setError(messageOf(caught));
        }
        finally {
            setBusy(false);
        }
    };
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-browse-head", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u6D41\u6C34\u5BFC\u5165" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u670D\u52A1\u7AEF\u89E3\u6790\u539F\u4EF6\uFF1B\u6574\u6279\u5165\u5E93\u6216\u6574\u6279\u62D2\u7EDD\uFF0C\u91CD\u590D\u6D41\u6C34\u4F1A\u88AB\u6321\u4E0B" })] }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u5DE5\u4F5C\u533A\u91CC\u7684\u6D41\u6C34\u6587\u4EF6\uFF08.xls / .xlsx\uFF0C\u76F8\u5BF9\u5DE5\u4F5C\u533A\u6839\u76EE\u5F55\uFF09" }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", value: statement.file, onChange: (event) => store_1.workbench.setStatementFile(event.target.value), placeholder: "\u4F8B\u5982\uFF1A\u94F6\u884C\u6D41\u6C34-2026-11.xlsx", disabled: busy })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy || statement.phase === 'loading' || statement.file.trim() === '', onClick: () => void run(() => store_1.workbench.previewStatements().then(() => undefined)), children: statement.phase === 'loading' ? '试算中…' : '读取并试算' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: busy || !canImport, onClick: () => void run(() => store_1.workbench.importStatements()), children: busy ? '导入中…' : '导入整批' }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: state.pageSessionId === null ? '页面会话还没建好，暂时不能导入；稍等或按「读取并试算」重试。' : '试算不落库；导入前的摘要由服务端生成。' })] }), error === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: error }), statement.phase === 'error' && statement.error !== undefined ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u8BD5\u7B97\u6CA1\u6709\u901A\u8FC7" }), (0, jsx_runtime_1.jsx)("p", { children: statement.error }), (0, jsx_runtime_1.jsx)("p", { children: "\u6587\u4EF6\u6CA1\u6709\u88AB\u5BFC\u5165\uFF1B\u6539\u597D\u539F\u4EF6\u6216\u8DEF\u5F84\u540E\u518D\u8BD5\u3002" })] })) : null, statement.phase === 'loading' ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u533A\u6587\u4EF6\u5E76\u8BD5\u7B97\u2026" }) : null, preview === null ? null : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: preview.fileName ?? statement.resolved?.relative ?? statement.file }), statement.resolved === undefined ? null : ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: [statement.resolved.relative, " \u00B7 ", (statement.resolved.size / 1024).toFixed(1), " KB"] })), (0, jsx_runtime_1.jsxs)("p", { children: ["\u62AC\u5934\uFF1A", preview.accountName ?? '未识别', " / ", preview.accountNo ?? '未识别', preview.headerRowNo === null ? '' : `（表头在第 ${preview.headerRowNo} 行）`] }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u660E\u7EC6 ", preview.total, " \u7B14\uFF1A\u65B0\u589E ", preview.newCount, "\uFF0C\u91CD\u590D ", preview.duplicateCount, "\uFF0C\u9519\u8BEF ", preview.errorCount] }), preview.items.length === 0 ? null : ((0, jsx_runtime_1.jsx)("div", { className: "rmb-list", "aria-label": "\u8BD5\u7B97\u660E\u7EC6", children: preview.items.map((row, index) => ((0, jsx_runtime_1.jsx)("div", { className: "rmb-list-row", children: (0, jsx_runtime_1.jsxs)("div", { className: "rmb-list-open", children: [(0, jsx_runtime_1.jsxs)("span", { className: "rmb-list-main", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-list-purpose", children: row.rowNo === null ? '行号未知' : `第 ${row.rowNo} 行` }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-amount", children: amountOf(row) })] }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-sub", children: rowFacts(row) === '' ? '—' : rowFacts(row) }), row.reason === null ? null : (0, jsx_runtime_1.jsx)("span", { className: "rmb-list-sub", children: row.reason })] }) }, `${row.rowNo ?? index}`))) }))] })), confirmation === null ? null : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-confirm", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-confirm-title", children: confirmation.title }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-proposal", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-proposal-title", children: "\u670D\u52A1\u7AEF\u751F\u6210\u7684\u786E\u8BA4\u6458\u8981\uFF08\u8FD8\u6CA1\u6267\u884C\uFF09" }), (0, jsx_runtime_1.jsx)("ul", { className: "rmb-proposal-fields", children: confirmation.items.map((item) => ((0, jsx_runtime_1.jsxs)("li", { children: [item.label, "\uFF1A", item.value] }, item.label))) }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: busy || confirmation.confirmationId === null, onClick: () => void run(() => store_1.workbench.confirmStatementImport()), children: busy ? '导入中…' : '确认导入' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy, onClick: () => store_1.workbench.closeStatementConfirmation(), children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6458\u8981\u7531\u52A9\u624B\u901A\u9053\u6309\u6587\u4EF6\u4E8B\u5B9E\u751F\u6210\uFF1B\u786E\u8BA4\u51ED\u636E\u4E00\u6B21\u6027\u3001\u4E24\u5206\u949F\u6709\u6548\uFF0C\u6587\u4EF6\u88AB\u6362\u8FC7\u5373\u5931\u6548\u3002" })] })] })] })), statement.note === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: statement.note })] }));
}
		},
		"store": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPPORTED_TASK_TYPES = exports.workbench = exports.WorkbenchStore = void 0;
exports.taskTypeLabel = taskTypeLabel;
exports.isSupportedTask = isSupportedTask;
/**
 * 工作台的 client 状态：一份 store，两个座位（左栏与主面板）共用。
 *
 * 为什么要有它：`sidebar` 与 `main` 是两个独立的 slot entry，各有自己的 React 树。
 * 若各自 `useState`，左栏选中的任务和中央显示的任务就是两份状态（P1 骨架即如此）。
 * 这里把「导航／清单／选择」收敛成一份可订阅状态，两个座位都从它读。
 *
 * 四类状态仍按 plan §3.1 分离：这里只有「当前导航与选中」「业务详情缓存」「未保存草稿」
 * 的浏览态；任务与会话的绑定在 host，业务事实在后端。
 */
const renderers_1 = require("./renderers");
const api_1 = require("./api");
const idleFiling = { phase: 'idle', dirty: false, resetSeq: 0 };
const idleMatch = { phase: 'idle', resetSeq: 0 };
const idleApplications = { phase: 'idle', page: 0, size: 20, hasMore: false, items: [] };
const idleApplicationDetail = { phase: 'idle', applicationId: null };
const idleInvoiceBoard = { phase: 'idle', items: [], company: null };
const idleEntryBoard = { phase: 'idle' };
const idleStatement = {
    phase: 'idle',
    file: '',
    confirmation: null,
    batch: null,
    note: null,
};
const idleInvoiceImport = {
    phase: 'idle',
    file: '',
    confirmation: null,
    batch: null,
    note: null,
};
/** 页面会话还没建好时，先记在这个键下；会话建好后迁移到真实 id。 */
const PENDING_REFERENCE_SCOPE = '@pending';
/** 列表页大小上下限与 host 一致，避免前端先请求一个必被拒绝的页码。 */
const MIN_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 20;
const initialState = {
    menu: 'overview',
    status: { phase: 'loading' },
    tasks: { phase: 'loading', items: [] },
    selection: { phase: 'idle', taskId: null },
    sessionId: null,
    chatCollapsed: false,
    sessionError: null,
    refreshedAt: null,
    confirmation: null,
    formSpecs: null,
    specError: null,
    editing: null,
    applicationOptions: null,
    pageSessionId: null,
    proposal: null,
    actionProposal: null,
    pendingFill: null,
    filling: null,
    fillNote: null,
    filing: idleFiling,
    match: idleMatch,
    applications: idleApplications,
    applicationDetail: idleApplicationDetail,
    invoiceBoard: idleInvoiceBoard,
    invoiceEditing: null,
    invoiceNote: null,
    entryBoard: idleEntryBoard,
    entryFormOpen: false,
    statement: idleStatement,
    invoiceImport: idleInvoiceImport,
    references: {},
};
/**
 * 极简可订阅 store：`getState` / `subscribe` 直接喂给 `useSyncExternalStore`。
 *
 * 选择序号（`seq`）是必要的：快速 A→B 时 A 的响应可能晚到，只有序号等于当前选择的
 * 结果才允许写状态（V02）。过期响应不写任何字段，也不释放别人持有的会话。
 */
class WorkbenchStore {
    state = initialState;
    listeners = new Set();
    seq = 0;
    filingSeq = 0;
    matchSeq = 0;
    applicationsSeq = 0;
    applicationDetailSeq = 0;
    invoiceSeq = 0;
    entrySeq = 0;
    statementSeq = 0;
    invoiceImportSeq = 0;
    /** 已经应用过的导航指令：同一条 commandId 只应用一次（SSE 重放不能翻两次页）。 */
    appliedCommands = new Set();
    /** 正在执行的导航指令：重复投递不能同时执行两遍，结局由第一次执行统一回报。 */
    navigationsInFlight = new Set();
    booted = false;
    getState = () => this.state;
    subscribe = (listener) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };
    emit() {
        for (const listener of this.listeners)
            listener();
    }
    set(patch) {
        this.state = { ...this.state, ...patch };
        this.emit();
    }
    /** 首次挂载：读 host 状态与任务清单。重复调用直接返回（两个座位都会挂载）。 */
    async boot() {
        if (this.booted)
            return;
        this.booted = true;
        this.watchServerChanges();
        this.watchReturnToPage();
        await this.refreshStatus();
        await this.refreshTasks();
        await this.loadSpecs();
    }
    /** 表单规格：字段白名单在 host，客户端只渲染；读不到就如实记下原因，不假装有表单。 */
    async loadSpecs() {
        try {
            this.set({ formSpecs: await (0, api_1.fetchFormSpecs)(), specError: null });
        }
        catch (error) {
            this.set({ formSpecs: [], specError: messageOf(error) });
        }
    }
    /**
     * 在工作台内确认一次落锤。
     *
     * 不做乐观更新：成功后就重新读（host 也会通过 SSE 推一条），失败原样抛出给界面显示。
     * `statementIds` 只对人工匹配有意义；重试（带 confirmationId）时必须带同一组流水，
     * 否则第二次调用写进去的对象就不是人看过摘要的那一组。
     */
    async confirm(action, comment, confirmationId, statementIds) {
        const taskId = this.state.selection.taskId;
        if (taskId === null)
            throw new Error('没有选中的任务');
        const sessionId = this.state.sessionId;
        if (sessionId === null)
            throw new Error('这条任务还没绑定会话：重新选中任务后再落锤');
        let result;
        try {
            result = await (0, api_1.confirmTask)({ taskId, sessionId, action, comment, confirmationId, statementIds });
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        if (result.needConfirmation === true) {
            // 还没落锤：把服务端生成的摘要交给界面，员工点头后再带 confirmationId 调一次
            this.set({ confirmation: result.confirmation ?? null });
            return;
        }
        this.set({ confirmation: null });
        // 先刷清单：落锤后任务可能已办结离开清单，此时再读详情只会拿到 404；
        // 清单刷新会把已离开的选中项退回未选中，只有仍在清单里才补读详情。
        await this.refreshTasks();
        if (this.state.selection.taskId !== null)
            await this.refreshDetail();
        // 落锤改的是单据状态（提交后不再是草稿）：编辑器要按后端事实重读
        await this.loadFilingEditor();
        await this.loadMatchEditor();
        await this.loadEntryBoard();
    }
    /**
     * 订阅 host 的写变化通知：**后端成功**之后才发，不是模型说「办完了」。
     * 命中的是当前任务就重读详情，顺手刷新清单。
     */
    watchServerChanges() {
        (0, api_1.subscribeTaskEvents)((event) => {
            if (event.kind === 'draft-proposal') {
                // 只认当前这条会话的提案：别的会话（别的任务）的建议不该填进这张表
                const current = this.state.sessionId ?? this.state.pageSessionId;
                if (event.sessionId !== undefined && event.sessionId !== current)
                    return;
                this.set({ proposal: {
                        sessionId: String(event.sessionId ?? ''),
                        proposalId: String(event.proposalId ?? ''),
                        objectType: String(event.objectType ?? ''),
                        fields: event.fields ?? {},
                    } });
                return;
            }
            if (event.kind === 'action-proposal') {
                // 办理建议同样只认当前会话、且必须落在当前选中的任务上：别把别的任务的建议
                // 展开到这条任务的办理框里。落锤仍由员工自己按，这里不做任何业务调用。
                const current = this.state.sessionId ?? this.state.pageSessionId;
                if (event.sessionId !== undefined && event.sessionId !== current)
                    return;
                if (typeof event.taskId !== 'number' || event.taskId !== this.state.selection.taskId)
                    return;
                this.set({ actionProposal: {
                        sessionId: String(event.sessionId ?? ''),
                        proposalId: String(event.proposalId ?? ''),
                        taskId: event.taskId,
                        action: String(event.action ?? ''),
                        label: String(event.label ?? event.action ?? ''),
                        comment: String(event.comment ?? ''),
                        statementIds: event.statementIds ?? [],
                    } });
                return;
            }
            if (event.kind === 'navigate') {
                // 会话驱动导航：只认当前这条会话的请求，别把别的任务的跳转执行到这张页面上
                if (this.isStaleNavigation(event))
                    return;
                void this.applyNavigation(event);
                return;
            }
            if (event.kind === 'draft-proposal-settled')
                return;
            const current = this.state.selection.taskId;
            this.set({ refreshedAt: event.at });
            // 命中当前任务、且不是自己点的那几次写：先刷清单，落锤后任务可能已办结离开清单，
            // 清单刷新会把已离开的选中项退回未选中，只有仍在清单里才补读详情（否则对着已办结任务拿 404）。
            const mine = typeof event.taskId === 'number' && event.taskId === current && event.origin !== 'workbench';
            void this.refreshTasks().then(() => {
                if (!mine || this.state.selection.taskId !== event.taskId)
                    return;
                void this.refreshDetail();
                void this.loadFilingEditor();
                void this.loadMatchEditor();
                void this.loadEntryBoard();
            });
            this.refreshBrowse();
        });
    }
    /**
     * 从页面通道回来（窗口重新获得焦点／标签页重新可见）时重取事实。
     * 跳转或关窗本身不是成功证据，所以不靠「回来」判断成败，只重新读。
     */
    watchReturnToPage() {
        const refresh = () => {
            if (document.visibilityState === 'hidden')
                return;
            // 令牌可能在后台过期/被撤销：状态也要重读，别等下一次操作失败才发现
            void this.refreshStatus();
            void this.refreshTasks();
            if (this.state.selection.taskId !== null)
                void this.refreshDetail();
            this.refreshBrowse();
        };
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
    }
    /** 已呈现的浏览视图重读当前页/当前笔；没打开就不预读。 */
    refreshBrowse() {
        if (this.state.menu === 'advances') {
            const list = this.state.applications;
            if (list.phase === 'ready')
                void this.openApplications(list.page, list.size);
            const detail = this.state.applicationDetail;
            if (detail.phase === 'ready' && detail.applicationId !== null)
                void this.openApplication(detail.applicationId);
        }
        if (this.state.menu === 'invoices' && this.state.invoiceBoard.phase === 'ready')
            void this.openInvoices();
    }
    /** SSE 可能重放：同一条 commandId 已处理过就不再执行。 */
    isStaleNavigation(event) {
        const current = this.state.sessionId ?? this.state.pageSessionId;
        if (event.sessionId !== undefined && event.sessionId !== current)
            return true;
        return typeof event.commandId === 'string' && this.appliedCommands.has(event.commandId);
    }
    /**
     * 回报导航的实际结局：加载成功 `applied`，失败 `unavailable`，目标不适用 `inactive`。
     *
     * 没有 commandId（旧 host）或回报失败都不回滚页面——页面已经呈现了，回执只是记账。
     */
    async reportNavigation(event, status) {
        const commandId = event.commandId;
        if (typeof commandId !== 'string' || commandId === '')
            return;
        this.navigationsInFlight.delete(commandId);
        if (this.appliedCommands.has(commandId))
            return;
        this.appliedCommands.add(commandId);
        while (this.appliedCommands.size > 200) {
            const oldest = this.appliedCommands.values().next().value;
            if (oldest === undefined)
                break;
            this.appliedCommands.delete(oldest);
        }
        const sessionId = event.sessionId ?? this.state.sessionId ?? this.state.pageSessionId;
        if (sessionId === null)
            return;
        try {
            await (0, api_1.acknowledgeNavigation)(commandId, sessionId, status, event.viewKey ?? null, event.params ?? null);
        }
        catch {
            // Host 重启后命令已不在登记表里：页面照常可用，不把回执失败报给员工
        }
    }
    /** 切菜单；列表类菜单顺手加载第一页（浏览是只读，不建会话、不写业务）。 */
    async openMenu(menu) {
        this.setMenu(menu);
        if (menu === 'advances')
            await this.openApplications(0);
        if (menu === 'invoices')
            await this.openInvoices();
    }
    /** 从任务上下文切进浏览页：当前不是「备用金 + 无任务」就先清掉选择。 */
    enterBrowse() {
        if (this.state.menu === 'advances' && this.state.selection.taskId === null)
            return;
        this.setMenu('advances');
    }
    /** 打开本人申请列表的一页；翻页失败保留旧页码但标错误。 */
    async openApplications(page = 0, size) {
        this.enterBrowse();
        const safePage = Number.isSafeInteger(page) && page >= 0 ? page : 0;
        const requested = Number.isSafeInteger(size) ? Number(size) : this.state.applications.size;
        const safeSize = requested >= MIN_PAGE_SIZE && requested <= MAX_PAGE_SIZE ? requested : DEFAULT_PAGE_SIZE;
        const seq = ++this.applicationsSeq;
        this.set({
            applications: {
                ...this.state.applications,
                phase: 'loading',
                page: safePage,
                size: safeSize,
                error: undefined,
            },
        });
        try {
            const response = await (0, api_1.fetchApplications)(safePage, safeSize);
            if (seq !== this.applicationsSeq)
                return 'superseded';
            this.set({
                applications: {
                    phase: 'ready',
                    page: response.page,
                    size: response.size,
                    hasMore: response.hasMore,
                    asOf: response.asOf,
                    items: response.items,
                },
            });
            return 'applied';
        }
        catch (error) {
            if (seq !== this.applicationsSeq)
                return 'superseded';
            this.set({
                applications: {
                    ...this.state.applications,
                    phase: 'error',
                    page: safePage,
                    size: safeSize,
                    error: messageOf(error),
                },
            });
            return 'failed';
        }
    }
    /** 打开单笔申请详情；列表留在背后，返回时不重新请求。 */
    async openApplication(applicationId) {
        if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
            throw new Error('打开申请详情需要正整数编号');
        }
        this.enterBrowse();
        const seq = ++this.applicationDetailSeq;
        this.set({ applicationDetail: { phase: 'loading', applicationId } });
        try {
            const response = await (0, api_1.fetchApplication)(applicationId);
            if (seq !== this.applicationDetailSeq)
                return 'superseded';
            this.set({
                applicationDetail: {
                    phase: 'ready',
                    applicationId,
                    asOf: response.asOf,
                    application: response.application,
                },
            });
            return 'applied';
        }
        catch (error) {
            if (seq !== this.applicationDetailSeq)
                return 'superseded';
            this.set({
                applicationDetail: { phase: 'error', applicationId, error: messageOf(error) },
            });
            return 'failed';
        }
    }
    /** 从详情退回列表：只清详情态，列表页码与缓存不动。 */
    closeApplication() {
        this.applicationDetailSeq += 1;
        this.set({ applicationDetail: idleApplicationDetail });
    }
    /* ---- 收票（UC-16-01） ---- */
    /** 打开票据板：读本人票据与公司抬头；抬头读不到只影响预填。 */
    async openInvoices() {
        if (this.state.menu !== 'invoices' || this.state.selection.taskId !== null)
            this.setMenu('invoices');
        const seq = ++this.invoiceSeq;
        this.set({ invoiceBoard: { ...this.state.invoiceBoard, phase: 'loading', error: undefined } });
        try {
            const response = await (0, api_1.fetchInvoiceBoard)();
            if (seq !== this.invoiceSeq)
                return 'superseded';
            this.set({
                invoiceBoard: {
                    phase: 'ready',
                    asOf: response.asOf ?? undefined,
                    items: response.items,
                    company: response.company,
                },
            });
            return 'applied';
        }
        catch (error) {
            if (seq !== this.invoiceSeq)
                return 'superseded';
            this.set({ invoiceBoard: { ...this.state.invoiceBoard, phase: 'error', error: messageOf(error) } });
            return 'failed';
        }
    }
    /** 打开一张空白的收票表单；抬头由界面用票据板上的公司登记预填。 */
    startInvoiceIntake() {
        this.set({ invoiceEditing: { id: null }, invoiceNote: null, pendingFill: null, fillNote: null });
    }
    /** 纠正某张被拒票据的票面并重验；票据必须仍在当前票据板上。 */
    startInvoiceRecheck(invoiceId) {
        const item = this.state.invoiceBoard.items.find((invoice) => invoice.id === invoiceId);
        if (item === undefined)
            throw new Error(`票据 #${invoiceId} 不在当前票据板上：刷新后再试`);
        this.set({ invoiceEditing: { id: invoiceId }, invoiceNote: null, pendingFill: null, fillNote: null });
    }
    closeInvoiceEditor() {
        this.set({ invoiceEditing: null, pendingFill: null, fillNote: null });
    }
    /**
     * 保存收票表单：新票走「验真并收票」，已拒票走「纠正后重验」。
     * 两种结局都如实说明——被拒不是失败，票面纠正后还能再验。
     */
    async saveInvoice(material) {
        const editing = this.state.invoiceEditing;
        if (editing === null)
            throw new Error('没有正在填的收票表单');
        let invoice;
        try {
            invoice = editing.id === null ? await (0, api_1.receiveInvoice)(material) : await (0, api_1.recheckInvoice)(editing.id, material);
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        const label = invoice.invoiceNo ?? `#${invoice.id}`;
        const note = invoice.status === 'admitted'
            ? `票据 ${label} 已验真并准入。`
            : invoice.status === 'rejected'
                ? `票据 ${label} 未通过验真：${invoice.rejectionReason ?? '未给原因'}。可纠正票面后重验。`
                : `票据 ${label} 已登记，状态「${invoice.status ?? '未知'}」。`;
        this.set({ invoiceEditing: null, invoiceNote: note, pendingFill: null, fillNote: null });
        await this.openInvoices();
    }
    /* ---- 消费登记（UC-02-01） ---- */
    /** 当前选中的任务能不能登记消费：只有直报/备用金的报销草稿才可以。 */
    entryTargetOf() {
        const detail = this.state.selection.detail;
        const sessionId = this.state.sessionId;
        if (detail === undefined || sessionId === null)
            return null;
        const orderId = detail.objectId;
        const type = detail.objectType;
        if ((type !== 'advanceFiling' && type !== 'directFiling') || orderId === null)
            return null;
        return { taskId: detail.task.taskId, orderId, sessionId };
    }
    /** 读本单已登记的消费；不是报销填报任务就清空（不拿别的任务的消费冒充）。 */
    async loadEntryBoard() {
        const target = this.entryTargetOf();
        if (target === null) {
            this.entrySeq += 1;
            this.set({ entryBoard: idleEntryBoard, entryFormOpen: false });
            return;
        }
        const seq = ++this.entrySeq;
        this.set({ entryBoard: { ...this.state.entryBoard, phase: 'loading', error: undefined } });
        try {
            const board = await (0, api_1.fetchEntries)(target.sessionId);
            if (seq !== this.entrySeq)
                return;
            this.set({
                entryBoard: { phase: 'ready', taskId: board.taskId, orderId: board.orderId, entries: board.entries },
            });
        }
        catch (error) {
            if (seq !== this.entrySeq)
                return;
            this.set({ entryBoard: { ...this.state.entryBoard, phase: 'error', error: messageOf(error) } });
        }
    }
    startEntryIntake() {
        if (this.entryTargetOf() === null)
            throw new Error('当前任务不是可登记消费的报销填报');
        this.set({ entryFormOpen: true });
    }
    closeEntryIntake() {
        this.set({ entryFormOpen: false });
    }
    /** 在绑定的草稿报销单里登记一笔消费；登记后重读本单消费（并刷新填报候选）。 */
    async saveEntry(material) {
        const target = this.entryTargetOf();
        if (target === null)
            throw new Error('当前任务不是可登记消费的报销填报');
        try {
            await (0, api_1.createEntry)(target.sessionId, material);
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        this.set({ entryFormOpen: false });
        await this.loadEntryBoard();
        if (this.state.selection.detail?.objectType === 'advanceFiling')
            await this.loadFilingEditor();
    }
    /* ---- 流水导入 ---- */
    /** 打开流水导入页；带文件路径就顺手试算一次（不落库）。 */
    async openStatements(file) {
        this.setMenu('statements');
        const next = (file ?? '').trim();
        if (next === '')
            return 'applied';
        this.set({ statement: { ...this.state.statement, file: next } });
        return this.previewStatements();
    }
    /** 改文件路径：旧的试算与导入结果都属于上一个文件，一并清掉。 */
    setStatementFile(file) {
        this.statementSeq += 1;
        this.set({ statement: { ...idleStatement, file } });
    }
    /** 按路径读工作区文件并试算：服务端解析原件，助手和页面都不自己拆行。 */
    async previewStatements() {
        const file = this.state.statement.file.trim();
        if (file === '') {
            this.set({
                statement: { ...this.state.statement, phase: 'error', error: '先填工作区里的流水文件路径' },
            });
            return 'failed';
        }
        const seq = ++this.statementSeq;
        this.set({
            statement: {
                ...this.state.statement,
                file,
                phase: 'loading',
                error: undefined,
                note: null,
                confirmation: null,
            },
        });
        try {
            const response = await (0, api_1.fetchStatementPreview)(file);
            if (seq !== this.statementSeq)
                return 'superseded';
            this.set({
                statement: {
                    ...this.state.statement,
                    phase: 'ready',
                    file,
                    resolved: response.file,
                    preview: response.preview,
                    batch: null,
                    error: undefined,
                },
            });
            return 'applied';
        }
        catch (error) {
            if (seq !== this.statementSeq)
                return 'superseded';
            this.set({ statement: { ...this.state.statement, phase: 'error', error: messageOf(error) } });
            return 'failed';
        }
    }
    /**
     * 整批导入：第一次调用拿 428 摘要，员工在页面里点头后再带 confirmationId 调一次。
     * 重试仍读同一路径的文件；后端按文件摘要绑确认，文件被换过即失效。
     */
    async importStatements(confirmationId) {
        const file = this.state.statement.file.trim();
        if (file === '')
            throw new Error('先读取并试算一次，确认文件能被接收');
        const sessionId = this.state.pageSessionId;
        if (sessionId === null)
            throw new Error('页面会话还没建好：稍等再试');
        let result;
        try {
            result = await (0, api_1.importStatements)({ sessionId, file, confirmationId });
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        if (result.needConfirmation === true) {
            this.set({
                statement: { ...this.state.statement, confirmation: result.confirmation ?? null, note: null },
            });
            return;
        }
        const batch = result.batch ?? null;
        this.set({
            statement: {
                ...this.state.statement,
                confirmation: null,
                batch,
                note: batch === null ? '整批已入库。' : statementBatchNote(batch),
            },
        });
    }
    async confirmStatementImport() {
        const confirmationId = this.state.statement.confirmation?.confirmationId;
        if (confirmationId === undefined || confirmationId === null)
            throw new Error('没有待确认的导入');
        await this.importStatements(confirmationId);
    }
    closeStatementConfirmation() {
        this.set({ statement: { ...this.state.statement, confirmation: null } });
    }
    /* ---- 发票导入（UC-16-01 V7、REV-EXP-59）---- */
    /** 打开发票导入页；带文件路径就顺手试算一次（不落库）。 */
    async openInvoiceImport(file) {
        this.setMenu('invoices-import');
        const next = (file ?? '').trim();
        if (next === '')
            return 'applied';
        this.set({ invoiceImport: { ...this.state.invoiceImport, file: next } });
        return this.previewInvoiceImport();
    }
    /** 改文件路径：旧的试算与导入结果都属于上一个文件，一并清掉。 */
    setInvoiceImportFile(file) {
        this.invoiceImportSeq += 1;
        this.set({ invoiceImport: { ...idleInvoiceImport, file } });
    }
    /** 按路径读工作区文件并试算：服务端解析原件并逐行分类，页面不自己拆行。 */
    async previewInvoiceImport() {
        const file = this.state.invoiceImport.file.trim();
        if (file === '') {
            this.set({
                invoiceImport: { ...this.state.invoiceImport, phase: 'error', error: '先填工作区里的发票记录文件路径' },
            });
            return 'failed';
        }
        const seq = ++this.invoiceImportSeq;
        this.set({
            invoiceImport: {
                ...this.state.invoiceImport,
                file,
                phase: 'loading',
                error: undefined,
                note: null,
                confirmation: null,
            },
        });
        try {
            const response = await (0, api_1.fetchInvoicePreview)(file);
            if (seq !== this.invoiceImportSeq)
                return 'superseded';
            this.set({
                invoiceImport: {
                    ...this.state.invoiceImport,
                    phase: 'ready',
                    file,
                    resolved: response.file,
                    preview: response.preview,
                    batch: null,
                    error: undefined,
                },
            });
            return 'applied';
        }
        catch (error) {
            if (seq !== this.invoiceImportSeq)
                return 'superseded';
            this.set({ invoiceImport: { ...this.state.invoiceImport, phase: 'error', error: messageOf(error) } });
            return 'failed';
        }
    }
    /**
     * 整批导入：第一次调用拿 428 摘要，员工在页面里点头后再带 confirmationId 调一次。
     * 重试仍读同一路径的文件；后端按文件摘要绑确认，文件被换过即失效。
     */
    async importInvoices(confirmationId) {
        const file = this.state.invoiceImport.file.trim();
        if (file === '')
            throw new Error('先读取并试算一次，确认文件能被接收');
        const sessionId = this.state.pageSessionId;
        if (sessionId === null)
            throw new Error('页面会话还没建好：稍等再试');
        let result;
        try {
            result = await (0, api_1.importInvoices)({ sessionId, file, confirmationId });
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        if (result.needConfirmation === true) {
            this.set({
                invoiceImport: { ...this.state.invoiceImport, confirmation: result.confirmation ?? null, note: null },
            });
            return;
        }
        const batch = result.batch ?? null;
        this.set({
            invoiceImport: {
                ...this.state.invoiceImport,
                confirmation: null,
                batch,
                note: batch === null ? '整批已入库。' : invoiceBatchNote(batch),
            },
        });
    }
    async confirmInvoiceImport() {
        const confirmationId = this.state.invoiceImport.confirmation?.confirmationId;
        if (confirmationId === undefined || confirmationId === null)
            throw new Error('没有待确认的导入');
        await this.importInvoices(confirmationId);
    }
    closeInvoiceConfirmation() {
        this.set({ invoiceImport: { ...this.state.invoiceImport, confirmation: null } });
    }
    /** 当前会话的待发引用；页面会话还没建好时先看暂存键。 */
    currentReferences() {
        return this.state.references[this.referenceKey()] ?? [];
    }
    referenceKey() {
        return this.state.sessionId ?? this.state.pageSessionId ?? PENDING_REFERENCE_SCOPE;
    }
    /** 加入/移出当前会话的提问引用；只改本地待发集合，不发送、不读业务。 */
    toggleReference(reference) {
        const key = this.referenceKey();
        const current = this.state.references[key] ?? [];
        const exists = current.some((item) => item.objectType === reference.objectType && item.objectId === reference.objectId);
        const next = exists
            ? current.filter((item) => !(item.objectType === reference.objectType && item.objectId === reference.objectId))
            : [...current, reference];
        const references = { ...this.state.references };
        if (next.length === 0)
            delete references[key];
        else
            references[key] = next;
        this.set({ references });
    }
    removeReference(reference) {
        const key = this.referenceKey();
        const current = this.state.references[key] ?? [];
        const next = current.filter((item) => !(item.objectType === reference.objectType && item.objectId === reference.objectId));
        const references = { ...this.state.references };
        if (next.length === 0)
            delete references[key];
        else
            references[key] = next;
        this.set({ references });
    }
    /**
     * 发送成功后只结算这一次发出去的引用；等待期间新选的保留，失败时全部保留。
     * 不能整桶清空：发送期间员工仍可继续挑选，那些没发出去的内容不属于本次结果。
     */
    settleSentReferences(sessionId, sent) {
        const current = this.state.references[sessionId] ?? [];
        const sentKeys = new Set(sent.map((item) => `${item.objectType}:${item.objectId}`));
        const next = current.filter((item) => !sentKeys.has(`${item.objectType}:${item.objectId}`));
        const references = { ...this.state.references };
        if (next.length === 0)
            delete references[sessionId];
        else
            references[sessionId] = next;
        this.set({ references });
    }
    /**
     * 打开某个对象类型的新建表单。
     *
     * 不需要额外登录：工作台的身份就是实例的助手令牌，建草稿只用 propose 能力。
     */
    async startCreate(objectType) {
        const spec = this.requireSpec(objectType);
        if (!spec.creatable)
            throw new Error(`「${spec.title}」不能在工作台里新建`);
        const version = this.seq;
        const taskId = this.state.selection.taskId;
        await this.ensureOptionsFor(spec);
        // 等待前置事实期间切了任务：这次请求只属于原来的页面语境，不能再打开表单
        if (version !== this.seq || taskId !== this.state.selection.taskId)
            return 'inactive';
        this.set({ editing: { objectType, mode: 'new', objectId: null }, pendingFill: null, fillNote: null });
        return 'applied';
    }
    /**
     * 打开当前任务的「改草稿 / 驳回后修订」表单；表单类型由详情里的对象类型决定。
     * @param mode update | revise
     */
    async startEdit(mode) {
        const detail = this.state.selection.detail;
        const objectType = detail?.objectType ?? null;
        const objectId = detail?.objectId ?? null;
        if (objectType === null || objectId === null)
            throw new Error('这条任务没有可编辑的业务对象');
        const spec = this.requireSpec(objectType);
        const version = this.seq;
        await this.ensureOptionsFor(spec);
        // 表单的初值来自当前详情；详情换过就不能再沿用这次预读，否则目标、初值会各说各话
        const current = this.state.selection.detail;
        if (version !== this.seq || current?.objectId !== objectId || current?.objectType !== objectType) {
            return 'inactive';
        }
        this.set({ editing: { objectType, mode, objectId }, pendingFill: null, fillNote: null });
        return 'applied';
    }
    closeEditor() {
        this.set({ editing: null, pendingFill: null, fillNote: null });
    }
    requireSpec(objectType) {
        const spec = (this.state.formSpecs ?? []).find((item) => item.objectType === objectType);
        if (spec === undefined)
            throw new Error(`对象类型「${objectType}」没有可编辑表单`);
        return spec;
    }
    /** 这张表单要用到前置事实（候选清单或只读项）才去读；读一次就缓存。 */
    async ensureOptionsFor(spec) {
        const needed = spec.fields.some((field) => field.options !== undefined) || spec.statics.length > 0;
        if (needed)
            await this.ensureOptions();
    }
    /** 表单前置事实：读一次就缓存；失败原样抛给界面。 */
    async ensureOptions() {
        if (this.state.applicationOptions !== null)
            return this.state.applicationOptions;
        const options = await (0, api_1.fetchApplicationOptions)();
        this.set({ applicationOptions: options });
        return options;
    }
    /**
     * 保存表单：写通道按对象类型分派（目前只有备用金申请有后端写契约），
     * 字段由 host 按同一份白名单再清洗一次。
     */
    async saveMaterial(material) {
        const editing = this.state.editing;
        if (editing === null)
            throw new Error('没有正在编辑的表单');
        try {
            if (editing.objectType !== 'expenseApplication') {
                throw new Error(`对象类型「${editing.objectType}」还没有接入写通道`);
            }
            if (editing.mode === 'new') {
                await (0, api_1.createApplication)(material);
            }
            else {
                if (editing.objectId === null)
                    throw new Error('没有正在编辑的对象');
                await (0, api_1.saveApplication)(editing.objectId, material, editing.mode);
            }
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        this.set({ editing: null });
        await this.refreshTasks();
        if (editing.mode !== 'new')
            await this.refreshDetail();
    }
    /** 作废草稿（V2）：必须写原因。 */
    async abandon(reason) {
        const detail = this.state.selection.detail;
        const applicationId = detail?.objectId ?? null;
        if (applicationId === null || detail?.objectType !== 'expenseApplication') {
            throw new Error('这条任务没有可作废的申请对象');
        }
        try {
            await (0, api_1.abandonApplication)(applicationId, reason);
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        await this.refreshTasks();
        await this.refreshDetail();
    }
    /* ---- 报销填报（advanceFiling）编辑器 ---- */
    /** 这条会话绑定的报销单与页面会话；不是填报任务就不给读写。 */
    requireFilingTarget() {
        const detail = this.state.selection.detail;
        const sessionId = this.state.sessionId;
        const orderId = detail?.objectId ?? null;
        if (detail?.objectType !== 'advanceFiling' || orderId === null) {
            throw new Error('当前选中的任务不是报销填报');
        }
        if (sessionId === null)
            throw new Error('这条任务还没绑定会话：重新选中任务后再操作单据');
        return { orderId, sessionId };
    }
    /** 读一份编辑快照（单据事实 + 候选消费 + 候选票据）；整单重读，草稿行随之重置。 */
    async loadFilingEditor() {
        const detail = this.state.selection.detail;
        const sessionId = this.state.sessionId;
        const orderId = detail?.objectId ?? null;
        if (detail?.objectType !== 'advanceFiling' || orderId === null || sessionId === null) {
            this.filingSeq += 1;
            this.set({ filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq } });
            return;
        }
        const seq = ++this.filingSeq;
        this.set({ filing: { ...this.state.filing, phase: 'loading', error: undefined } });
        try {
            const editor = await (0, api_1.fetchFilingEditor)(orderId, sessionId);
            if (seq !== this.filingSeq)
                return;
            this.set({
                filing: { phase: 'ready', editor, error: undefined, dirty: false, resetSeq: this.state.filing.resetSeq + 1 },
            });
        }
        catch (error) {
            if (seq !== this.filingSeq)
                return;
            this.set({
                filing: {
                    phase: 'error',
                    error: messageOf(error),
                    dirty: false,
                    resetSeq: this.state.filing.resetSeq,
                },
            });
        }
    }
    /** 写成功后把后端此刻的单据事实写回编辑器；reset 才会清掉本地草稿行。 */
    applyFiling(filing, mode) {
        const editor = this.state.filing.editor;
        if (editor === undefined)
            return;
        // 候选票据的「已选」跟着单据事实走：否则选入后按钮仍写「选入本单」，人会重复点同一张。
        const selectedIds = new Set(filing.selectedInvoices.map((invoice) => invoice.id));
        const invoices = editor.invoices.ok
            ? {
                ...editor.invoices,
                items: editor.invoices.items.map((invoice) => ({ ...invoice, selected: selectedIds.has(invoice.id) })),
            }
            : editor.invoices;
        this.set({
            filing: {
                phase: 'ready',
                editor: { ...editor, filing, invoices },
                error: undefined,
                dirty: mode === 'reset' ? false : this.state.filing.dirty,
                resetSeq: mode === 'reset' ? this.state.filing.resetSeq + 1 : this.state.filing.resetSeq,
            },
        });
    }
    /** 选入一张票据（会占用它）；行级配对不改，随「保存整单」一起写。 */
    async selectFilingEvidence(invoiceId) {
        const { orderId, sessionId } = this.requireFilingTarget();
        try {
            this.applyFiling(await (0, api_1.selectFilingEvidence)(orderId, sessionId, invoiceId), 'reconcile');
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
    }
    /** 移出一张票据：后端会解除它的全部行级配对；本地草稿里对应的配对随之剔掉。 */
    async removeFilingEvidence(invoiceId) {
        const { orderId, sessionId } = this.requireFilingTarget();
        try {
            this.applyFiling(await (0, api_1.removeFilingEvidence)(orderId, sessionId, invoiceId), 'reconcile');
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
    }
    /** 整单替换明细与行级配对；成功后草稿行按后端事实重置。 */
    async saveFilingLines(lines) {
        const { orderId, sessionId } = this.requireFilingTarget();
        try {
            this.applyFiling(await (0, api_1.saveFilingLines)(orderId, sessionId, lines), 'reset');
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
    }
    /** 作废报销草稿：必须写原因；释放全部征召占用。 */
    async abandonFiling(reason) {
        const { orderId, sessionId } = this.requireFilingTarget();
        try {
            this.applyFiling(await (0, api_1.abandonFiling)(orderId, sessionId, reason), 'reset');
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        await this.refreshTasks();
        await this.refreshDetail();
    }
    /** 编辑器回报「明细草稿有未保存改动」。 */
    setFilingDirty(dirty) {
        if (this.state.filing.dirty === dirty)
            return;
        this.set({ filing: { ...this.state.filing, dirty } });
    }
    /* ---- 流水匹配（UC-13-02）编辑器 ---- */
    /**
     * 读一份匹配快照（安排事实 + 候选流水）。
     *
     * 只有「已声明、可匹配」的资金安排才有编辑器：待声明的任务只办 declare，候选端点也还不
     * 可用。每次重读都清空本地勾选——旧的候选可能已经不在清单里。
     */
    async loadMatchEditor() {
        const detail = this.state.selection.detail;
        const sessionId = this.state.sessionId;
        const arrangementId = detail?.objectId ?? null;
        const matching = detail?.objectType === 'fundArrangement' &&
            (0, renderers_1.actionsOf)(detail.detail).some((item) => item.action === 'matchAuto' || item.action === 'matchManual');
        if (!matching || arrangementId === null || sessionId === null) {
            this.matchSeq += 1;
            this.set({ match: { ...idleMatch, resetSeq: this.state.match.resetSeq } });
            return;
        }
        const seq = ++this.matchSeq;
        this.set({ match: { ...this.state.match, phase: 'loading', error: undefined } });
        try {
            const editor = await (0, api_1.fetchMatchEditor)(arrangementId, sessionId);
            if (seq !== this.matchSeq)
                return;
            this.set({
                match: { phase: 'ready', editor, error: undefined, resetSeq: this.state.match.resetSeq + 1 },
            });
        }
        catch (error) {
            if (seq !== this.matchSeq)
                return;
            this.set({
                match: { phase: 'error', error: messageOf(error), resetSeq: this.state.match.resetSeq },
            });
        }
    }
    /**
     * 执行一次会话驱动的导航。
     *
     * 三条去处：开新建表单、开（当前或指定）草稿的修改表单、选中某条任务。
     * 带 form 就预填——和「打开修改」是同一张表单，之后可改可存。
     * 表单类型由 host 在事件里给出（`objectType`），客户端不自己猜。
     */
    async applyNavigation(event) {
        const form = event.form ?? null;
        const commandId = typeof event.commandId === 'string' ? event.commandId : '';
        // 在接收时就登记：两条重复命令不能同时读两遍，后来者复用第一次执行的结局
        if (commandId !== '') {
            if (this.appliedCommands.has(commandId) || this.navigationsInFlight.has(commandId))
                return;
            this.navigationsInFlight.add(commandId);
        }
        try {
            if (event.viewKey === 'application.list') {
                const page = pageOf(event.params?.page);
                const size = sizeOf(event.params?.size, this.state.applications.size);
                // 列表导航要把详情收起来，否则页面还停在上一笔，不能报 applied
                this.closeApplication();
                await this.reportNavigation(event, loadStatus(await this.openApplications(page, size)));
                return;
            }
            if (event.viewKey === 'application.detail') {
                const applicationId = event.params?.applicationId;
                if (applicationId === undefined || !Number.isSafeInteger(applicationId) || applicationId <= 0) {
                    this.sessionFailed('这条导航没有可打开的申请');
                    await this.reportNavigation(event, 'unavailable');
                    return;
                }
                await this.reportNavigation(event, loadStatus(await this.openApplication(applicationId)));
                return;
            }
            if (event.target === 'invoice-intake') {
                // 收票表单挂在票据板上：先切进收票菜单并读出票据板（抬头预填也用它）
                const loaded = loadStatus(await this.openInvoices());
                if (loaded !== 'applied') {
                    await this.reportNavigation(event, loaded);
                    return;
                }
                this.startInvoiceIntake();
                if (form !== null)
                    this.set({ pendingFill: form });
                await this.reportNavigation(event, 'applied');
                return;
            }
            if (event.target === 'statement-import') {
                // 流水导入挂在页面级：带路径就顺手试算，员工再决定整批导入
                const file = typeof form?.file === 'string' ? form.file.trim() : '';
                await this.reportNavigation(event, loadStatus(await this.openStatements(file === '' ? undefined : file)));
                return;
            }
            if (event.target === 'invoice-import') {
                // 发票导入同样挂在页面级：带路径就顺手试算，员工再决定整批入库
                const file = typeof form?.file === 'string' ? form.file.trim() : '';
                await this.reportNavigation(event, loadStatus(await this.openInvoiceImport(file === '' ? undefined : file)));
                return;
            }
            if (event.target === 'open-task' && typeof event.taskId === 'number') {
                // 选中失败不能回报 applied：回执要说明这次导航实际有没有落到目标上
                const outcome = await this.select(event.taskId);
                await this.reportNavigation(event, outcome === 'applied' ? 'applied' : outcome === 'failed' ? 'unavailable' : 'inactive');
                return;
            }
            if (event.target === 'new-application') {
                const outcome = await this.startCreate(event.objectType ?? this.creatableType());
                if (outcome !== 'applied') {
                    await this.reportNavigation(event, 'inactive');
                    return;
                }
                if (form !== null)
                    this.set({ pendingFill: form });
                await this.reportNavigation(event, 'applied');
                return;
            }
            if (event.target === 'edit-application') {
                // 指定了 taskId 就先切过去；否则用当前选中的草稿
                if (typeof event.taskId === 'number' && event.taskId !== this.state.selection.taskId) {
                    const selected = await this.select(event.taskId);
                    if (selected !== 'applied') {
                        await this.reportNavigation(event, selected === 'failed' ? 'unavailable' : 'inactive');
                        return;
                    }
                }
                const current = this.state.selection.detail;
                const available = current === undefined ? [] : (0, renderers_1.actionsOf)(current.detail);
                const mode = available.some((item) => item.action === 'revise') ? 'revise' : 'update';
                if (!available.some((item) => item.action === 'update' || item.action === 'revise')) {
                    this.sessionFailed('当前选中的任务不是可编辑的草稿，没法打开修改表单');
                    await this.reportNavigation(event, 'inactive');
                    return;
                }
                const opened = await this.startEdit(mode);
                if (opened !== 'applied') {
                    await this.reportNavigation(event, 'inactive');
                    return;
                }
                if (form !== null)
                    this.set({ pendingFill: form });
                await this.reportNavigation(event, 'applied');
                return;
            }
            await this.reportNavigation(event, 'inactive');
        }
        catch (error) {
            this.sessionFailed(messageOf(error));
            await this.reportNavigation(event, 'unavailable');
        }
    }
    /** 可新建的表单类型（host 规格里 `creatable` 的第一个）。 */
    creatableType() {
        const spec = (this.state.formSpecs ?? []).find((item) => item.creatable);
        if (spec === undefined)
            throw new Error('工作台现在没有可新建的表单');
        return spec.objectType;
    }
    /** 页面会话：开表单时创建一条不绑定任务的会话，用完留着（切回来还能接着聊）。 */
    setPageSession(sessionId) {
        // 页面会话建好前选的引用，跟着迁到真实会话下；否则它们会留在暂存键里看不见
        const references = { ...this.state.references };
        const pending = references[PENDING_REFERENCE_SCOPE];
        if (pending !== undefined) {
            references[sessionId] = [...(references[sessionId] ?? []), ...pending];
            delete references[PENDING_REFERENCE_SCOPE];
        }
        this.set({ pageSessionId: sessionId, references });
    }
    /**
     * 采用提案：把建议字段交给表单，由表单决定填哪些（用户改过的项不覆盖）。
     *
     * 不在这里直接收卡片：填入结果由 `reportFill` 回报，一项都没填进去时卡片要留着，
     * 否则员工会以为建议已经生效。
     */
    async acceptProposal() {
        const proposal = this.state.proposal;
        if (proposal === null)
            return;
        this.set({ pendingFill: proposal.fields, filling: proposal });
    }
    /**
     * 跨页面采用：为了打开表单先切了页面，提案卡片已随导航收起，但字段还要交给新表单。
     *
     * 与 `acceptProposal` 的差别：拿的是点击时捕获的提案（`state.proposal` 已被清空），
     * 且立即向 host 回执「已采用」——卡片不在了，不能再等表单回报。
     */
    async applyProposalFields(proposal) {
        this.set({ pendingFill: proposal.fields, filling: null, proposal: null, fillNote: null });
        try {
            await (0, api_1.settleProposal)(proposal.sessionId, proposal.proposalId, 'accepted');
        }
        catch {
            // 回执失败不影响填表：字段已经交给表单
        }
    }
    /** 表单回报这次填了哪些、保留了哪些、哪些填不进去。 */
    async reportFill(result) {
        const proposal = this.state.filling;
        this.set({ pendingFill: null, filling: null });
        const { applied, skipped, unresolved } = result;
        if (applied.length === 0 && skipped.length === 0 && unresolved.length === 0)
            return;
        const parts = [];
        if (applied.length > 0)
            parts.push(`已填入：${applied.join('、')}`);
        if (skipped.length > 0)
            parts.push(`保留你自己的修改：${skipped.join('、')}`);
        if (unresolved.length > 0)
            parts.push(`助手给的${unresolved.join('、')}不在你的可选范围内，没有填入`);
        // 还有没填进去的项时卡片留着：员工可以自己改，也可以忽略
        const settled = applied.length > 0 && unresolved.length === 0;
        const kept = proposal !== null && !settled ? '；卡片还留着，可以手动填或忽略' : '';
        this.set({
            fillNote: `${parts.join('；')}${kept}。`,
            proposal: proposal === null || !settled ? this.state.proposal : null,
        });
        if (proposal === null || !settled)
            return;
        try {
            await (0, api_1.settleProposal)(proposal.sessionId, proposal.proposalId, 'accepted');
        }
        catch {
            // 通知失败不影响填表：卡片已经收了
        }
    }
    async dismissProposal() {
        const proposal = this.state.proposal;
        if (proposal === null)
            return;
        this.set({ proposal: null });
        try {
            await (0, api_1.settleProposal)(proposal.sessionId, proposal.proposalId, 'dismissed');
        }
        catch {
            // 同上：本地收卡片即可
        }
    }
    /** 收起办理建议卡片：本地收卡即可，host 侧不记状态、也没有回执要发。 */
    dismissActionProposal() {
        this.set({ actionProposal: null });
    }
    /** 收起待确认摘要（员工放弃这次落锤）。 */
    closeConfirmation() {
        this.set({ confirmation: null });
    }
    /** 只重读当前任务的详情（保持选择、绑定与会话不变）。 */
    async refreshDetail() {
        const taskId = this.state.selection.taskId;
        if (taskId === null)
            return;
        try {
            const detail = await (0, api_1.fetchTaskDetail)(taskId);
            if (this.state.selection.taskId !== taskId)
                return;
            this.set({
                selection: { ...this.state.selection, phase: 'ready', detail, error: undefined },
            });
        }
        catch (error) {
            if (this.state.selection.taskId !== taskId)
                return;
            this.set({ selection: { ...this.state.selection, error: messageOf(error) } });
        }
    }
    async refreshStatus() {
        const previous = this.state.status;
        this.set({ status: { ...this.state.status, phase: 'loading' } });
        try {
            const value = await (0, api_1.fetchStatus)();
            this.set({ status: { phase: 'ready', value } });
            // 同一页面换账号／换后端：旧范围的会话、引用与表单草稿都不能继续用
            const before = previous.phase === 'ready' ? previous.value : undefined;
            if (before !== undefined &&
                (before.serverNamespace !== value.serverNamespace || before.accountId !== value.accountId)) {
                this.resetScope();
            }
        }
        catch (error) {
            this.set({ status: { phase: 'error', error: messageOf(error) } });
        }
    }
    /** 当前选择代际：异步动作在 await 后用它确认目标没有被切走。 */
    selectionVersion() {
        return this.seq;
    }
    /** 身份范围变化：清掉只属于旧范围的本地状态，不替后端判断权限。 */
    resetScope() {
        this.seq += 1;
        this.applicationsSeq += 1;
        this.applicationDetailSeq += 1;
        this.invoiceSeq += 1;
        this.entrySeq += 1;
        this.statementSeq += 1;
        this.invoiceImportSeq += 1;
        this.appliedCommands.clear();
        this.navigationsInFlight.clear();
        this.set({
            tasks: { phase: 'loading', items: [] },
            selection: { phase: 'idle', taskId: null },
            sessionId: null,
            pageSessionId: null,
            sessionError: null,
            refreshedAt: null,
            confirmation: null,
            proposal: null,
            actionProposal: null,
            pendingFill: null,
            filling: null,
            fillNote: null,
            editing: null,
            applicationOptions: null,
            applications: { ...idleApplications, size: this.state.applications.size },
            applicationDetail: idleApplicationDetail,
            invoiceBoard: idleInvoiceBoard,
            invoiceEditing: null,
            invoiceNote: null,
            entryBoard: idleEntryBoard,
            entryFormOpen: false,
            statement: idleStatement,
            invoiceImport: idleInvoiceImport,
            references: {},
            filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
            match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
        });
        void this.refreshTasks();
    }
    async refreshTasks() {
        this.set({ tasks: { ...this.state.tasks, phase: 'loading', error: undefined } });
        try {
            const response = await (0, api_1.fetchTasks)();
            this.set({ tasks: { phase: 'ready', items: response.items, asOf: response.asOf } });
            // 清单刷新后，选中项若已不在清单里就退回未选中——不凭旧详情假装任务还在
            const selected = this.state.selection.taskId;
            if (selected !== null && !response.items.some((item) => item.taskId === selected)) {
                this.set({
                    selection: { phase: 'idle', taskId: null },
                    sessionId: null,
                    confirmation: null,
                    proposal: null,
                    actionProposal: null,
                    editing: null,
                    pendingFill: null,
                    filling: null,
                    fillNote: null,
                    filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
                    match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
                    entryBoard: idleEntryBoard,
                    entryFormOpen: false,
                });
            }
        }
        catch (error) {
            this.set({ tasks: { phase: 'error', items: [], error: messageOf(error) } });
        }
    }
    /**
     * 选择任务：一次请求拿到「详情 + 绑定 + 会话」，三者必然属于同一任务（V01）。
     * 不发送任何 prompt，也不在这里创建会话（会话由 host 的 ensure 建）。
     */
    async select(taskId) {
        const seq = ++this.seq;
        // 切任务就是离开浏览页：迟到的列表/详情响应不再写状态，导航回执按已切走记 inactive
        this.applicationsSeq += 1;
        this.applicationDetailSeq += 1;
        this.set({
            menu: null,
            selection: { phase: 'selecting', taskId },
            sessionError: null,
            // 换任务就是换上下文：上一条任务的待确认摘要、填表建议、打开的表单都不能带到新任务上
            confirmation: null,
            proposal: null,
            actionProposal: null,
            editing: null,
            pendingFill: null,
            filling: null,
            fillNote: null,
            filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
            match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
            invoiceEditing: null,
            invoiceNote: null,
            entryBoard: idleEntryBoard,
            entryFormOpen: false,
        });
        try {
            const response = await (0, api_1.selectTask)(taskId);
            if (seq !== this.seq)
                return 'inactive';
            this.set({
                selection: {
                    phase: 'ready',
                    taskId,
                    detail: response.detail,
                    binding: response.binding,
                    reused: response.reused,
                    confirm: response.confirm ?? null,
                },
                sessionId: response.binding.defaultSessionId,
            });
            if (response.detail.objectType === 'advanceFiling')
                void this.loadFilingEditor();
            if (response.detail.objectType === 'fundArrangement')
                void this.loadMatchEditor();
            // 直报与备用金的报销草稿都可以在详情里登记消费
            if (response.detail.objectType === 'advanceFiling' || response.detail.objectType === 'directFiling') {
                void this.loadEntryBoard();
            }
            return 'applied';
        }
        catch (error) {
            if (seq !== this.seq)
                return 'inactive';
            this.set({ selection: { phase: 'error', taskId, error: messageOf(error) }, sessionId: null });
            return 'failed';
        }
    }
    /** 右侧会话换成另一个（同一任务下的历史会话，或新建后由 host 记进绑定）。 */
    showSession(sessionId) {
        this.set({ sessionId, sessionError: null });
    }
    /** 把 host 记账后的绑定写回选择态（新建会话后会话列表要更新）。 */
    updateBinding(binding) {
        if (this.state.selection.taskId !== binding.taskId)
            return;
        this.set({ selection: { ...this.state.selection, binding } });
    }
    sessionFailed(message) {
        this.set({ sessionError: message });
    }
    toggleChat() {
        this.set({ chatCollapsed: !this.state.chatCollapsed });
    }
    /**
     * 切业务菜单：清掉当前任务选择、回到页面语境。
     *
     * 理由：菜单是「页面」，任务是「上下文」。如果留着任务会话而页面换成了菜单，
     * 右侧就成了隐藏的上一任务上下文——浏览页用页面会话，不让任务会话在页面背后继续代表某个任务。
     */
    setMenu(menu) {
        this.seq += 1;
        this.applicationsSeq += 1;
        this.applicationDetailSeq += 1;
        this.invoiceSeq += 1;
        this.entrySeq += 1;
        this.statementSeq += 1;
        this.invoiceImportSeq += 1;
        this.set({
            menu,
            selection: { phase: 'idle', taskId: null },
            sessionId: null,
            sessionError: null,
            confirmation: null,
            proposal: null,
            actionProposal: null,
            editing: null,
            pendingFill: null,
            filling: null,
            fillNote: null,
            filing: { ...idleFiling, resetSeq: this.state.filing.resetSeq },
            match: { ...idleMatch, resetSeq: this.state.match.resetSeq },
            // 换页就退出详情；列表缓存留着，回来时先显示旧页再按第一页重读
            applicationDetail: idleApplicationDetail,
            // 收票表单是页面级草稿：换页即收起；票据板缓存留着，回来先显示旧页再重读
            invoiceEditing: null,
            invoiceNote: null,
            entryBoard: idleEntryBoard,
            entryFormOpen: false,
            statement: idleStatement,
            invoiceImport: idleInvoiceImport,
        });
    }
}
exports.WorkbenchStore = WorkbenchStore;
exports.workbench = new WorkbenchStore();
/** 任务类型的中文名；未知类型原样显示，不假装支持。 */
const TASK_TYPE_LABELS = {
    advanceApproval: '备用金审批',
    reimbursementApproval: '报销审批',
    advanceDraft: '备用金填报',
    advanceRevision: '备用金修订',
    advanceBalance: '备用金余额处理',
    advanceRefund: '备用金退款',
    filingDraft: '报销填报',
    filingRevision: '报销修订',
    arrangementPending: '资金安排（待声明）',
    arrangementMatching: '资金安排（待匹配）',
};
/**
 * 有结构化详情视图的任务类型（对应 renderers.tsx 里的对象类型）。
 * 不在这个表里的类型只保留在清单里并标注「暂未接入」——不把原始字段倒给用户。
 */
exports.SUPPORTED_TASK_TYPES = [
    'advanceApproval',
    'reimbursementApproval',
    'arrangementPending',
    'arrangementMatching',
    'advanceDraft',
    'advanceRevision',
    'advanceBalance',
    'advanceRefund',
    'filingDraft',
    'filingRevision',
];
function taskTypeLabel(taskType) {
    return TASK_TYPE_LABELS[taskType] ?? taskType;
}
function isSupportedTask(task) {
    return exports.SUPPORTED_TASK_TYPES.includes(task.taskType);
}
function messageOf(error) {
    if (error instanceof Error && error.message !== '')
        return error.message;
    return String(error);
}
/** 导入批次的结局说明：入库笔数按服务端事实讲，不把「没有新增」说成成功以外的含义。 */
function statementBatchNote(batch) {
    const parts = [
        `批次 #${batch.id} 已受理`,
        `入库 ${batch.newCount} 笔`,
        `重复 ${batch.duplicateCount} 笔`,
        `错误 ${batch.errorCount} 笔`,
    ];
    const tail = batch.errorMessage === null || batch.errorMessage === '' ? '' : `；${batch.errorMessage}`;
    return `${parts.join('，')}${tail}。`;
}
/** 发票批次的结局说明：整批原子，被拒时讲清原因而不是只说失败。 */
function invoiceBatchNote(batch) {
    const parts = [
        `批次 #${batch.id} ${batch.result === 'stored' ? '已入库' : '整批拒绝'}`,
        `新增 ${batch.newCount} 张`,
        `重复 ${batch.duplicateCount} 张`,
        `错误 ${batch.errorCount} 张`,
    ];
    const tail = batch.errorMessage === null || batch.errorMessage === '' ? '' : `；${batch.errorMessage}`;
    return `${parts.join('，')}${tail}。`;
}
/** 一次浏览加载的结局 → 导航回执状态：被更新导航取代记 inactive，加载失败记 unavailable。 */
function loadStatus(result) {
    if (result === 'applied')
        return 'applied';
    return result === 'failed' ? 'unavailable' : 'inactive';
}
/** 导航参数里的页码：非法值按第一页处理，不去赌 host 会不会拒绝。 */
function pageOf(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
/** 导航参数里的页大小：越界退回当前页大小。 */
function sizeOf(value, fallback) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value))
        return fallback;
    return value >= MIN_PAGE_SIZE && value <= MAX_PAGE_SIZE ? value : fallback;
}
		},
		"toolviews": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApplicationListToolView = ApplicationListToolView;
exports.ApplicationDetailToolView = ApplicationDetailToolView;
const jsx_runtime_1 = require("react/jsx-runtime");
const renderers_1 = require("./renderers");
const store_1 = require("./store");
function resultValue(block) {
    const content = block.content ?? [];
    for (const item of content) {
        if (item === null || typeof item !== 'object')
            continue;
        const blockItem = item;
        if (blockItem.type !== 'text' || typeof blockItem.text !== 'string')
            continue;
        try {
            const parsed = JSON.parse(blockItem.text);
            return parsed !== null && typeof parsed === 'object' ? parsed : null;
        }
        catch {
            return null;
        }
    }
    return null;
}
function rawText(block) {
    const content = block.content ?? [];
    return content
        .map((item) => {
        if (item === null || typeof item !== 'object')
            return '';
        const blockItem = item;
        return blockItem.type === 'text' && typeof blockItem.text === 'string' ? blockItem.text : '';
    })
        .filter((text) => text !== '')
        .join('\n');
}
function asApplication(value) {
    if (value === null || typeof value !== 'object')
        return null;
    const facts = value;
    return typeof facts.id === 'number' ? facts : null;
}
function applicationsOf(value) {
    const data = value.data !== null && typeof value.data === 'object' ? value.data : {};
    return data;
}
function amountText(facts) {
    const amount = typeof facts.amount === 'string' ? facts.amount.trim() : '';
    if (amount === '')
        return '金额未知';
    const currency = typeof facts.currency === 'string' && facts.currency.trim() !== '' ? facts.currency : 'CNY';
    return `${amount} ${currency}`;
}
function statusText(facts) {
    const raw = typeof facts.status === 'string' ? facts.status.trim() : '';
    if (raw === '')
        return '状态未知';
    return renderers_1.APPLICATION_STATUS[raw] ?? raw;
}
function purposeText(facts) {
    return typeof facts.purpose === 'string' && facts.purpose.trim() !== ''
        ? facts.purpose.trim()
        : `申请 #${facts.id}`;
}
function Failure({ value, raw }) {
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: value?.message ?? '工具没有返回可读结果' }), raw === '' ? null : ((0, jsx_runtime_1.jsxs)("details", { children: [(0, jsx_runtime_1.jsx)("summary", { children: "\u539F\u59CB\u7ED3\u679C" }), (0, jsx_runtime_1.jsx)("pre", { className: "rmb-tool-raw", children: raw })] }))] }));
}
function ApplicationListToolView(props) {
    if (props.phase === 'preparing') {
        return ((0, jsx_runtime_1.jsx)("section", { className: "rmb-tool-card", children: (0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6B63\u5728\u51C6\u5907\u67E5\u8BE2\u2026" })] }) }));
    }
    if (props.phase === 'start') {
        return ((0, jsx_runtime_1.jsx)("section", { className: "rmb-tool-card", children: (0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6B63\u5728\u8BFB\u53D6\u672C\u4EBA\u7533\u8BF7\u2026" })] }) }));
    }
    const raw = rawText(props.block);
    const value = resultValue(props.block);
    if (value === null || value.status !== 'ok') {
        return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-tool-card", children: [(0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u8BFB\u53D6\u5931\u8D25" })] }), (0, jsx_runtime_1.jsx)(Failure, { value: value, raw: raw })] }));
    }
    const data = applicationsOf(value);
    const page = Number.isSafeInteger(data.page) && Number(data.page) >= 0 ? Number(data.page) : 0;
    const size = Number.isSafeInteger(data.size) && Number(data.size) > 0 ? Number(data.size) : 20;
    const items = Array.isArray(data.items)
        ? data.items.map(asApplication).filter((facts) => facts !== null)
        : [];
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-tool-card", children: [(0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7" }), (0, jsx_runtime_1.jsxs)("span", { className: "rmb-muted", children: ["\u7B2C ", page + 1, " \u9875 \u00B7 \u672C\u9875 ", items.length, " \u6761 \u00B7 ", data.hasMore === true ? '还有下一页' : '已到最后一页'] })] }), items.length === 0 ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8FD9\u4E00\u9875\u6CA1\u6709\u7533\u8BF7\u3002" }) : null, items.length > 0 ? ((0, jsx_runtime_1.jsx)("div", { className: "rmb-tool-list", children: items.map((facts) => ((0, jsx_runtime_1.jsxs)("button", { type: "button", className: "rmb-tool-item", onClick: () => void store_1.workbench.openApplication(facts.id), children: [(0, jsx_runtime_1.jsxs)("span", { children: [purposeText(facts), " \u00B7 #", facts.id] }), (0, jsx_runtime_1.jsxs)("span", { children: [amountText(facts), " \u00B7 ", statusText(facts)] })] }, facts.id))) })) : null, (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.openApplications(page, size), children: "\u5728\u5DE5\u4F5C\u53F0\u6253\u5F00\u8FD9\u4E00\u9875" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6309\u5DE5\u5177\u7ED3\u679C\u7684 page/size \u6253\u5F00\uFF1B\u4E0D\u6539\u53D8\u7533\u8BF7\u3002" })] })] }));
}
function ApplicationDetailToolView(props) {
    if (props.phase === 'preparing') {
        return ((0, jsx_runtime_1.jsx)("section", { className: "rmb-tool-card", children: (0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7\u8BE6\u60C5" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6B63\u5728\u51C6\u5907\u8BFB\u53D6\u2026" })] }) }));
    }
    if (props.phase === 'start') {
        return ((0, jsx_runtime_1.jsx)("section", { className: "rmb-tool-card", children: (0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7\u8BE6\u60C5" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6B63\u5728\u8BFB\u53D6\u2026" })] }) }));
    }
    const raw = rawText(props.block);
    const value = resultValue(props.block);
    if (value === null || value.status !== 'ok') {
        return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-tool-card", children: [(0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7\u8BE6\u60C5" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u8BFB\u53D6\u5931\u8D25" })] }), (0, jsx_runtime_1.jsx)(Failure, { value: value, raw: raw })] }));
    }
    const data = value.data !== null && typeof value.data === 'object' ? value.data : {};
    const facts = asApplication(data.application);
    if (facts === null) {
        return ((0, jsx_runtime_1.jsx)("section", { className: "rmb-tool-card", children: (0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5907\u7528\u91D1\u7533\u8BF7\u8BE6\u60C5" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u7ED3\u679C\u91CC\u6CA1\u6709\u7533\u8BF7\u5BF9\u8C61" })] }) }));
    }
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-tool-card", children: [(0, jsx_runtime_1.jsxs)("header", { className: "rmb-tool-head", children: [(0, jsx_runtime_1.jsxs)("strong", { children: ["\u5907\u7528\u91D1\u7533\u8BF7 #", facts.id] }), (0, jsx_runtime_1.jsxs)("span", { className: "rmb-muted", children: [amountText(facts), " \u00B7 ", statusText(facts)] })] }), (0, jsx_runtime_1.jsx)("p", { children: purposeText(facts) }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void store_1.workbench.openApplication(facts.id), children: "\u5728\u5DE5\u4F5C\u53F0\u6253\u5F00\u8FD9\u7B14\u7533\u8BF7" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6309\u7533\u8BF7 id \u6253\u5F00\uFF1B\u4E0D\u6539\u53D8\u7533\u8BF7\u3002" })] })] }));
}
		},
		};
		var __cache = {};
		function __require(id) {
			var key = id.replace(/^\.\//, "").replace(/\.js$/, "");
			if (!Object.prototype.hasOwnProperty.call(__modules, key)) return require(id);
			if (!Object.prototype.hasOwnProperty.call(__cache, key)) {
				var module = { exports: {} };
				__cache[key] = module;
				__modules[key](module, module.exports, __require);
			}
			return __cache[key].exports;
		}
		__require("index");
		return __cache["index"].exports;
	}
});
