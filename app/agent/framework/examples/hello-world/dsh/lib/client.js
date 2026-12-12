// 由 scripts/build-client.mjs 生成，勿手改；源码在 src/client/。
window.__ModuleLoader__.load({
	id: "dsh-hello-world-agentic-ui",
	factory: (require) => {
		var __modules = {
		"index": function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inject = exports.name = void 0;
exports.apply = apply;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * Hello World 工作台的 client 半面：接管 DSH 主面板，**左边 workspace，右边原生会话**。
 *
 * 与 `ui-dsh/`（独立壳）的分工：
 * - 独立壳证明「会话能打开界面」；这里再往前走一步，把 workspace 与会话放进同一页。
 * - 两边读的是同一份登记与同一个 `/agentic` 通道；差别只在宿主给的布局能力。
 *
 * 布局来自 `ctx.layout` 与 `main` 插槽：注册一个自有 main 面板并选中它，
 * 面板内部左栏自绘 workspace，右栏把 DSH 原生会话（SessionProvider + conversation.content）
 * 嵌进来 —— 与 `app/agent/dsh` 的工作台同形，只是这里是示例。
 *
 * 演示会话：DSH 不向外暴露「当前选中会话」，所以这里自己确保一条——
 * `sessionStorage` 记住 id，刷新复用；打不开就新建一条，不让右栏空着。
 *
 * 本文件只依赖平台模块表里的 react；所有 `@deepseek-ai/*` 都是 `import type`，
 * 编译期擦除，运行时不需要它们出现在模块表里。
 */
const react_1 = require("react");
const session_1 = require("./session");
exports.name = 'hello-workspace';
exports.inject = ['slots', 'layout', 'sessions'];
/** 自有主面板的身份；`ctx.layout.selectPanel` 用它把中央区换成这个面板。 */
const PANEL_ID = 'hello-workspace';
const API = '/agentic';
/** 演示会话 id 的暂存键：刷新复用，不让每次打开都新建一条。 */
const SESSION_KEY = 'hello-workspace.session';
const CSS_TAG = 'dsh-hello-workspace';
/** apply 期间挂上的实例，供面板取用（单页单实例）。 */
let clientCtx = null;
const STYLES = `
.hw-frame { display: flex; height: 100%; min-height: 0; background: #f7f8f9; color: #1b232c; font: 13px/1.6 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
.hw-left { width: 360px; flex: 0 0 auto; display: flex; flex-direction: column; gap: 12px; padding: 16px; overflow: auto; border-right: 1px solid #e3e7ec; background: #fbfcfd; }
.hw-brand { display: flex; flex-direction: column; gap: 2px; }
.hw-brand strong { font-size: 14px; }
.hw-brand span { font-size: 11px; color: #6b7684; }
.hw-card { display: flex; flex-direction: column; gap: 6px; padding: 18px 16px; border: 1px solid #bfe3d2; border-radius: 10px; background: #fafdfb; }
.hw-card.idle { border-style: dashed; border-color: #e3e7ec; background: #fff; }
.hw-card strong { font-size: 22px; line-height: 1.3; letter-spacing: -0.5px; }
.hw-card.idle strong { font-size: 13px; font-weight: 500; color: #6b7684; letter-spacing: 0; }
.hw-card span { font-size: 11px; color: #6b7684; }
.hw-hint { margin: 0; font-size: 11px; line-height: 1.7; color: #6b7684; }
.hw-log { margin: 0; padding: 0 0 0 16px; font-size: 11px; line-height: 1.8; color: #6b7684; }
.hw-error { margin: 0; font-size: 11px; color: #b3261e; }
.hw-right { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: #fff; }
.hw-right > * { min-height: 0; }
.hw-wait { margin: auto; font-size: 12px; color: #6b7684; }
@media (max-width: 1180px) { .hw-left { width: 300px; } }
`;
/**
 * 工作台面板：左 workspace、右原生会话。
 * @param props 框架注入的会话座位与工厂渲染能力
 */
function WorkspacePanel(props) {
    const [handshake, setHandshake] = (0, react_1.useState)(null);
    const [sessionId, setSessionId] = (0, react_1.useState)(null);
    const [sessionNote, setSessionNote] = (0, react_1.useState)(null);
    const [greeting, setGreeting] = (0, react_1.useState)(null);
    const [log, setLog] = (0, react_1.useState)([]);
    /** 演示会话失效只重试一次：避免「打不开 → 新建 → 又打不开」无限循环。 */
    const retried = (0, react_1.useRef)(false);
    const addLog = (0, react_1.useCallback)((line) => {
        setLog((previous) => [line, ...previous].slice(0, 6));
    }, []);
    const noteSession = (0, react_1.useCallback)((message) => setSessionNote(message), []);
    const reference = (0, session_1.useSessionReference)(clientCtx, sessionId, noteSession);
    // 1. 握手，并确保有一条可用的演示会话（刷新复用，失效重建）
    (0, react_1.useEffect)(() => {
        let cancelled = false;
        void (async () => {
            try {
                const response = await fetch(`${API}/status`, { credentials: 'same-origin' });
                /** @type {any} */
                const status = await response.json().catch(() => null);
                if (cancelled)
                    return;
                const next = {
                    ok: status?.ok === true,
                    version: typeof status?.protocolVersion === 'number' ? status.protocolVersion : null,
                    namespace: typeof status?.namespace === 'string' ? status.namespace : null,
                    surfaces: typeof status?.surfaceCount === 'number' ? status.surfaceCount : 0,
                    workspace: typeof status?.workspace?.path === 'string' ? status.workspace.path : null,
                };
                setHandshake(next);
                if (!next.ok) {
                    addLog('握手失败：/agentic 没挂上，或这一页没通过栅栏');
                    return;
                }
                addLog(`握手成功：协议 v${next.version} · ${next.namespace} · ${next.surfaces} 个面`);
                const stored = window.sessionStorage.getItem(SESSION_KEY);
                if (stored !== null) {
                    setSessionId(stored);
                    addLog(`复用演示会话 ${short(stored)}`);
                    return;
                }
                addLog('准备演示会话：等 host 的会话服务就绪');
                const created = await createSession(next.workspace);
                if (cancelled)
                    return;
                setSessionId(created);
                addLog(`新建演示会话 ${short(created)}`);
            }
            catch (error) {
                if (!cancelled)
                    addLog(`握手中断：${messageOf(error)}`);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [addLog]);
    // 2. 记下的会话打不开（例如 DSH 重启后 id 失效）：清掉暂存，重建一条
    (0, react_1.useEffect)(() => {
        if (sessionId === null || reference !== null || sessionNote === null || retried.current)
            return;
        retried.current = true;
        window.sessionStorage.removeItem(SESSION_KEY);
        void (async () => {
            try {
                const created = await createSession(handshake?.workspace ?? null);
                setSessionNote(null);
                setSessionId(created);
                addLog(`原会话打不开，已新建 ${short(created)}`);
            }
            catch (error) {
                setSessionNote(`新建会话失败：${messageOf(error)}`);
            }
        })();
    }, [sessionId, reference, sessionNote, handshake, addLog]);
    // 3. 订阅事件流：navigate 到了就画出来并回执
    (0, react_1.useEffect)(() => {
        const source = new EventSource(`${API}/events`);
        source.onopen = () => addLog('事件流已连（SSE）');
        source.onmessage = (message) => {
            /** @type {any} */
            let event;
            try {
                event = JSON.parse(message.data);
            }
            catch {
                return;
            }
            if (event?.kind !== 'navigate')
                return;
            const params = event.target?.params ?? {};
            const next = {
                surface: String(event.surface ?? ''),
                message: String(params.message ?? '（这一面没有带内容）'),
                opens: typeof params.opens === 'number' ? params.opens : null,
                session: String(event.sessionId ?? ''),
                at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
            };
            setGreeting(next);
            addLog(`navigate ${next.surface} ← ${short(next.session)} → ${next.message}`);
            void acknowledge(String(event.commandId ?? ''));
        };
        source.onerror = () => addLog('事件流断开，浏览器会自动重连');
        return () => source.close();
    }, [addLog]);
    const Provider = props.SessionProvider;
    const renderFactory = props.renderFactorySlot;
    const sessionReady = Provider !== undefined && renderFactory !== undefined && reference !== null;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "hw-frame", children: [(0, jsx_runtime_1.jsxs)("section", { className: "hw-left", children: [(0, jsx_runtime_1.jsxs)("header", { className: "hw-brand", children: [(0, jsx_runtime_1.jsx)("strong", { children: "Hello Workspace" }), (0, jsx_runtime_1.jsx)("span", { children: handshake === null
                                    ? '握手…'
                                    : handshake.ok
                                        ? `协议 v${handshake.version} · ${handshake.namespace} · ${handshake.surfaces} 个面`
                                        : '握手失败' })] }), (0, jsx_runtime_1.jsxs)("div", { className: greeting === null ? 'hw-card idle' : 'hw-card', children: [(0, jsx_runtime_1.jsx)("strong", { children: greeting === null ? '等助手把界面转过来' : greeting.message }), (0, jsx_runtime_1.jsx)("span", { children: greeting === null
                                    ? '在右侧会话里说一句「跟张三打个招呼」'
                                    : `${greeting.surface} · 会话 ${short(greeting.session)} · ${greeting.opens === null ? '—' : `第 ${greeting.opens} 次打开`} · ${greeting.at}` })] }), (0, jsx_runtime_1.jsx)("p", { className: "hw-hint", children: "\u5DE6\u8FB9\u662F workspace\uFF0C\u53F3\u8FB9\u662F DSH \u539F\u751F\u4F1A\u8BDD\u3002\u95EE\u5019\u8BED\u4E0D\u662F\u58F3\u91CC\u5199\u6B7B\u7684\uFF1A\u6A21\u578B\u628A\u59D3\u540D\u653E\u8FDB\u5DE5\u5177\u53C2\u6570\uFF0C host \u6309\u767B\u8BB0\u6821\u9A8C\u540E\u968F navigate \u4E8B\u4EF6\u9001\u5230\u8FD9\u91CC\u3002" }), (0, jsx_runtime_1.jsx)("ul", { className: "hw-log", children: log.map((line, index) => ((0, jsx_runtime_1.jsx)("li", { children: line }, `${index}`))) }), sessionNote === null ? null : (0, jsx_runtime_1.jsx)("p", { className: "hw-error", children: sessionNote })] }), (0, jsx_runtime_1.jsx)("section", { className: "hw-right", children: sessionReady ? ((0, jsx_runtime_1.jsxs)(Provider, { session: reference, children: [props.renderSlot?.('hello.workspace.session', {}), renderFactory('conversation.content', { variant: 'embedded', phase: 'active', hero: false })] })) : ((0, jsx_runtime_1.jsx)("p", { className: "hw-wait", children: sessionNote ?? '正在准备会话…' })) })] }));
}
/** 新建会话的重试间隔（毫秒）：总等待约 4.6 秒，覆盖 host 服务激活窗口。 */
const CREATE_DELAYS = [0, 150, 300, 600, 1200, 2400];
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
/**
 * 确保存在一条演示会话：优先复用 sessionStorage 里的 id，没有就新建。
 *
 * host 刚启动时 `session/create` 可能还报 `service-unavailable`
 * （typert gateway 里 sessionController 尚未激活），所以这里按退避重试：
 * 首屏宁可多等一会儿，也不要直接空着右栏。
 *
 * @param workspace 会话工作目录（取自带话里的 workspace.path）；null 表示交给 host 默认
 * @returns 会话 id
 */
async function createSession(workspace) {
    const client = clientCtx;
    if (client === null)
        throw new Error('client context 还没就位');
    let lastError = null;
    for (const delay of CREATE_DELAYS) {
        if (delay > 0)
            await sleep(delay);
        try {
            const created = workspace === null ? await client.sessions.create() : await client.sessions.create({ cwd: workspace });
            window.sessionStorage.setItem(SESSION_KEY, created);
            return created;
        }
        catch (error) {
            lastError = error;
        }
    }
    throw lastError ?? new Error('session create failed');
}
/** 回执：告诉框架「这个面真的到了人眼前」。失败不影响画面，下一次打开是新指令。 */
async function acknowledge(commandId) {
    if (commandId === '')
        return;
    try {
        await fetch(`${API}/navigate/ack`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ commandId, status: 'applied' }),
        });
    }
    catch {
        // 回执失败不改变本地画面；框架侧下一次打开会生成新的 commandId
    }
}
/** 会话 id 太长：只显示尾段，便于在日志里对上。 */
function short(id) {
    return id.length <= 10 ? id : `…${id.slice(-8)}`;
}
function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}
/**
 * client 半面入口：注入样式、注册主面板并选中它。
 * @param ctx client context
 */
function apply(ctx) {
    clientCtx = ctx;
    ctx.effect(() => {
        if (document.querySelector(`style[data-plugin-css="${CSS_TAG}"]`))
            return () => { };
        const tag = document.createElement('style');
        tag.dataset.plugin = 'dsh-hello-world-agentic-ui';
        tag.dataset.pluginCss = CSS_TAG;
        tag.textContent = STYLES;
        document.head.appendChild(tag);
        return () => tag.remove();
    }, 'hello-workspace: styles');
    ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        children: { 'hello.workspace.session': { kind: 'single', scope: 'session' } },
    }, WorkspacePanel));
    // 打开页面就进这个面板：左侧 workspace 与右侧会话同屏，不先显示 DSH 默认会话页
    ctx.effect(() => {
        ctx.layout.selectPanel(PANEL_ID);
        return () => {
            ctx.layout.selectPanel(null);
            clientCtx = null;
        };
    }, 'hello-workspace: select panel');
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
 * 与 app/agent/dsh/src/client/session.ts 同一套时序（示例复用同一份经验）：
 * - 换会话时把上一代引用先「退下来」，等新的一代提交之后的那次 effect 再释放；
 *   先 release 会让还挂在树上的旧 Provider 子树读到已释放的引用并抛错。
 * - 卸载时延迟一拍释放，避开 StrictMode 的重挂载窗口。
 */
const react_1 = require("react");
/** 本插件的引用来源；与 DSH 自带来源区分，便于排查引用泄漏。 */
exports.REFERENCE_SOURCE = 'helloWorkspace';
/**
 * 跟随会话 id 维护一个活引用。
 * @param ctx client context（apply 期间就位，之后同一对象不变，按值比较即可）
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
