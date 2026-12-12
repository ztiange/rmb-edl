# @rmb/agentic-ui —— Agentic UI 框架契约

零运行时依赖的 `.mjs` + JSDoc 包（`node --test` 即可验证）。它是 **契约，不是某个业务的实现**：
框架不知道任何业务概念，领域只通过「界面登记 + 领域适配器」接入，宿主只通过「宿主端口」接入。

本文是端口与线形状的唯一权威，与 `src/` 同源；改契约即改这里与 `src/`，并同步契约测试。
框架总览与 RMB 现状差距见 [design/agentic-ui/README.md](../../../design/agentic-ui/README.md)。

## 1. 分层与依赖

依赖只向下，四层：

| 层 | 文件 | 职责 |
|---|---|---|
| 线协议 | `src/protocol.mjs` | 路由表、事件名、错误码、`PROTOCOL_VERSION`、保留能力 |
| 登记与草稿 | `src/registry.mjs`、`src/draft.mjs` | 登记校验与派生（工具名 / 入参 schema / 描述 / 提示段）、草稿与材料的清洗 |
| 端口 | `src/ports.mjs` | 两侧接缝：`HostPort`（对运行时）与 `DomainAdapter`（对业务域），装配期校验形状 |
| 协调 | `src/host.mjs` | 装配三者，产出工具面、提示段、路由 handler；绑定、导航、提案、确认两段式 |
| 检查 | `src/invariants.mjs` | 把契约变成可执行断言（11 条），领域接入时自检 |

对外入口 `src/index.mjs`（`@rmb/agentic-ui`）；测试宿主 `src/testing/host.mjs`（`@rmb/agentic-ui/testing`）。

## 2. 界面登记（唯一来源）

模型工具名、工具入参 schema、工具描述、host 侧校验、提示段**全部从登记派生**，不手写第二套。
登记写错在**装配期**就抛错（`bad-registry`），不等运行期。

```js
/** @typedef {'string'|'integer'|'boolean'|'array'|'object'} FieldType
 * @typedef {{
 *   name: string, type: FieldType, description: string,
 *   required?: boolean,          // 只在整单语义（whole）下强制
 *   enum?: (string|number)[],    // string / integer
 *   maxLength?: number, pattern?: string,   // 仅 string
 *   items?: FieldSpec,           // 仅 array
 *   fields?: FieldSpec[],        // 仅 object，同样按白名单清洗
 * }} FieldSpec
 *
 * @typedef {{
 *   id: string,          // 小写字母开头，点/下划线/连字符分段，如 'ticket.triage'
 *   title: string, intent: string,     // intent 是给模型看的
 *   kind: 'form'|'view'|'panel'|'editor',
 *   scope: 'task'|'page'|'object',    // 导航作用域
 *   appliesTo?: { objectTypes?: string[], taskTypes?: string[] },
 *   params: FieldSpec[],              // 导航参数声明
 *   draft: null | { fields: FieldSpec[], required?: string[] },  // null = 只导航
 *   lands: string,                    // 由谁按什么才落锤；描述与提示段都取它
 * }} Surface */
```

硬规矩（写进派生出的描述里）：

1. **打开（不带 `draft`）只做导航**，零业务写。
2. **草稿（`draft`）只进界面本地状态**，零业务写；落锤永远由人按。
3. `lands` 必须写清由人按什么落锤；模型说「确认」不等于人按了提交。
4. **标识一律不透明字符串**：任务 id、对象 id、参数与草稿里的 id 列表都是 `string`，契约不假设主键形态。

派生函数（纯函数、无 I/O）：`validateRegistry(surfaces, prefix)`、`validateFieldList`、`validateFieldSpec`、
`surfaceOf(surfaces, id)`（没登记即 `unknown-surface`）、`toolNameOf(surface, prefix)` → `<prefix>_ui_<id>`（点与连字符转下划线）、
`jsonSchemaOf(field)`、`parametersOf(surface)`（`additionalProperties: false`；`draft` 的 schema 不设 required）、
`describeSurface(surface)`、`uiToolSpecs(surfaces, prefix)`、`surfacePromptSection(surfaces, prefix)`。

## 3. 草稿与材料的两种清洗语义

| 语义 | 用途 | 对「不合法」的处理 |
|---|---|---|
| `partial` | 提案、导航预填 | 只保留声明过的键；空白项不出现；`maxLength` 截断；格式不合法**丢弃该项**，不拒绝整体 |
| `whole` | 整单落锤材料 | 必填缺一不可；格式不合法直接 `400 bad-material` |

`cleanDraft(fields, raw, mode, { required })`：`partial` 下 `options.required`（即登记的 `draft.required`）缺一即 `400 bad-draft`。
声明外的键一律丢弃 —— 模型与浏览器都不能替某个类型发明字段。跨字段规则由领域在 `validateDraft` / `execute` 里判，框架不懂。

## 4. 领域适配器（`DomainAdapter`）

框架对业务域的全部要求。装配期由 `validateDomainAdapter` 校验，缺端口立刻 `500 bad-port`。

```js
{ namespace,                                   // 绑定键与工具前缀的命名空间
  identity(): Promise<{ accountId, displayName? }>,   // 拿不到就如实失败
  tasks: { list(): Promise<TaskRef[]>, detail(taskId): Promise<TaskDetail> },
  fingerprintOf(task: TaskRef): string,        // 哪些字段构成任务身份是领域判断
  resolveTarget(ctx): Promise<NavigateTarget>, // 导航目标解析；框架不内置 target 枚举
  validateDraft?(ctx): Promise<Record<string, unknown>>,  // 跨字段校验；返回值再过一遍白名单
  execute(ctx): Promise<ExecuteResult>,        // 落锤；两段式确认由领域实现
  renderContext?({ binding, snapshot }): string,          // 任务上下文段；缺省由框架渲染通用段
  readTools?: ReadTool[] }                     // 只读事实工具；框架没有注册写工具的入口
```

- `TaskRef = { id, type, title, status, since, target?: { type, id } }`；
  `TaskDetail = { task, target, actions: [{ action, label?, requiresConfirmation? }], blockedReason, facts, asOf }`。
- **可办动作由后端裁决**：`actions` 来自 `tasks.detail`，框架与模型都不从状态推断；`blockedReason` 非空即拒绝落锤。
- `NavigateTarget = { kind: 'task'|'page'|'object', taskId?, objectType?, objectId?, view?, params? }`：
  `view` 与 `params` 框架不解释。`scope: 'task'` 的面，领域解析出的目标必须落回会话绑定的任务，否则 `409 task-not-bound`。
- `ExecuteResult = { ok: true, data } | { ok: false, needConfirmation: true, confirmation }`，
  `confirmation = { summary, credential, expiresAt? }`。**摘要内容由业务后端生成**；框架只做三件事：
  摘掉 `credential`、换成一次性句柄、重试时把真凭据注回 `execute`。
- `execute` 的 `ctx.idempotencyKey` 本期恒为 `undefined`（保留能力，见 §7）。

## 5. 宿主端口（`HostPort`）

框架对运行时的全部要求；DSH 只是其中一个实现，换宿主只需实现这组端口。

```js
{ session: { create({ title, workspace }): Promise<string>, currentOf(exec): string|null },
  tools:   { register(spec), restrict(allow: string[]) },       // restrict 收窄模型可见的工具面
  prompt:  { register({ name, order, text(context) }) },          // text 同步渲染
  http:    { route(prefix, handler): () => void, fence(req, res): boolean },
  store:   { open({ name, version }): Promise<KV> },              // KV: get/put/entries/size/close
  subprocess?: { run(argv): Promise<{ code, stdout, stderr }> } }
```

绑定存储、确认凭据仓、提案表、导航命令表都建在 `store` 之上，不直接依赖任何宿主的存储域。
`fence` 返回 `true` 表示这次请求已被宿主拒绝，框架不再处理。
**`http.route` 必须把原始的 `req` / `res` 交给 handler**：框架自己读请求体（限 64 KB）、自己写 SSE 帧与心跳，
只给解析后的 body 是不够的。`prompt.register` 的 `text(context)` 是**同步**契约（框架用「最近一次可信身份」规避异步）。
端口粒度按 DSH 现有能力反推；写 DSH 适配器时不够用就改契约并同步契约测试。

## 6. 装配与 host 面

```js
const host = createAgenticHost({ registry, adapter, host: hostPort, workspace,
  prefix = '/agentic', toolPrefix = adapter.namespace, now?, logger?, onEvent? })
await host.ready
const dispose = host.mount()   // 注册工具 + restrict + prompt 段 + 路由；返回卸载函数
```

返回面：`ready` / `handler` / `mount` / `routes` / `surfaces` / `namespace` / `toolPrefix` / `toolSpecs` / `promptSections` /
`executeTool` / `openSurface` / `proposeSurface` / `settleProposal` / `ackNavigation` / `confirm` / `taskSectionOf` /
`lookupSession` / `bindingCount` / `pendingConfirmations`。

- **工具面**恰好两类：领域只读工具 + 登记派生的界面工具。`mount()` 之后 `tools.restrict` 收窄到这一份，框架没有注册写工具的入口。
- **工具返回值**：`{ status: 'ok', data }` / `{ status: 'error', code, message, data }` / 无会话身份时 `{ status: 'unavailable', message }`。
- **提示段**：`${toolPrefix}:surfaces`（order 9000，从登记派生）与 `${toolPrefix}:task-context`（order 9100，同步；未绑定会话返回空串）。
- **绑定**：按 `namespace\0accountId\0taskId` 分键，存 `<namespace>_binding`（version 1）。
  一个任务收敛到一条绑定、一个默认会话；指纹不符或工作区变化即重建会话（`attach` 则 `409 binding-stale`）。
  同一任务最多 100 条会话（`409 too-many-sessions`）；会话已属别的任务即 `409 session-bound-elsewhere`；工作区未配置 `503 workspace-not-configured`。
- **按会话反查必须带身份范围**：`lookupSession(sessionId, { accountId, namespace })`，缺范围一律不返回结果（fail closed）。
  回给浏览器的绑定只带 `taskId / label / fingerprint / defaultSessionId / sessions / createdAt / updatedAt`，不带身份字段。

### 确认两段式

首次落锤 → 领域回 `needConfirmation` + 摘要 + 后端凭据 → 框架摘掉凭据，换成一次性句柄 `cfh_…`
（12 字节 base64url，TTL 120s 且不超过领域给的 `expiresAt`，绑定 `sessionId + action + targetKey`）→ 浏览器带句柄重试 →
`takeCredential` 换回真凭据并**取出即作废**（错配、过期、已用都是 `409 confirmation-invalid`，错配也不留着重试）。
真凭据只留 host 内存，响应体与事件里不出现。

## 7. 线协议 v1

`PROTOCOL_VERSION = 1`。请求头 `x-agentic-protocol` 与本 host 不一致即 `409 protocol-mismatch`（缺头不拒）；不做「能跑就先跑」的降级。
框架只认 prefix 下**一层或两层**路径，更多层按未知路径拒绝。请求体上限 64 KB，超限 `413 bad-request`。
错误响应统一 `{ ok: false, code, message, data }`；未知路径的 `data.routes` 带回本协议认的路径。

| 方法 | 路径（相对 prefix） | 入参 | 响应 |
|---|---|---|---|
| GET | `/status` | — | `ok, protocolVersion, namespace, toolPrefix, surfaceCount, ready, error, workspace, identity`（后端不可达也能握手，身份如实为 null） |
| GET | `/surfaces` | — | `{ ok, surfaces }`（登记的公开投影） |
| GET | `/tasks` | — | `{ ok, items: TaskRef[] }` |
| GET | `/tasks/<id>` | — | `{ ok, detail }` |
| POST | `/select` | `{ taskId }` | `{ ok, detail, binding, sessionId, created }`（收敛/新建绑定） |
| POST | `/bind` | `{ taskId, sessionId }` | `{ ok, binding, added }`（把已有会话挂到任务下） |
| GET | `/bindings` | — | `{ ok, items }`（只回当前身份 + 本命名空间） |
| GET | `/events` | — | SSE：`data: {…}\n\n`，25s 心跳 `: ping` |
| POST | `/navigate/ack` | `{ commandId, status }` | `{ ok, commandId, status, surface, target }` |
| POST | `/proposals/settle` | `{ sessionId, proposalId, outcome }` | `{ ok }`；`outcome ∈ accepted / dismissed`，只记账不写业务 |
| POST | `/confirm` | `{ sessionId, taskId, action, input?, confirmationId? }` | `{ ok, needConfirmation, confirmation }` 或 `{ ok, action, target, data }` |

**业务读写路由不进框架路由表** —— `/applications`、`/invoices` 之类由领域自己注册。

事件（`kind`）：`navigate { sessionId, surface, target, commandId }`、`proposal { sessionId, surface, proposalId, payload }`、
`proposal-settled { sessionId, proposalId, outcome }`、`task-changed { sessionId, taskId, action, objectType, objectId }`；每条带 `at`。
导航回执状态：`applied | inactive | unavailable | conflict`；同一 `commandId` 重复回执只更新原命令，不再推事件；未知 `commandId` → `400 bad-command-id`。
每条会话最多一张待采用提案。

错误码（`CODES`，领域可自有一份但不得重名）：`protocol-mismatch`、`unknown-surface`、`surface-not-applicable`、`no-draft`、`bad-draft`、
`empty-proposal`、`bad-material`、`session-not-bound`、`task-not-bound`、`action-not-offered`、`task-blocked`、`no-target`、
`confirmation-invalid`、`confirmation-unavailable`、`no-session`、`bad-command-id`、`bad-request`、`unknown-route`、`not-found`、
`method-not-allowed`、`storage-unavailable`、`not-ready`、`workspace-not-configured`、`domain-rejected`、`domain-error`。

**保留能力（`RESERVED`：契约里定形状，本期不实现，测试断言它们不出现）**：
`receipt`（业务回执投影回发起会话）、`formInstance`（表单实例与草稿版本，冲突回报 `conflict`）、`idempotencyKey`（落锤幂等与崩溃恢复）。
实现前须按 [design/agent-driven/README.md §7](../../../design/agent-driven/README.md) 评审。

## 8. 可执行不变量（`verifyInvariants(host, fixture)`）

每条都是能被证伪的断言，检查时真走一遍协议与工具面；失败详情带 `code（status）：message`。
领域接入新框架时跑一遍，等于按契约自检。`fixture` 见 `src/invariants.mjs` 的 `InvariantFixture`。

| id | 断言 |
|---|---|
| `protocol-handshake` | `/status` 回版本与就绪状态；版本头不符即拒；保留能力不出现在已实现事件里 |
| `tool-surface-parity` | 每个面恰好派生一个工具；入参 schema 与登记逐字一致；UI 读到的登记与 host 一致 |
| `no-write-tool` | 注册与放行的工具恰好是「只读工具 + 派生工具」；入参里没有确认句柄或凭据字段 |
| `open-is-navigation` | 打开不调用领域 `execute`，只推一条 `navigate`，带回可回执的 `commandId` |
| `draft-is-local` | 推草稿不调用领域 `execute`，只推一条 `proposal` |
| `unknown-surface-rejected` | 未登记的面一律 `400 unknown-surface` |
| `draft-shape-enforced` | 声明外键丢弃；草稿必填缺失被拒；不收草稿的面拒绝草稿；清洗后为空被拒 |
| `confirm-credential` | 首次只回摘要与一次性句柄，响应无凭据；句柄用一次即作废；句柄与动作对不上即拒 |
| `target-must-be-bound` | 未绑定会话不能落锤也不能开任务面；不能替别的任务落锤 |
| `scope-fail-closed` | 缺身份范围、换命名空间、换账号都查不到绑定；回给浏览器的绑定不带身份字段 |
| `navigate-idempotent` | 同一 `commandId` 重复回执不改结局也不再推事件；未知 `commandId` 与非法状态被拒 |

## 9. 测试宿主与样例域

- `src/testing/host.mjs`：`createMemoryStore(name)`、`createTestHostPort({ fence, storeUnavailable, sessionPrefix })`。
  五个端口用内存实现，再起一个真的 node http（最长前缀分派）。端口之外的 `inspect / callTool / renderPrompt / listen / close`
  是测试的观测与驱动，**不属于 `HostPort`**，宿主适配器不会提供它们。
- `examples/hello-world/`：**最小闭环样例**。两个面、零草稿、零落锤，想先看懂「会话 → 调工具 → `navigate` 事件 → 界面被打开」
  这一条链，读它；`hello-domain` 负责证伪契约，这里负责让人三分钟看懂。

  ```bash
  node examples/hello-world/run.mjs   # 127.0.0.1:7802，浏览器打开 /ui/ 点一个按钮
  ```

  界面上那句 `Hello, world` 不是壳里写死的：它随 `navigate` 事件的 `target.params` 到达（第几次打开也随之而来）。
  两个 example 可以同时跑：各自一个进程、各占一个端口，框架一行没改。

### 9.1 参数面：`hello.person`

第二个面 `hello.person` 证明「面能带参数」，链路全部由登记派生：

```
Surface.params[]  →  parametersOf() 派生工具入参 schema（required 取真实必填）
                  →  host serveTool 用 cleanDraft(…, 'partial', { required }) 校验
                  →  DomainAdapter.resolveTarget 拿到已清洗的 params
                  →  navigate 事件 target.params = { message, name, opens }
```

- 登记里 `name` 声明 `required: true`、`maxLength: 20`；工具 schema 因此带 `"required": ["name"]`，prompt 段写明「用户没提人名就别猜」。
- 缺 name 时 host 直接回 `bad-draft`（「草稿缺必填字段：name 没给」）且**不推事件**，适配器不用再兜一层。
- 同名面不写死问候语：`Hello，${name}` 由适配器按 `params.name` 生成，浏览器只负责画。

### 9.2 三种宿主：自建壳 / DSH 独立壳 / DSH 集成宿主

| 宿主 | 位置 | 形态 | 用来证明 |
|---|---|---|---|
| 自建 http + 静态壳 | `run.mjs` + `ui/` | 无模型，按钮代替「模型调工具」 | 契约本身能跑通 |
| DSH 独立壳 | `ui-dsh/` | 会话在 DSH 里，界面在 `/hello-ui/` | 真模型会自主调工具；`tools.restrict` 与 prompt 段生效 |
| DSH 集成宿主 | `dsh/` | **左 workspace、右原生会话同屏** | 面不只是「弹一个页」，可以接管主面板 |

`dsh/` 是双面包：`index.js` 是 host 面（把 `HostPort` 接到 DSH 的工具/HTTP/会话），`src/client/index.tsx` 是 client 半面。client 半面只做三件事：

1. `ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'hello-workspace', children: { 'hello.workspace.session': { kind: 'single', scope: 'session' } } }, WorkspacePanel))`
   —— 注册自有主面板；声明 `scope: 'session'` 子槽后，框架把 `SessionProvider` 注入面板 props。
2. 面板内部：左栏订阅 `/agentic/events` 画 `navigate` 并回执，右栏 `<SessionProvider session={reference}>` +
   `renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false })` 嵌**原生会话**，不重写一个 Composer。
3. `ctx.layout.selectPanel('hello-workspace')` —— 打开页面就进这个面板；`ctx.effect` 的清理里 `selectPanel(null)` 还回去。

会话从哪来：DSH 不对外暴露「当前选中会话」，所以 client 半面自己确保一条演示会话 —— `sessionStorage` 记 id、刷新复用、
打不开（host 重启后目录对不上）就重建一次。**首建要退避重试**：host 刚起来时 `session/create` 会短暂回
`service-unavailable`（typert gateway 里 `sessionController` 尚未激活），直接失败会让右栏空着。

```bash
cd examples/hello-world/dsh
pnpm install        # typescript 5.7 + @types，仅供类型检查与打包（构建产物 lib/client.js 入 git）
npm run typecheck   # 先生成 tsconfig.dsh.json（指向 ~/.dsh/profiles 的类型），再 tsc --noEmit
npm run build       # src/client → build/client → lib/client.js（自拼 __ModuleLoader__ 装载协议）
```

改了 `package.json` 的 `dsh.client` / exports 要重启 profile（DSH 启动时读 bundle 图）；只改 `lib/client.js` 时刷新页面即可。

- `examples/hello-domain/`：与报销无关的「工单」域，用来证伪契约 —— 任务 id `triage:T-1001` 与对象 id `T-1001` 不同、
  草稿含枚举 / 数组 / 对象数组 / 格式约束、有一面只导航不收草稿、确认两段式在领域内实现。
  登记里没有任何 RMB 概念。
- `examples/hello-domain/run.mjs`：开发运行入口（测试宿主 + 真 http，内存数据不落盘）。

  ```bash
  node examples/hello-domain/run.mjs            # 127.0.0.1:7801，打印工具面与 curl 用法
  node examples/hello-domain/run.mjs --demo     # 起完自动走一遍：选中 → 打开 → 回执 → 草稿 → 采用 → 落锤两段式 → 已办结
  ```

  样例域额外挂了一个 **不在契约里** 的 `/dev/*` 端点（`GET /dev/tools`、`POST /dev/tool { name, args, sessionId }`），
  用来模拟「模型调工具」；正式宿主不提供它。

- `examples/hello-domain/ui/`：**样例壳**，零依赖静态页（`index.html` / `app.js` / `style.css`），由同一个 dev server 托管在 `/ui/`。
  它只做壳该做的五件事：消费 SSE 事件、渲染提案并让人「采用 / 忽略」、应用导航并回执、展示确认摘要、把落锤按钮交到人手里。
  任务清单、界面登记、草稿字段、参数控件全部从 `/agentic/*` 读，不在前端写第二套形状。

  两条刻意守住的边界：**提案不等于写入**（采用才填进字段，落锤仍要人按）；**事实与落锤动作只属于任务面**——
  `ticket.detail`（object 面）与 `ticket.board`（page 面）只作导航，壳不会拿当前任务的详情冒充它们的事实，
  因为按契约对象/页面的读取口归领域读工具，框架不为它们另开端点（缺口记在 [rmb-gap §4](../../../design/agentic-ui/rmb-gap.md)）。

## 10. 验证

```bash
cd app/agent/framework
node --test "test/*.test.mjs"                          # 契约测试 + 样例域端到端
../dsh/node_modules/.bin/tsc -p tsconfig.json --noEmit # JSDoc 类型自洽（本包未装 node_modules 时借 dsh 的 tsc）

cd examples/hello-world/dsh && npm run typecheck && npm run build  # client 半面：类型检查 + 产出 lib/client.js
```

## 11. 扩展方式

- **接一个新域**：写一份登记（`Surface[]`）＋ 一个 `DomainAdapter` → `createAgenticHost(...)` → `mount()` → 跑 `verifyInvariants`。
  不需要改框架任何一行；框架里也不许出现业务名词。
- **接一个新宿主**：实现 `HostPort` 五个端口，替换 `src/testing/host.mjs`；端口不够用就改契约并同步契约测试。
- **改线形状**：递增 `PROTOCOL_VERSION`，同步 `ROUTE_PATHS` / 事件 / 契约测试；UI 与 host 版本不一致即拒，不做降级。
- **本期不实现**：产品级 UI 壳（壳必须实现什么写在计划里，组件结构不定；样例壳见 `examples/*/ui/` 与
  `examples/hello-world/dsh/src/client/`）、正式的 DSH 适配器（示例侧只做了最小接入，产品接入随 RMB 迁移再写）、`RESERVED` 三项。
