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
exports.fetchTaskDetail = fetchTaskDetail;
exports.subscribeTaskEvents = subscribeTaskEvents;
exports.fetchApplicationOptions = fetchApplicationOptions;
exports.createApplication = createApplication;
exports.saveApplication = saveApplication;
exports.abandonApplication = abandonApplication;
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
async function fetchStatus() {
    const body = await request('/rmb/workspace/status');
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
/** 单条任务详情（刷新用；不建会话）。 */
async function fetchTaskDetail(taskId) {
    const body = await request(`/rmb/workspace/tasks/${taskId}`);
    if (body?.detail === undefined)
        throw new WorkspaceApiError(502, 'contract', '详情响应缺少 detail');
    return { ...body.detail, task: assertTask(body.detail.task) };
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
async function fetchApplicationOptions() {
    const body = await request('/rmb/workspace/applications/options');
    if (body?.options === undefined)
        throw new WorkspaceApiError(502, 'contract', '选项响应缺少 options');
    return body.options;
}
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
/**
 * 在工作台内完成一次落锤（走助手通道，不碰页面通道）。
 *
 * 第一次调用可能只拿到待确认摘要；带 `confirmId` 再调一次才真正执行。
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
		"application-form": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApplicationForm = ApplicationForm;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * 备用金申请表单（UC-01-01 步骤 1–3）。
 *
 * 为什么要有它：工作台不能只会「看任务 + 审批」。员工开一张新申请、改自己的草稿、
 * 驳回后修订，这些都是同一个业务动作的三个入口，所以共用这一张表单。
 *
 * 边界：
 * - 金额只收十进制字符串（后端也要十进制字符串，避免浮点）；步进校验在前端先拦一道。
 * - 收款账号由员工档案快照取得（V7），表单只展示、不可改。
 * - 保存只落草稿；提交是落锤，走确认通道（submit 动作）。
 */
const react_1 = require("react");
function ApplicationForm(props) {
    const [purpose, setPurpose] = (0, react_1.useState)(props.initial?.purpose ?? '');
    const [costCenter, setCostCenter] = (0, react_1.useState)(props.initial?.costCenter ?? props.options.costCenters[0]?.code ?? '');
    const [amount, setAmount] = (0, react_1.useState)(props.initial?.amount ?? '');
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [error, setError] = (0, react_1.useState)(null);
    const amountOk = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0;
    const canSave = purpose.trim() !== '' && costCenter !== '' && amountOk && !busy;
    const submit = async () => {
        if (!canSave)
            return;
        setBusy(true);
        setError(null);
        try {
            await props.onSave({ purpose: purpose.trim(), costCenter, amount: amount.trim() });
        }
        catch (failure) {
            setError(failure instanceof Error ? failure.message : String(failure));
        }
        finally {
            setBusy(false);
        }
    };
    const account = props.options.receivingAccountName === null
        ? null
        : `${props.options.receivingAccountName} · ${props.options.receivingAccountNo ?? ''}`;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u5907\u7528\u91D1\u7533\u8BF7" }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-form", children: [(0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u516C\u52A1\u4E8B\u7531\uFF08\u5FC5\u586B\uFF09" }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", value: purpose, onChange: (event) => setPurpose(event.target.value), placeholder: "\u4F8B\u5982\uFF1A\u5BA2\u6237\u62DC\u8BBF\u5DEE\u65C5", maxLength: 120 })] }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u8D39\u7528\u5F52\u5C5E\uFF08\u5FC5\u586B\uFF09" }), (0, jsx_runtime_1.jsx)("select", { className: "rmb-input", value: costCenter, onChange: (event) => setCostCenter(event.target.value), children: props.options.costCenters.map((center) => ((0, jsx_runtime_1.jsxs)("option", { value: center.code, children: [center.name, "\uFF08", center.code, "\uFF09"] }, center.code))) })] }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsxs)("span", { children: ["\u7533\u8BF7\u91D1\u989D\uFF08\u5FC5\u586B\uFF0CCNY", props.options.singleLimit === null ? '' : ` · 单笔上限 ${props.options.singleLimit}`, "\uFF09"] }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", inputMode: "decimal", value: amount, onChange: (event) => setAmount(event.target.value), placeholder: "\u4F8B\u5982\uFF1A3500.00" })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u6536\u6B3E\u8D26\u6237\uFF08\u6765\u81EA\u5458\u5DE5\u6863\u6848\uFF0C\u4E0D\u53EF\u6539\uFF09" }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-static", children: account ?? '档案里还没有收款账号，先去页面通道补全' })] })] }), amount.trim() !== '' && !amountOk ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: "\u91D1\u989D\u8981\u5199\u6210\u5341\u8FDB\u5236\u6570\u5B57\uFF08\u6700\u591A\u4E24\u4F4D\u5C0F\u6570\uFF09\uFF0C\u4E14\u5927\u4E8E 0" })) : null, error === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: error }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: !canSave, onClick: () => void submit(), children: busy ? '保存中…' : props.saveLabel }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: busy, onClick: props.onCancel, children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u4FDD\u5B58\u53EA\u843D\u8349\u7A3F\uFF1B\u63D0\u4EA4\u5BA1\u6279\u8981\u5728\u4EFB\u52A1\u91CC\u6309\u300C\u63D0\u4EA4\u5BA1\u6279\u300D\uFF0C\u7531\u4F60\u672C\u4EBA\u786E\u8BA4\u3002" })] })] }));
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
const application_form_1 = require("./application-form");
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
.rmb-loading { font-size: 12px; color: #7b8a83; }
`;
const MENUS = [
    { id: 'overview', label: '工作概览' },
    { id: 'reports', label: '报销单据' },
    { id: 'advances', label: '备用金申请' },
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
function Sidebar(props) {
    const state = useWorkbench();
    if (props.collapsed) {
        return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-sidebar rmb-rail", "aria-label": "\u4E3B\u5BFC\u822A\uFF08\u6536\u8D77\uFF09", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-rail-btn", "aria-label": "\u5C55\u5F00\u5BFC\u822A", onClick: () => clientCtx?.layout.toggleSidebar(), children: "\u2630" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-rail-mark", children: "\u8D26" })] }));
    }
    const { tasks, selection, status } = state;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-sidebar", "aria-label": "\u4E3B\u5BFC\u822A\u4E0E\u4EFB\u52A1", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-brand", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-brand-mark", children: "\u8D26" }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-brand-name", children: "\u8D39\u7528\u5DE5\u4F5C\u53F0" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-brand-sub", children: "RMB \u00B7 AGENT WORKSPACE" })] })] }), (0, jsx_runtime_1.jsxs)("nav", { className: "rmb-nav", "aria-label": "\u4E1A\u52A1\u5BFC\u822A", children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-nav-label", children: "Workspace" }), MENUS.map((menu) => ((0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-nav-item", "aria-current": state.menu === menu.id ? 'page' : undefined, onClick: () => store_1.workbench.setMenu(menu.id), children: menu.label }, menu.id)))] }), (0, jsx_runtime_1.jsxs)("section", { className: "rmb-tasks", "aria-label": "\u6211\u7684\u4EFB\u52A1", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-tasks-head", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u6211\u7684\u4EFB\u52A1" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-count", children: tasks.phase === 'ready' ? tasks.items.length : '–' }), (0, jsx_runtime_1.jsx)("button", { type: "button", onClick: () => void store_1.workbench.refreshTasks(), "aria-label": "\u5237\u65B0\u4EFB\u52A1\u6E05\u5355", children: "\u5237\u65B0" })] }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-new-row", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary rmb-btn-block", onClick: () => void store_1.workbench.startNewApplication().catch((error) => store_1.workbench.sessionFailed(String(error))), children: "+ \u65B0\u5EFA\u5907\u7528\u91D1\u7533\u8BF7" }) }), tasks.phase === 'loading' && tasks.items.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-task-hint", children: "\u6B63\u5728\u8BFB\u53D6\u4EFB\u52A1\u2026" })) : null, tasks.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-task-hint", "data-tone": "error", children: ["\u4EFB\u52A1\u6E05\u5355\u8BFB\u53D6\u5931\u8D25\uFF1A", tasks.error, status.phase === 'ready' && status.value?.token.configured === false
                                ? '（host 没有配置助手令牌）'
                                : ''] })) : null, tasks.phase === 'ready' && tasks.items.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-task-hint", children: "\u5F53\u524D\u6CA1\u6709\u5728\u529E\u4EFB\u52A1\u3002" })) : null, (0, jsx_runtime_1.jsx)("nav", { className: "rmb-task-list", "aria-label": "\u4EFB\u52A1\u5217\u8868", children: tasks.items.map((task) => {
                            const active = selection.taskId === task.taskId;
                            const unsupported = !(0, store_1.isSupportedTask)(task);
                            return ((0, jsx_runtime_1.jsxs)("button", { type: "button", className: "rmb-task", "aria-current": active ? 'true' : undefined, onClick: () => void store_1.workbench.select(task.taskId), children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-task-kind", children: (0, store_1.taskTypeLabel)(task.taskType) }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-name", children: task.taskName || `任务 ${task.taskId}` }), task.description ? (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-sub", children: task.description }) : null, unsupported ? (0, jsx_runtime_1.jsx)("span", { className: "rmb-task-note", children: "\u8BE5\u7C7B\u578B\u6682\u672A\u63A5\u5165\u8BE6\u60C5" }) : null] }, task.taskId));
                        }) })] }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-foot", children: status.phase === 'ready' && status.value?.ok
                    ? `DSH PROFILE · rmb-workspace · ${status.value.employeeName ?? status.value.accountId ?? '未知账号'}`
                    : 'DSH PROFILE · rmb-workspace' }), props.renderSlot ? props.renderSlot('sidebar.settings', { wide: true }) : null, (0, jsx_runtime_1.jsxs)("div", { className: "rmb-user", children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-avatar", children: (status.phase === 'ready' ? (status.value?.employeeName ?? '').slice(0, 1) : '') || '账' }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-user-meta", children: [(0, jsx_runtime_1.jsx)("span", { className: "rmb-user-name", children: status.phase === 'ready' && status.value?.employeeName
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
    if (value === undefined || value.ok) {
        if (value !== undefined && value.ok && value.token.expired === true) {
            return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u52A9\u624B\u4EE4\u724C\u5DF2\u8FC7\u671F" }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u8FC7\u671F\u65F6\u95F4 ", value.token.expiresAt ?? '未知', "\u3002\u8BFB\u4E0E\u5199\u90FD\u4F1A\u5931\u8D25\uFF1B\u8BF7\u5230\u9875\u9762\u901A\u9053\u300C\u52A9\u624B\u63A5\u5165\u300D\u91CD\u65B0\u7B7E\u53D1\uFF0C \u7136\u540E\u91CD\u542F DSH \u5B9E\u4F8B\uFF08host \u53EA\u4ECE\u8FDB\u7A0B\u73AF\u5883\u8BFB\u53D6\u4EE4\u724C\uFF0C\u4E0D\u652F\u6301\u5728\u9875\u9762\u5185\u7EED\u671F\uFF09\u3002"] })] }));
        }
        return null;
    }
    return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u5DE5\u4F5C\u53F0\u540E\u7AEF\u672A\u5C31\u7EEA" }), (0, jsx_runtime_1.jsx)("p", { children: value.error?.message ?? '未知原因' }), (0, jsx_runtime_1.jsxs)("p", { children: ["\u540E\u7AEF\uFF1A", value.backend, "\uFF08", value.serverNamespace, "\uFF09"] })] }));
}
/**
 * 助手的填表建议卡片。
 *
 * 两种情形共用一张卡：表单已经开着就「采用并填入」；表单没开（比如在草稿任务页说
 * 「修改金额到 4000」）就先「打开修改并填入」——打开的表单预填建议值，之后和新建时一样可改可存。
 */
function ProposalCard(props) {
    const fields = props.proposal.fields;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-proposal", role: "group", "aria-label": "\u52A9\u624B\u7684\u586B\u8868\u5EFA\u8BAE", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-proposal-title", children: props.canOpenEditor ? '助手建议修改这张申请（还没打开表单）' : '助手的填表建议（还没填进表单）' }), (0, jsx_runtime_1.jsxs)("ul", { className: "rmb-proposal-fields", children: [fields.purpose === undefined ? null : (0, jsx_runtime_1.jsxs)("li", { children: ["\u4E8B\u7531\uFF1A", fields.purpose] }), fields.costCenter === undefined ? null : (0, jsx_runtime_1.jsxs)("li", { children: ["\u8D39\u7528\u5F52\u5C5E\uFF1A", fields.costCenter] }), fields.amount === undefined ? null : (0, jsx_runtime_1.jsxs)("li", { children: ["\u91D1\u989D\uFF1A", fields.amount] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", onClick: props.onApply, children: props.canOpenEditor ? '打开修改并填入' : '采用并填入' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: props.onDismiss, children: "\u5FFD\u7565" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u91C7\u7528\u53EA\u6539\u672C\u5730\u8868\u5355\uFF1B\u63D0\u4EA4\u5BA1\u6279\u4ECD\u8981\u4F60\u81EA\u5DF1\u6309\u3002" })] })] }));
}
function WorkbenchPanel(props) {
    const state = useWorkbench();
    const { selection, tasks, status } = state;
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [historyOpen, setHistoryOpen] = (0, react_1.useState)(false);
    const [pendingAction, setPendingAction] = (0, react_1.useState)(null);
    const [comment, setComment] = (0, react_1.useState)('');
    const [confirmBusy, setConfirmBusy] = (0, react_1.useState)(false);
    const [confirmError, setConfirmError] = (0, react_1.useState)(null);
    const [pendingAbandon, setPendingAbandon] = (0, react_1.useState)(false);
    const [abandonReason, setAbandonReason] = (0, react_1.useState)('');
    const Provider = props.SessionProvider;
    const renderFactory = props.renderFactorySlot;
    const task = tasks.items.find((item) => item.taskId === selection.taskId);
    const detail = selection.detail;
    // 会话引用：跟随 store 里的 sessionId（换任务/换历史会话都只是换它）
    const session = (0, session_1.useSessionReference)(() => clientCtx, state.sessionId ?? state.pageSessionId, (0, react_1.useCallback)((message) => store_1.workbench.sessionFailed(message), []));
    // 开表单时如果还没有会话，就建一条「页面会话」：可以边聊边填，不绑定任何任务
    (0, react_1.useEffect)(() => {
        const ctx = clientCtx;
        if (ctx === null)
            return;
        if (state.editing === null)
            return;
        if (state.sessionId !== null || state.pageSessionId !== null)
            return;
        void ctx.sessions
            .create()
            .then((created) => store_1.workbench.setPageSession(String(created)))
            .catch(() => {
            // 建不出来就只是没有会话可用，不影响填表
        });
    }, [state.editing, state.sessionId, state.pageSessionId]);
    const startNewSession = (0, react_1.useCallback)(async () => {
        const ctx = clientCtx;
        const taskId = selection.taskId;
        if (!ctx || taskId === null || busy)
            return;
        setBusy(true);
        try {
            const created = await ctx.sessions.create();
            const sessionId = String(created);
            const response = await (0, api_1.bindSession)(taskId, sessionId);
            store_1.workbench.updateBinding(response.binding);
            store_1.workbench.showSession(sessionId);
            setHistoryOpen(false);
        }
        catch (error) {
            store_1.workbench.sessionFailed(`新建会话失败：${messageOf(error)}`);
        }
        finally {
            setBusy(false);
        }
    }, [busy, selection.taskId]);
    const actions = detail === undefined ? [] : (0, renderers_1.actionsOf)(detail.detail);
    /** 这条任务的申请对象能不能在工作台里改（草稿 / 驳回后修订）。 */
    const draftMode = actions.some((item) => item.action === 'revise') ? 'revise' : 'update';
    const editable = actions.some((item) => item.action === 'update' || item.action === 'revise');
    /** 审批类动作后端要求审批意见，界面先拦住，别让人点了才看到报错。 */
    const needsComment = pendingAction !== null && ['approve', 'reject', 'approveFiling', 'rejectFiling'].includes(pendingAction.action);
    /** 工作台里能直接落锤的动作（与 host 的 CONFIRM_ENDPOINTS 对齐）。 */
    const CONFIRMABLE_ACTIONS = ['approve', 'reject', 'approveFiling', 'rejectFiling', 'declare', 'submit'];
    /** 需要人填文字、且这段文字会进业务记录的动作（意见/说明）。 */
    const INPUT_ACTIONS = ['approve', 'reject', 'approveFiling', 'rejectFiling'];
    /** 会打开表单的动作。 */
    const FORM_ACTIONS = ['update', 'revise'];
    /** 就地处理、不弹确认框的动作。 */
    const INLINE_ACTIONS = ['abandon'];
    const isSupportedAction = (name) => CONFIRMABLE_ACTIONS.includes(name) || FORM_ACTIONS.includes(name) || INLINE_ACTIONS.includes(name);
    /** 这个动作能不能在工作台内落锤（与 host 的 CONFIRM_ENDPOINTS 对齐）。 */
    const canConfirmHere = pendingAction !== null
        && ['approve', 'reject', 'approveFiling', 'rejectFiling', 'declare', 'submit'].includes(pendingAction.action);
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
     * 两次调用是刻意的：第一次拿服务端摘要（不执行），第二次带确认凭据才执行。
     * 摘要是服务端**在那一刻**按对象事实生成的，界面不能改写——它保证「要执行什么被摊开」，
     * 而不是「按键的是人」（令牌持有者同样看得到凭据，见计划 §4 的诚实说明）。
     */
    const confirmFor = async (action, commentText) => {
        if (confirmBusy)
            return;
        setConfirmBusy(true);
        setConfirmError(null);
        try {
            await store_1.workbench.confirm(action, commentText === '' ? undefined : commentText, state.confirmation?.proposalId);
            // 只拿到待确认摘要时**不能**收起确认框：下一步要把摘要摆出来让人点「确认并执行」
            if (store_1.workbench.getState().confirmation === null) {
                setPendingAction(null);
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
        await confirmFor(pendingAction.action, comment.trim());
    };
    return ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-panel", "aria-label": "\u4E1A\u52A1\u5185\u5BB9", "data-task-id": selection.taskId ?? '', children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-panel-head", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-panel-title", children: title }), (0, jsx_runtime_1.jsx)("div", { className: "rmb-panel-sub", children: selection.phase === 'selecting'
                                    ? '正在读取任务详情与会话…'
                                    : selection.phase === 'error'
                                        ? '任务读取失败'
                                        : detail !== undefined
                                            ? `任务 ${detail.task.taskId}${detail.task.status ? ` · ${statusLabel(detail.task.status)}` : ''}`
                                            : '从左侧选择一个任务' })] }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", "aria-pressed": !state.chatCollapsed, onClick: () => store_1.workbench.toggleChat(), children: state.chatCollapsed ? '显示会话' : '收起会话' })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-panel-body", children: [(0, jsx_runtime_1.jsxs)("div", { className: "rmb-main-col", children: [(0, jsx_runtime_1.jsx)(StatusBanners, {}), selection.phase === 'error' ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u4EFB\u52A1\u8BFB\u53D6\u5931\u8D25" }), (0, jsx_runtime_1.jsx)("p", { children: selection.error }), (0, jsx_runtime_1.jsx)("p", { children: "\u8FD9\u4E0D\u4EE3\u8868\u4EFB\u52A1\u5DF2\u5B8C\u6210\uFF1B\u53EF\u80FD\u662F\u65E0\u6743\u9650\u3001\u5DF2\u7ED3\u675F\u6216\u540E\u7AEF\u4E0D\u53EF\u8FBE\u3002" })] })) : null, selection.phase === 'selecting' ? (0, jsx_runtime_1.jsx)("p", { className: "rmb-loading", children: "\u6B63\u5728\u8BFB\u53D6\u4EFB\u52A1\u8BE6\u60C5\u2026" }) : null, state.proposal === null ? null : ((0, jsx_runtime_1.jsx)(ProposalCard, { proposal: state.proposal, canOpenEditor: editable && state.editing === null, onApply: () => {
                                    if (!editable || state.editing !== null) {
                                        void store_1.workbench.acceptProposal();
                                        return;
                                    }
                                    const seed = state.proposal?.fields;
                                    void store_1.workbench
                                        .startEditApplication(draftMode, seed)
                                        .then(() => store_1.workbench.acceptProposal())
                                        .catch((error) => setConfirmError(String(error)));
                                }, onDismiss: () => void store_1.workbench.dismissProposal() })), state.editing === null || state.applicationOptions === null ? null : ((0, jsx_runtime_1.jsx)(application_form_1.ApplicationForm, { options: state.applicationOptions, initial: {
                                    ...(state.editing.mode === 'new'
                                        ? {}
                                        : {
                                            purpose: String(detail?.detail?.purpose ?? ''),
                                            costCenter: String(detail?.detail?.costCenter ?? ''),
                                            amount: String(detail?.detail?.amount ?? ''),
                                        }),
                                    ...(state.editorSeed ?? {}),
                                }, saveLabel: state.editing.mode === 'new' ? '保存草稿' : state.editing.mode === 'revise' ? '保存修订' : '保存修改', onSave: (material) => state.editing?.mode === 'new'
                                    ? store_1.workbench.saveNewApplication(material)
                                    : store_1.workbench.saveApplicationChanges(material, state.editing?.mode === 'revise' ? 'revise' : 'update'), onCancel: () => store_1.workbench.closeEditor() }, state.editorKey)), detail !== undefined ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: detail.task.taskName || `任务 ${detail.task.taskId}` }), (0, jsx_runtime_1.jsxs)("dl", { className: "rmb-kv", children: [(0, jsx_runtime_1.jsx)("dt", { children: "\u4EFB\u52A1\u7C7B\u578B" }), (0, jsx_runtime_1.jsx)("dd", { children: (0, store_1.taskTypeLabel)(detail.task.taskType) }), (0, jsx_runtime_1.jsx)("dt", { children: "\u6765\u6E90" }), (0, jsx_runtime_1.jsx)("dd", { children: sourceLabel(detail.task.sourceKind) }), (0, jsx_runtime_1.jsx)("dt", { children: "\u751F\u6210\u65F6\u95F4" }), (0, jsx_runtime_1.jsx)("dd", { children: clockOf(detail.task.since) })] }), (0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u4E8B\u5B9E\u8BFB\u53D6\u4E8E ", clockOf(detail.asOf), "\uFF1B\u529E\u7406\u524D\u4F1A\u91CD\u65B0\u6838\u5BF9\u3002"] })] }), detail.blockedReason ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u6682\u65F6\u65E0\u6CD5\u529E\u7406" }), (0, jsx_runtime_1.jsx)("p", { children: detail.blockedReason })] })) : null, (0, jsx_runtime_1.jsx)(renderers_1.DetailCard, { objectType: detail.objectType, facts: detail.detail, blockedReason: detail.blockedReason }), (0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: "\u529E\u7406" }), actions.length === 0 ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: (0, renderers_1.blockedReasonOf)(detail.detail) ?? '这条任务当前没有可办动作。' })) : pendingAction === null ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("div", { className: "rmb-action-row", children: actions.map((action) => ((0, jsx_runtime_1.jsx)("button", { type: "button", className: ['approve', 'approveFiling', 'submit'].includes(action.action) ? 'rmb-btn rmb-btn-primary' : 'rmb-btn', disabled: !isSupportedAction(action.action), title: isSupportedAction(action.action) ? undefined : '这个动作还没接入工作台，请到页面通道办理', onClick: () => {
                                                                if (!isSupportedAction(action.action))
                                                                    return;
                                                                if (action.action === 'update' || action.action === 'revise') {
                                                                    void store_1.workbench
                                                                        .startEditApplication(action.action === 'revise' ? 'revise' : 'update')
                                                                        .catch((error) => setConfirmError(String(error)));
                                                                    return;
                                                                }
                                                                if (action.action === 'abandon') {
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
                                                            }, children: action.label }, action.action))) }), (0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u786E\u8BA4\u7531\u4F60\u672C\u4EBA\u5B8C\u6210\uFF1A\u63D0\u4EA4\u524D host \u4F1A\u91CD\u65B0\u8BFB\u4E00\u6B21\u4EFB\u52A1\uFF0C\u6838\u5BF9\u52A8\u4F5C\u4E0E\u5BF9\u8C61\u518D\u843D\u9524\u3002" }), actions.some((action) => !isSupportedAction(action.action)) ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u7070\u6389\u7684\u52A8\u4F5C\u8FD8\u6CA1\u63A5\u5165\u5DE5\u4F5C\u53F0\uFF08\u5982\u62A5\u9500\u586B\u62A5\u7684\u9009\u7968/\u914D\u5BF9\uFF09\uFF0C\u8BF7\u7528\u9875\u9762\u901A\u9053\u5904\u7406\u3002" })) : null, pendingAbandon ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-confirm", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-confirm-title", children: "\u4F5C\u5E9F\u8FD9\u5F20\u7533\u8BF7\uFF08\u7559\u75D5\uFF0C\u4E0D\u53EF\u518D\u63D0\u4EA4\uFF09" }), (0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: "\u4F5C\u5E9F\u539F\u56E0\uFF08\u5FC5\u586B\uFF09" }), (0, jsx_runtime_1.jsx)("input", { className: "rmb-input", value: abandonReason, onChange: (event) => setAbandonReason(event.target.value) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: confirmBusy || abandonReason.trim() === '', onClick: () => {
                                                                            setConfirmBusy(true);
                                                                            setConfirmError(null);
                                                                            void store_1.workbench
                                                                                .abandon(abandonReason.trim())
                                                                                .then(() => setPendingAbandon(false))
                                                                                .catch((error) => setConfirmError(String(error)))
                                                                                .finally(() => setConfirmBusy(false));
                                                                        }, children: confirmBusy ? '提交中…' : '确认作废' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => setPendingAbandon(false), children: "\u53D6\u6D88" })] }), confirmError === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: confirmError })] })) : null] })) : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-confirm", children: [(0, jsx_runtime_1.jsxs)("p", { className: "rmb-confirm-title", children: ["\u786E\u8BA4\u300C", pendingAction.label, "\u300D\uFF1A", detail.task.taskName, detail.objectType ? ` · ${detail.objectType} #${detail.objectId ?? '?'}` : ''] }), state.confirmation === null ? ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [INPUT_ACTIONS.includes(pendingAction.action) ? ((0, jsx_runtime_1.jsxs)("label", { className: "rmb-field", children: [(0, jsx_runtime_1.jsx)("span", { children: commentLabel }), (0, jsx_runtime_1.jsx)("textarea", { className: "rmb-input", rows: 2, value: comment, onChange: (event) => setComment(event.target.value), placeholder: "\u4F8B\u5982\uFF1A\u540C\u610F\uFF0C\u6309\u7533\u8BF7\u91D1\u989D\u5BA1\u6279" })] })) : ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8FD9\u4E00\u6B65\u6CA1\u6709\u8981\u586B\u7684\u5185\u5BB9\uFF1B\u70B9\u4E0B\u9762\u7684\u6309\u94AE\u4F1A\u5148\u7ED9\u4F60\u770B\u670D\u52A1\u7AEF\u751F\u6210\u7684\u6458\u8981\u3002" })), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: confirmBusy || (needsComment && comment.trim() === ''), onClick: () => void runConfirm(), children: confirmBusy ? '提交中…' : `确认${pendingAction.label}` }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: confirmBusy, onClick: () => setPendingAction(null), children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6309\u670D\u52A1\u7AEF\u6B64\u523B\u7ED9\u7684\u52A8\u4F5C\u843D\u9524\uFF1B\u754C\u9762\u4E0A\u7684\u65E7\u5FEB\u7167\u4E0D\u53C2\u4E0E\u5224\u65AD\u3002" })] })] })) : ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-proposal", children: [(0, jsx_runtime_1.jsx)("p", { className: "rmb-proposal-title", children: "\u670D\u52A1\u7AEF\u751F\u6210\u7684\u786E\u8BA4\u6458\u8981\uFF08\u8FD8\u6CA1\u6267\u884C\uFF09" }), (0, jsx_runtime_1.jsx)("ul", { className: "rmb-proposal-fields", children: state.confirmation.items.map((item) => ((0, jsx_runtime_1.jsxs)("li", { children: [item.label, "\uFF1A", item.value] }, item.label))) }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-action-row", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn rmb-btn-primary", disabled: confirmBusy, onClick: () => void runConfirm(), children: confirmBusy ? '执行中…' : '确认并执行' }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", disabled: confirmBusy, onClick: () => store_1.workbench.closeConfirmation(), children: "\u53D6\u6D88" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-muted", children: "\u6458\u8981\u7531\u52A9\u624B\u901A\u9053\u751F\u6210\u3001\u754C\u9762\u4E0D\u6539\u5199\uFF1B\u786E\u8BA4\u51ED\u636E\u4E00\u6B21\u6027\u3001\u4E24\u5206\u949F\u6709\u6548\u3002" })] })] })), confirmError === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "rmb-error", children: confirmError }), selection.confirm ? ((0, jsx_runtime_1.jsxs)("p", { className: "rmb-muted", children: ["\u4E5F\u53EF\u4EE5", (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-link", onClick: () => window.open(selection.confirm?.url, '_blank', 'noopener,noreferrer'), children: "\u53BB\u9875\u9762\u901A\u9053" }), "\u529E\u7406\uFF08\u4E24\u4E2A\u5E94\u7528\u5404\u6709\u5165\u53E3\uFF0C\u672C\u5DE5\u4F5C\u53F0\u4E0D\u501F\u7528\u5B83\u7684\u767B\u5F55\u6001\uFF09\u3002"] })) : null] }))] })] })) : null, selection.phase === 'idle' ? ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-card", children: [(0, jsx_runtime_1.jsx)("h3", { children: state.menu === null || state.menu === 'overview' ? '工作概览' : title }), (0, jsx_runtime_1.jsx)("p", { children: "\u5DE6\u4FA7\u300C\u6211\u7684\u4EFB\u52A1\u300D\u5217\u51FA\u672C\u4EBA\u540D\u4E0B\u5728\u529E\u4EFB\u52A1\u3002\u9009\u4E2D\u4E00\u6761\u540E\uFF0C\u8FD9\u91CC\u663E\u793A\u4EFB\u52A1\u8BE6\u60C5\u4E0E\u5141\u8BB8\u52A8\u4F5C\uFF0C \u53F3\u4FA7\u662F\u4E0E\u8BE5\u4EFB\u52A1\u7ED1\u5B9A\u7684\u52A9\u624B\u4F1A\u8BDD\u3002" }), state.menu !== null && state.menu !== 'overview' ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u8BE5\u83DC\u5355\u7684\u4E1A\u52A1\u5217\u8868\u9875\u5C1A\u672A\u63A5\u5165\uFF08P3\uFF09\uFF1B\u5F53\u524D\u53EA\u7528\u4EFB\u52A1\u6E05\u5355\u4E0E\u4EFB\u52A1\u8BE6\u60C5\u3002" })) : null, status.phase === 'ready' && status.value?.token.expired === true ? ((0, jsx_runtime_1.jsx)("p", { className: "rmb-muted", children: "\u4EE4\u724C\u5DF2\u8FC7\u671F\uFF0C\u91CD\u65B0\u7B7E\u53D1\u5E76\u91CD\u542F\u540E\u518D\u8BD5\u3002" })) : null] })) : null] }), state.chatCollapsed ? null : ((0, jsx_runtime_1.jsxs)("section", { className: "rmb-chat-col", "aria-label": "\u5DE5\u4F5C\u52A9\u624B", children: [(0, jsx_runtime_1.jsxs)("header", { className: "rmb-chat-head", children: [(0, jsx_runtime_1.jsx)("h2", { children: "\u5DE5\u4F5C\u52A9\u624B" }), (0, jsx_runtime_1.jsx)("span", { className: "rmb-chat-mode", children: selection.phase === 'ready' && binding !== undefined
                                            ? binding.label
                                            : state.pageSessionId !== null
                                                ? '页面会话'
                                                : '未绑定任务' }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-chat-tools", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => setHistoryOpen((open) => !open), "aria-expanded": historyOpen, disabled: binding === undefined, children: "\u5386\u53F2" }), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "rmb-btn", onClick: () => void startNewSession(), disabled: busy || selection.taskId === null, children: "\u65B0\u4F1A\u8BDD" }), historyOpen && binding !== undefined ? ((0, jsx_runtime_1.jsx)("div", { className: "rmb-history", role: "menu", "aria-label": "\u672C\u4EFB\u52A1\u7684\u4F1A\u8BDD", children: sessions.map((item, index) => ((0, jsx_runtime_1.jsx)("button", { type: "button", role: "menuitem", className: "rmb-history-item", "aria-current": state.sessionId === item.sessionId ? 'true' : undefined, onClick: () => {
                                                        store_1.workbench.showSession(item.sessionId);
                                                        setHistoryOpen(false);
                                                    }, children: item.sessionId === binding.defaultSessionId
                                                        ? `${binding.label} · 默认`
                                                        : `新建会话 ${index} · ${timeOf(item.createdAt)}` }, item.sessionId))) })) : null] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "rmb-chat-body", children: [state.sessionError ? ((0, jsx_runtime_1.jsxs)("div", { className: "rmb-banner", "data-tone": "error", children: [(0, jsx_runtime_1.jsx)("strong", { children: "\u4F1A\u8BDD\u4E0D\u53EF\u7528" }), (0, jsx_runtime_1.jsx)("p", { children: state.sessionError })] })) : null, Provider !== undefined && renderFactory !== undefined && session !== null ? ((0, jsx_runtime_1.jsxs)(Provider, { session: session, children: [props.renderSlot?.('rmb.workbench.session', {}), renderFactory('conversation.content', {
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
		"renderers": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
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
const ARRANGEMENT_STATUS = {
    pending: '待办理',
    declared: '已声明',
    matched: '已匹配',
    settled: '已结清',
};
const APPLICATION_STATUS = {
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
const DIRECTION_LABELS = {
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
                    return raw === null ? null : DIRECTION_LABELS[raw] ?? raw;
                } },
            { label: '对手方账号', value: (f) => text(f.counterpartyAccount) },
            { label: '金额', value: money },
            { label: '匹配日', value: (f) => time(f, 'matchingDate') },
            { label: '状态', value: (f) => statusOf(f, 'status', ARRANGEMENT_STATUS) },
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
            { label: '状态', value: (f) => statusOf(f, 'status', APPLICATION_STATUS) },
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
            { label: '状态', value: (f) => statusOf(f, 'status', APPLICATION_STATUS) },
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
 * @param ctx resolve 到 client context 的函数（apply 期间才能拿到，故用 getter）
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
        const client = ctx();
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
		"store": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPPORTED_TASK_TYPES = exports.workbench = void 0;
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
    editing: null,
    applicationOptions: null,
    pageSessionId: null,
    proposal: null,
    editorSeed: null,
    editorKey: 0,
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
    }
    /**
     * 在工作台内确认一次落锤。
     *
     * 不做乐观更新：成功后就重新读（host 也会通过 SSE 推一条），失败原样抛出给界面显示。
     */
    async confirm(action, comment, confirmId) {
        const taskId = this.state.selection.taskId;
        if (taskId === null)
            throw new Error('没有选中的任务');
        let result;
        try {
            result = await (0, api_1.confirmTask)({ taskId, action, comment, confirmId });
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        if (result.needConfirmation === true) {
            // 还没落锤：把服务端生成的摘要交给界面，员工点头后再带 confirmId 调一次
            this.set({ confirmation: result.confirmation ?? null });
            return;
        }
        this.set({ confirmation: null });
        await this.refreshDetail();
        await this.refreshTasks();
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
                        fields: (event.fields ?? {}),
                    } });
                return;
            }
            if (event.kind === 'navigate') {
                // 会话驱动导航：只认当前这条会话的请求，别把别的任务的跳转执行到这张页面上
                const current = this.state.sessionId ?? this.state.pageSessionId;
                if (event.sessionId !== undefined && event.sessionId !== current)
                    return;
                void this.applyNavigation(event);
                return;
            }
            if (event.kind === 'task-changed')
                return;
            const current = this.state.selection.taskId;
            this.set({ refreshedAt: event.at });
            if (typeof event.taskId === 'number' && event.taskId === current) {
                void this.refreshDetail();
            }
            void this.refreshTasks();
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
            void this.refreshTasks();
            if (this.state.selection.taskId !== null)
                void this.refreshDetail();
        };
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
    }
    /**
     * 打开「新建备用金申请」表单。
     *
     * 不需要额外登录：工作台的身份就是实例的助手令牌，建草稿只用 propose 能力。
     */
    async startNewApplication() {
        await this.ensureOptions();
        this.set({ editing: { mode: 'new', applicationId: null } });
    }
    /**
     * 打开「改草稿 / 驳回后修订」表单。
     * @param mode update | revise
     * @param seed 助手提案里带来的初值（可选）
     */
    async startEditApplication(mode, seed) {
        const applicationId = this.state.selection.detail?.objectId ?? null;
        if (applicationId === null)
            throw new Error('这条任务没有可编辑的申请对象');
        await this.ensureOptions();
        this.set({
            editing: { mode, applicationId },
            editorSeed: seed ?? null,
            editorKey: this.state.editorKey + 1,
        });
    }
    closeEditor() {
        this.set({ editing: null, editorSeed: null });
    }
    /** 表单前置事实：读一次就缓存；失败原样抛给界面。 */
    async ensureOptions() {
        if (this.state.applicationOptions !== null)
            return this.state.applicationOptions;
        const options = await (0, api_1.fetchApplicationOptions)();
        this.set({ applicationOptions: options });
        return options;
    }
    /** 保存新建的草稿，然后刷新清单（新的 advanceDraft 任务会出现）。 */
    async saveNewApplication(material) {
        try {
            await (0, api_1.createApplication)(material);
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        this.set({ editing: null });
        await this.refreshTasks();
    }
    /** 保存对既有草稿的修改/修订。 */
    async saveApplicationChanges(material, mode) {
        const applicationId = this.state.editing?.applicationId ?? null;
        if (applicationId === null)
            throw new Error('没有正在编辑的申请');
        try {
            await (0, api_1.saveApplication)(applicationId, material, mode);
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        this.set({ editing: null });
        await this.refreshTasks();
        await this.refreshDetail();
    }
    /** 作废草稿（V2）：必须写原因。 */
    async abandon(reason) {
        const applicationId = this.state.selection.detail?.objectId ?? null;
        if (applicationId === null)
            throw new Error('这条任务没有可作废的申请对象');
        try {
            await (0, api_1.abandonApplication)(applicationId, reason);
        }
        catch (error) {
            throw new Error(messageOf(error));
        }
        await this.refreshTasks();
        await this.refreshDetail();
    }
    /**
     * 执行一次会话驱动的导航。
     *
     * 三条去处：开新建表单、开（当前或指定）草稿的修改表单、选中某条任务。
     * 带 form 就预填——和「打开修改」是同一张表单，之后可改可存。
     */
    async applyNavigation(event) {
        const form = event.form ?? null;
        try {
            if (event.target === 'open-task' && typeof event.taskId === 'number') {
                await this.select(event.taskId);
                return;
            }
            if (event.target === 'new-application') {
                await this.startNewApplication();
                if (form !== null)
                    this.set({ editorSeed: form, editorKey: this.state.editorKey + 1 });
                return;
            }
            if (event.target === 'edit-application') {
                // 指定了 taskId 就先切过去；否则用当前选中的草稿
                if (typeof event.taskId === 'number' && event.taskId !== this.state.selection.taskId) {
                    await this.select(event.taskId);
                }
                const current = this.state.selection.detail;
                const available = current === undefined ? [] : (0, renderers_1.actionsOf)(current.detail);
                const mode = available.some((item) => item.action === 'revise') ? 'revise' : 'update';
                if (!available.some((item) => item.action === 'update' || item.action === 'revise')) {
                    this.sessionFailed('当前选中的任务不是可编辑的草稿，没法打开修改表单');
                    return;
                }
                await this.startEditApplication(mode, form ?? undefined);
            }
        }
        catch (error) {
            this.sessionFailed(messageOf(error));
        }
    }
    /** 页面会话：开表单时创建一条不绑定任务的会话，用完留着（切回来还能接着聊）。 */
    setPageSession(sessionId) {
        this.set({ pageSessionId: sessionId });
    }
    /**
     * 采用提案：填表在浏览器本地完成，这里只通知 host 收卡片。
     * 表单已经开着就按 seed 重建；没开就由界面先开表单（见面板的「打开修改并填入」）。
     */
    async acceptProposal() {
        const proposal = this.state.proposal;
        if (proposal === null)
            return;
        this.set({
            proposal: null,
            editorSeed: proposal.fields,
            editorKey: this.state.editorKey + 1,
        });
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
        this.set({ status: { ...this.state.status, phase: 'loading' } });
        try {
            const value = await (0, api_1.fetchStatus)();
            this.set({ status: { phase: 'ready', value } });
        }
        catch (error) {
            this.set({ status: { phase: 'error', error: messageOf(error) } });
        }
    }
    async refreshTasks() {
        this.set({ tasks: { ...this.state.tasks, phase: 'loading', error: undefined } });
        try {
            const response = await (0, api_1.fetchTasks)();
            this.set({ tasks: { phase: 'ready', items: response.items, asOf: response.asOf } });
            // 清单刷新后，选中项若已不在清单里就退回未选中——不凭旧详情假装任务还在
            const selected = this.state.selection.taskId;
            if (selected !== null && !response.items.some((item) => item.taskId === selected)) {
                this.set({ selection: { phase: 'idle', taskId: null }, sessionId: null });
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
        this.set({
            menu: null,
            selection: { phase: 'selecting', taskId },
            sessionError: null,
        });
        try {
            const response = await (0, api_1.selectTask)(taskId);
            if (seq !== this.seq)
                return;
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
        }
        catch (error) {
            if (seq !== this.seq)
                return;
            this.set({ selection: { phase: 'error', taskId, error: messageOf(error) }, sessionId: null });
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
     * 切业务菜单：清掉当前任务选择。
     *
     * 理由：菜单是「页面」，任务是「上下文」。页面会话还没实现（P4/V10），
     * 如果留着任务会话而页面换成了菜单，右侧就成了隐藏的上一任务上下文——
     * 宁可把选择清掉并显示「请选择任务」，也不让会话在页面背后继续代表某个任务。
     */
    setMenu(menu) {
        this.seq += 1;
        this.set({
            menu,
            selection: { phase: 'idle', taskId: null },
            sessionId: null,
            sessionError: null,
        });
    }
}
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
