# Agent-driven 三栏任务工作台实施计划

日期：2026-12-07

状态：初始计划于 2026-12-07 按 DSH 座位契约复核；当前已有阶段性实现与验证，后文逐项记录进展和遗留边界，不代表全部完成。§2.4 的待决裁决仍保持原边界。2026-12-08 新增的 [Agent 与表单协作设计](form-collaboration-design.md) 尚未实施；其中用户独占提交、修改采用与回执恢复须单独验收，不能沿用本文历史通过项认定完成。

## 入口

- [Agent 与表单协作：技术设计、实施计划与自动化验收](form-collaboration-design.md)：新建首次直接填入、修改先采用、用户提交、DSH 对接及原会话回执恢复；设计待实施。
- [交互 Mockup](workspace-mockup.html)：导航与任务、业务内容、上下文会话的交互样例。
- [多尺寸预览](workspace-preview.html)：桌面、笔记本、手机画布；其中 iframe 仅用于评审 Mockup，不是正式会话集成方案。
- [应用架构](../application-architecture.md)：任务驱动、Web／Agent 通道与人工确认边界。
- [现有助手插件说明](../../app/agent/dsh/README.md)。
- 既有 [agent-driven 计划](plan.md)及 [第二版计划](plan-v2.md)保留；本文聚焦新增工作台与 UI／会话协作，不改写既有记录；与 plan-v2 的身份与确认裁决如何衔接见 §2.4。

阅读顺序：目标与边界 → 联动契约 → 分阶段实施 → 验收矩阵。执行顺序为 P0 → P1 → P2 → P3 → P4 → P5 → P6；每阶段通过出口条件后再进入下一阶段。

## 1. 目标、范围与当前证据

### 1.1 目标

构建面向 agent-driven 模式的 DSH 专用 profile，使界面像普通业务 Web 工作台，同时保留原生助手会话：

1. 左侧导航同时容纳传统菜单和直接展开、可逐条选中的本人任务，不再只提供“待办”菜单入口。
2. 中央显示当前任务对应的业务详情、表单和办理入口。
3. 右侧显示与当前任务或业务页面明确关联的 DSH 会话。
4. 选择、上下文、草稿和办理结果能够联动，但业务事实、身份权限与任务生命周期仍由后端决定。

### 1.2 本轮已完成

- [x] 三栏交互 Mockup 与多尺寸预览。
- [x] 浏览器验证任务切换、独立会话、草稿采用、模拟人工确认、菜单切换、历史会话和窄屏布局。
- [x] 核对本机 DSH `0.2.0-rc.2` 的 profile、slot、会话、上下文及持久化契约。
- [x] 按座位契约复核布局接缝，修正中央面板归属与左栏接管成本（§2.2、§2.3）。
- [x] 整理本实施计划。
- [x] 真实 profile 组合、原生会话嵌入与后端联动（P1–P5，见 §9）。
- [x] 令牌过期后的显式拒绝、界面提示与重签脚本；安装产物启停验证（§15）。

Mockup 只使用示例数据和脚本回复，其办理结果、历史区和布局行为不是后端能力或业务规则的证明。静态 API 核验也不能替代真实组合验证。

### 1.3 范围约束

- 不新增或变更财务业务规则；继续遵守“任务清单 → 授权详情 → 业务办理”的现有架构。
- 不按业务状态拼任务，不通过通用“完成任务”操作推进业务。
- 不重写聊天系统，不将独立 Vite 应用冒充 DSH client runtime，不导入官方插件私有 React 组件。
- 不以助手凭据冒充人类确认，不通过开启测试确认开关解决正式办理。
- 不直接覆盖共享的 `rmb-agent-web` profile。当前共享 profile 指向主 checkout；后续试验使用独立 profile，并绑定本 worktree 的构建产物。
- 本次仅提交计划与 Mockup；安装、运行环境、profile、后端和应用代码的变更属于后续实施。

## 2. 推荐架构

### 2.1 职责划分

| 层 | 职责 | 不承担的职责 |
| --- | --- | --- |
| 专用 profile／bundle | 有序装配 base、web-app、RMB 工具与工作台贡献，声明必要覆盖 | 不承载业务状态或任务绑定 |
| RMB host | 复用后端客户端；提供受控 Remote；管理任务—会话绑定；生成上下文；发布已确认的变化 | 不从浏览器选中态推断当前执行任务 |
| RMB client | 导航、业务内容、原生会话嵌入、草稿、选择协调和刷新 | 不持有助手令牌，不绕过后端授权 |
| RMB 后端 | 身份、权限、任务归属、业务事实、允许动作及状态迁移 | 不依赖模型措辞判断用户是否确认 |

优先在现有 `app/agent/dsh/` 包补充 host／client 两个运行面，内部按职责分文件；不为本轮预先建立通用插件平台。打包产物需要真实 `./client` export、`dsh.client.platform`、独立的 host／client 类型检查和官方 client 构建方式。具体脚本在 P0 根据目标版本确认，不预先写不存在的命令。

浏览器经 DSH 的正式 Remote 契约访问 host；host 复用 `lib/api.mjs` 访问助手通道。采用 Typert Remote 时需完成声明、生成／导出、host 注册与 client 挂载；仅注册 Cordis Service 不等于已提供浏览器 RPC。

> 2026-12-07 修正（P2 实测）：目标安装 `0.2.0-rc.2` 只带 Typert 的 loader／registry／protocol／gateway，**负责生成 `/remote` 产物的 generator 是官方 monorepo 的构建期工具，不在安装里**，本仓库也没有 tsdown 构建链。因此 P2 的浏览器↔host 通道改为「webserver 具名 prefix 路由（`/rmb/workspace/*`）+ composition 的 `connection.requestRejection` 栅栏」，令牌仍只在 host；换成 Remote 时只需替换 `lib/workspace/routes.mjs` 与 `src/client/api.ts` 两侧。详见 §9。

### 2.2 布局接缝与验证门禁

三个插件分开看：`ui-layout` 声明座位与几何，`ui-sidebar` 占左栏，`ui-conversation` 占中央 `conversation` 面板并声明会话内部座位。

**中央面板。** `main` 是 keyed 座位，`conversation` 这个 key 已被 `ui-conversation` 占用，同 key 重复注册会抛错；业务区不能在 `conversation` 入口内再放一层。工作台的走法是注册自有 `main` key，用 `ctx.layout.selectPanel` 选中它，把“中央业务区＋右侧原生会话”都排在这个面板内部，普通业务菜单在工作台内部路由。

- 原生会话复用 `conversation.content` Component Factory，调用 `renderFactorySlot`，使用 `variant: 'embedded'`。
- Factory 继承挂载位置的会话绑定，不接收 `sessionId`；显式绑定通过框架注入的 `SessionProvider`，传入 `SessionReference`。根作用域面板要拿到 `SessionProvider`，须先声明一个 session／session-maybe 作用域的子槽；这是接缝的隐含条件，P1 首先验证。
- 选中自有面板后 `main.conversation` 不渲染，它的 `conversation.header`（标题、会话操作、View tabs）随之消失。标题、新建会话、切换会话必须有替代落点（左栏会话浏览器或自绘 header），否则 V07／V15 在 P1 就会失败。
- 同一会话同一时刻只挂载一个可编辑 Composer。自有面板路线下这是结构性成立的：会话面板不再渲染，只剩面板内一个 embedded Factory。双 Composer 的风险只存在于被否决的路线——把 embedded 会话塞进 `conversation.view`，身体仍在 `conversation.session` 里，两个根同时可编辑。因此 P1 的验证点是“自有面板里 embedded Factory 挂得住、切得走、卸得干净”，不是“如何避免双 Composer”。
- `conversation.view` 只是会话内部的视图 slot，不包含完整输入区，也不能由第三方重复认领其 children。
- 保留原生注册与 Factory 的子槽所有权，不用覆盖贡献者的方式重复声明原生子槽。

**左栏。** `sidebar` 是 single 座位，由 `ui-sidebar` 的 SidebarRoot 占用；注册这里不是“加内容”，而是整列替换，它声明的 `sidebar.panellist`、`sidebar.workspaces`（ui-workspace）、`sidebar.settings`（ui-settings）等按“声明即占有”随之消失。所以“左栏由 RMB 导航接管”实际包含：停用 `ui-sidebar`、由 RMB 重新声明这些座位、复刻 New Session 的“复用或新建空会话”语义，并承担占有者与贡献者的激活顺序竞争。另外 `sidebar.workspaces` 只有一个名额，“本人任务列表”与“会话历史”不能同时放在那里。

这构成一个尚未裁决的产品选择，P0 定，本文不预设：

| 路线 | 做法 | 主要成本 |
| --- | --- | --- |
| A 接管左栏 | 停用 `ui-sidebar`，重声明原生座位，任务列表与会话浏览器共存于左栏 | 需复刻 New Session、设置、品牌区与折叠态；座位激活顺序需实测 |
| B 保留左栏 | 保留 `ui-sidebar`，任务列表做成独立 `main` 面板或 `shell.overlay` 浮层，会话历史继续用原生浏览器 | 任务与会话不在同一列，联动要另设计；浮层受窄屏约束 |

**右栏。** DSH 自带 `rightbar` 承载文件等辅助内容；`ui-chat` 依赖 `sidebarRight`，不能直接禁用对应插件。最低改动路线可能在打开资源时出现辅助第四栏；若要求始终严格三栏，需要同步适配资源导航和右栏控制器，将辅助内容转为弹层或内容区标签。**P1 必须验证并呈现这一取舍，未裁决前不能宣称严格三栏已实现。**

第三条路线是业务占独立 `main` 面板、把会话放进 `rightbar`（而不是排在业务面板内的 embedded 分栏）；它需接管右栏显示条件、几何报告和资源导航，改动更大，不作为首选。

### 2.3 本次核验的 DSH 契约入口

以下路径均相对目标 DSH 安装的 `node_modules/@deepseek-ai/`，仅作为 `0.2.0-rc.2` 的取证索引；升级后重新核验，不硬编码本机安装路径。

| 包内入口 | 已核验能力／限制 |
| --- | --- |
| `dsh-client-ui-layout/lib/types/client/index.d.ts` | `sidebar`、`main`、`rightbar`、`shell.overlay` 的 slot 契约；`sidebar` 是 single 座位，`main` 是 keyed 座位 |
| `dsh-client-ui-layout/lib/types/client/service.d.ts` | `selectPanel` 选择已注册的 main key；`activePanelId` 为 null 才表示显示当前会话 |
| `dsh-client-ui-sidebar/lib/types/client/contract/slots.d.ts` | `sidebar` 下七个子座位；`sidebar.panellist` 是图标行，`sidebar.workspaces` 单名额（ui-workspace 占用） |
| `dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts` | `conversation.content` Factory 与 embedded 输入参数 |
| `dsh-client-ui-conversation/README.md` | 原生会话／Composer 复用，以及单会话不能同时挂两个可编辑根 |
| `dsh-client-ui-slots/lib/types/index.d.ts` | children 独占认领、Factory 渲染与 SessionProvider；`SessionProvider.session` 接收 `SessionReference` |
| `dsh-client-ui-slots/lib/index.js` | 注册冲突行为：single 同槽、keyed 同 key、子槽重复声明均抛错 |
| `dsh-api-session-controller/lib/types/client/contract/sessions.d.ts` | `sessions.create`、`retain` 与引用生命周期 |
| `dsh-system-prompt/lib/types/index.d.ts`、`dsh-agent/lib/types/runtime-types.d.ts` | 按 AssembleContext／agent 注入 prompt 与动态上下文；provider 是同步回调，异步读取须走装配 waterfall 或工具 |
| `dsh-storage-domain/README.zh.md` | 持久化领域记录的声明、打开与写入串行化 |
| `dsh-session/lib/types/types.d.ts` | `SessionHeader` 是封闭接口并受 `SESSION_FORMAT_VERSION` 约束，绑定信息不塞入其中 |
| `dsh-typert-loader/README.zh.md`、`dsh-typert-protocol/lib/types/index.d.ts` | 正式 host／client Remote 链路 |

### 2.4 依赖的未决裁决与假设边界

**身份模型只按切片 A 成立。** plan-v2 的 D11（代理身份：助手机器凭证＋代表某员工的绑定）与 D12（唤起时签发 agentToken 与 confirmationHandle）是已记录的最终裁决；当前实现与本文用的是它的第一切片——员工签发的用户令牌。D11 落地后，下列位置必须同步修订，不能两份设计并行：

- §3.1 绑定键里的 `accountId` 从哪来（当前由可信配置 + 令牌身份核实）；
- §2.1 的 host 身份断言与 P2 的 Remote 契约；
- V05／V13 的判定口径与测试载体。

**P0 关闭的裁决：** 左栏路线 A／B（§2.2）；任务会话在会话列表中的命名、分组、可见性与归档（每个任务一个会话会持续堆积）；严格三栏是否允许临时资源面板；首轮确认走 Web 跳转还是内嵌身份。身份模型若在 P0 内改判，先按 D11 重写本节再进 P1。

**假设：** DSH host 只在本机、单用户可达（见 §4）。

## 3. 联动契约

### 3.1 四类状态分离

| 状态 | 所属方 | 约束 |
| --- | --- | --- |
| 当前导航／选中任务 | client 工作台 | 只决定浏览位置，不改变后台执行归属 |
| 任务与会话绑定 | host 持久化服务 | 决定某会话的任务范围；跨刷新和重启恢复 |
| 业务详情及允许动作 | 后端 | UI 缓存、会话历史与模型输出均不是事实权威 |
| 未保存表单草稿 | client，按任务／对象隔离 | 与聊天输入草稿分离；不静默发送模型，不自动提交 |

三个 ID 不混用：`taskId` 定位任务，`objectType + objectId` 定位办理对象，`sessionId` 定位讨论。审批流程、资金安排等目标以详情契约解析，不假定任务 ID 等于业务对象 ID。

推荐绑定键为 `(serverNamespace, accountId, taskId)`，保存默认会话及反向 `sessionId → task` 关系；其中后端标识与实际账号须由可信配置和后端身份核实，不使用页面标题或浏览器传入的任意账号。用户主动为同一任务新建会话时保留原会话归属，不把旧会话重绑到另一任务。

`taskId` 是自增主键，不是随时间稳定的业务标识：开发种子重置或换库后，同一个 `taskId` 会指向另一件事，只按 `(serverNamespace, accountId, taskId)` 命中的旧绑定会把旧会话静默重绑到新任务。绑定记录须同时保存任务指纹（任务类型、目标 `objectType`／`objectId`、生成时间或轮次），每次读取与后端核对；指纹不符即视为失效并重建会话，不沿用旧会话。

绑定存入 DSH storage-domain。并发 ensure 按绑定键串行化；创建与持久化之间要有可恢复的重试策略，不把 `get → create → put` 当原子事务。试验阶段隔离进程存储；若允许多进程共享，必须另行证明唯一性与并发写安全。

### 3.2 选择任务流程

1. 用户选择任务 T，client 记录选择序号并保留原任务的未保存草稿；加载期间不允许旧会话以新任务标题继续发送。
2. host 校验身份和任务归属，读取详情、阻断原因及业务目标。
3. client 经 `sessions.create` 或 ensure Remote 创建 T 的会话 S；host 只持久化绑定，不代建会话、不发送自动 prompt。绑定写入只有 host 一个写入点，client 不缓存绑定。
4. client retain S 的 `SessionReference`，等待其 ready；旧的异步结果若已失去选择资格则忽略并释放对应引用。
5. 同一次选择提交中央详情、右侧会话及上下文标识；避免详情是 B、可发送会话仍是 A。
6. 切换时释放不再需要的 client 引用，后台 agent 运行是否取消由显式操作决定。

禁止用会复用空工作区会话的行为替代“按任务 ensure”，防止两个任务误用同一会话。恢复历史会话时反查绑定，并校验当前访问权限，不静默绑定到当前选中任务。

### 3.3 上下文注入与安全边界

- 依据 `agent.session.id` 读取持久绑定，不读取全局 `selectedTaskId`。
- 稳定任务身份放入 prompt section；动态事实与读取时间放入 context；事实来自后端。
- provider 文本回调是同步契约；异步读取通过装配 waterfall 或工具完成，处理失败时明确缺失，不伪造最新事实。
- 会话恢复、历史压缩后仍能重建任务身份；同一步重试不保证重新装配，写操作仍须实时校验。
- `asOf` 仅代表读取时间，不当作乐观锁版本。涉及事实变化冲突时，先核实后端已有版本／守卫能力，再决定是否补充契约。
- 工具以绑定任务的允许动作和相关目标复核写入范围；相关审批／安排等对象由后端契约确定，不能简单要求所有对象 ID 都等于 `taskId`。
- 业务备注、附件及用户草稿作为不可信数据，不允许它们改变系统纪律、授权或绑定。
- 普通菜单使用明确的页面会话范围；不得把之前任务的隐含上下文带到全局页面。

### 3.4 助手与业务区双向协作

建议定义小而明确的结构化协议，而非解析自然语言或任意执行脚本：

| 类型 | 最低关联信息 | 行为 |
| --- | --- | --- |
| 定位内容 | sessionId、taskId、objectType、objectId、section | 用户触发后定位已登记区块，不执行模型提供的任意 URL／脚本 |
| 草稿提案 | proposalId、来源会话、任务／对象、允许字段及值 | 显示可采用卡片；用户采用后只修改本地表单 |
| 草稿交给助手 | 任务／对象、用户选定字段、未保存标识 | 作为本次明确发送的内容，不自动上传整个表单 |
| 业务变化通知 | 来源会话、任务／对象、动作与关联请求 | 后端成功结果确认后使相关缓存失效，再读取权威事实 |

草稿提案与令牌现有的 `propose` 能力是同一件事的两种外壳：契约类型与校验落在 host，客户端卡片只渲染 host 返回的提案结果，不另建第二条提议通道。

草稿采用时验证当前任务、目标、字段白名单和本地草稿是否已被修改；存在用户编辑时询问或展示差异，不静默覆盖。旧任务卡片不能作用于新任务，已无办理权限的提案不能继续采用为可提交动作。

需要跨刷新保留卡片时，使用 DSH Conversation Node 的事件折叠与 keyed renderer；事件写入所属会话，重放必须确定，不从当前选中任务或当前时间重新推断历史结果。不要为了展示一张临时卡片预先设计通用事件平台。

### 3.5 刷新、结束与恢复

- 助手执行结束、模型说“完成”、DSH session running 变为 false，都不能证明业务提交成功。
- 写请求成功后刷新任务清单及受影响对象；只有来源与当前选择一致时才更新中央视图，不抢走用户的新选择。
- 断线通知可能丢失；重连后对当前身份、任务清单及选中详情重新核验，不仅依赖事件补发。
- 助手令牌有有效期（当前默认 15 分钟、上限 1 小时，且没有续期端点）。任务会话很容易跨过该时限，过期后读与写都会失效：host 必须显式拒绝写操作并提示重新签发，不靠重试或本地兜底伪装成功；续期路径已定为**人工重签**（`scripts/rmb-workspace.sh reissue`，见 §15），不假定凭证长期有效。
- 任务详情 404 同时可能表示不存在、结束或不归本人；不得一律展示“已完成”。
- 无法再访问时禁止继续办理；允许保留会话历史，但历史摘要标明是历史记录，不伪装为最新业务详情。
- Mockup 的“本次已办”不是现有历史任务接口。正式历史视图的数据来源和可见性在 P0 明确，不能从当前待办列表缺项推断。

## 4. 中央业务内容和人工确认

现有 TaskWorkbench 可作展示／表单的复用起点，但依赖 Web 身份、React Router、查询缓存、Web DTO 和同源请求。实施时只抽取已证明可共用的部分，分别适配 Web 与 DSH，不把整套 Web 应用嵌入插件。

助手令牌仅留在 host。浏览器不获取 token，也不将 token、确认凭据写入静态资源、URL、日志或会话绑定。

这条边界的前提是 DSH host 只在本机、单用户可达：host 的 Remote 对任何能连到 GUI 端口的客户端都可用。启用局域网访问或远程隧道前必须先补一层访问控制，否则不得把业务读写挂到该 host 上。

首轮推荐保留现有正式边界：工作台完成阅读、讨论和草稿，最终确认跳转已认证 Web 页面；返回后重取事实，跳转或关窗本身不是成功证据。入口地址来自已核实配置和现有路由，不臆造深链接；若目标任务没有直接入口，先明确最小导航方案。

完全内嵌办理是独立门禁：需确定人类登录态、Web／DSH 同源或跨源部署、CSRF、确认摘要与内容变化校验。未完成该设计与验收前，不将 DSH 中的按钮点击当作人类身份凭证，也不启用 `dev-direct-confirm` 或 `confirm-in-chat` 绕过页面通道。

> **2026-12-07 修订（产品要求：不要跳页面，就在工作台里确认）。**
>
> **首先澄清一条边界（同日晚修正）**：agent-driven 的工作台是**独立应用**，后端是**助手通道**
> （app/agent）；页面通道（app/web）是员工用的传统 Web。工作台**不借用**页面通道的登录态——
> 早些时候的实现（host 代持页面会话、工作台里输密码）把两个应用焊在一起，已删除。
>
> 工作台的身份就是**实例的助手令牌**（员工签发、host 从环境读）。落锤走助手通道自己的确认档位：
> `in-chat` 时第一次返回服务端生成的确认摘要，员工看过点「确认并执行」再带一次性凭据重试；
> `direct` 仅开发可用；`page`（默认）下助手通道拒绝，工作台只给「去页面通道」的出口。
>
> **诚实说明**：`in-chat` 不是人机证明（`ConfirmInChat` 的注释就是这么写的）——令牌持有者、
> 因而模型，也看得到凭据。它保证的是「提交什么被显式摆在员工面前」与「每次落锤都有可审计凭据」。
> 真正的人证要等 D11 的代理身份（agentToken + confirmationHandle），或留在页面通道。
>
> 以下门禁按「会话内确认」的口径满足：
>
> - **人类登录态**：员工在工作台里输一次自己的账号密码 → host 用页面通道 `/api/auth/login` 换取会话 cookie 并**只在内存里代持**（进程重启即失效）；登录账号必须等于工作台令牌代表的账号（不同人直接 403）。
> - **确认摘要与内容变化校验**：点「确认」时 host **重新读一次任务详情**，用服务端此刻的 `actions` 与 `objectId` 落锤；界面上的旧快照不参与判断。详情已被办理或状态变化 → 409 拒绝并说明原因。
> - **CSRF**：与页面通道自己的机制一致（`X-Requested-With: XMLHttpRequest`），因请求由 host 服务端发起，不涉及浏览器跨源。
> - **授权来源**：落锤用的是**人的会话**，不是 agent token——助手令牌只有 `read`/`propose`，仍然不能确认。
> - **仍然成立的前提**：DSH host 只在本机、单用户可达（§4 开头）。开放局域网/隧道前必须先加访问控制，否则这份人工会话可被任何能连到 GUI 端口的人借用。
> - **兜底**：动作不在工作台支持范围内（如匹配组相关）时，仍给「去页面通道」链接；跳转不是成功证据。

> **2026-12-08 再修订（页面会话代持已删除，当前边界）。**
> 第十五轮已删除「输密码 → host 代持页面会话」的实现：工作台是独立应用，身份就是实例的助手令牌，
> 浏览器与页面通道都不参与落锤。当前口径：
>
> - **身份**：`RMB_AGENT_TOKEN` 由 host 从进程环境读，浏览器拿不到；账号由令牌身份核实。
> - **落锤**：助手通道自己的确认档位。`in-chat` 下第一次返回服务端摘要，员工点「确认并执行」带一次性凭据重试；
>   `page`（默认）下拒绝并只给页面通道出口；`direct` 仅开发。
> - **仍不是人证**：令牌持有者（因而模型）看得到凭据。D11 落地前，它保证的是「提交什么被显式摆出来」
>   与「每次落锤有可审计凭据」；真正的人证仍留在页面通道或等 D11。
> - **令牌过期**：host 用 401 显式拒绝，`/rmb/workspace/status` 标出失效并提示「重新签发 → 重启实例」；
>   `scripts/rmb-workspace.sh reissue [E1001|E1002|all]` 负责重签并重启对应实例（见 §15）。
> - **仍然成立**：DSH host 只在本机、单用户可达；开放局域网／隧道前必须先加访问控制。

## 5. 文件级实施入口

现有文件如下；只读分析不代表全部需要修改。

| 入口 | 用途 |
| --- | --- |
| [package.json](../../app/agent/dsh/package.json)／[cordis.patch.yml](../../app/agent/dsh/cordis.patch.yml) | 双面插件打包、bundle 组合与 UI 贡献 |
| [index.js](../../app/agent/dsh/index.js) | 现有工具、统一提示词及工具限制；接入会话范围和业务变化通知 |
| [lib/api.mjs](../../app/agent/dsh/lib/api.mjs) | 复用助手后端访问；不另造浏览器直连令牌通道 |
| [contract.mjs](../../app/agent/dsh/contract.mjs)／[smoke.mjs](../../app/agent/dsh/smoke.mjs) | 阅读现有测试组织，再补 host 契约与真实组合验证 |
| [WorkController.java](../../app/agent/server/src/main/java/rmb/agent/workflow/WorkController.java)／[Facts.java](../../app/agent/server/src/main/java/rmb/agent/channel/Facts.java) | 助手任务列表、详情、动作与错误契约 |
| [TaskController.java](../../app/web/server/src/main/java/rmb/app/web/task/TaskController.java) | Web 任务详情和人类通道的目标解析 |
| [TaskDetailDrawer.tsx](../../app/web/ui/src/components/TaskDetailDrawer.tsx) | TaskWorkbench 展示、表单、办理与完成刷新 |
| [tasks.ts](../../app/web/ui/src/api/tasks.ts)／[client.ts](../../app/web/ui/src/api/client.ts) | Web DTO、同源 cookie 和 CSRF 请求封装 |
| [WriteGuard.java](../../app/agent/server/src/main/java/rmb/agent/channel/WriteGuard.java)／[ConfirmInChat.java](../../app/agent/server/src/main/java/rmb/agent/channel/ConfirmInChat.java) | 正式确认边界与测试模式限制 |
| [rmb-agent-pages.sh](../../scripts/rmb-agent-pages.sh)／[rmb-slot.sh](../../scripts/rmb-slot.sh) | 复核实例、profile、端口与 worktree 隔离，不默认改共享启动配置 |

拟新增的源码责任包括工作台 client 入口／组件／状态、host 绑定服务／Remote／上下文、共享协议类型及其测试；具体文件名和构建目录在 P0 确认，不能把本文描述当作这些 API 或文件已存在。

现有 `app/agent/dsh` 是纯 ESM 包（无构建、无 devDependencies，`exports` 只指向 `index.js`）；client 面需要新增 TypeScript 与 client bundle 构建链、host／client 双 tsconfig，并保证产物与 `exports`／`files` 一致。这是 P0 的交付物，不只是“确认脚本”。

## 6. 分阶段实施

### P0 — 固定实施边界与隔离条件

- [x] 明确首批任务类型，推荐先覆盖 Mockup 的备用金审批与报销审批；其他任务先保留列表与明确未支持状态，不假装已实现全部办理。
- [x] 明确默认会话复用、新会话、页面会话与未保存草稿的归属（§9 第九轮、§12、§13）。
- [ ] 历史任务（Mockup「本次已办」）的数据来源、可见性与归档范围仍未定。
- [x] 裁决左栏路线 A／B（§2.2），并确定任务会话在会话列表中的命名、分组、可见性与归档；每个任务一个会话会持续堆积，不能留到 P3 再定。
- [x] 确认严格三栏是否允许临时资源面板，以及首轮采用 Web 跳转确认还是进入内嵌身份设计。
- [x] 助手令牌过期策略：显式拒绝 + 状态横幅提示重签，`scripts/rmb-workspace.sh reissue` 重签并重启实例（见 §15）。
- [x] 固定目标 DSH 版本、构建／类型检查方式、独立 profile、工作目录、存储和端口（0.2.0-rc.2、`rmb-workspace`、`DSH_HOME`、槽位端口，见 §9）。
- [x] 把 client bundle 构建链列为交付物：构建命令、产物提交或安装期构建、`exports`／`files` 对齐方式；现有 `app/agent/dsh` 是纯 ESM 包，不能假设已有 TypeScript 构建。
- [x] 核实 slot 编排、依赖注入、Remote 生成、storage-domain 后端的实际版本契约。

出口：明确的范围、待确认项和隔离配置；缺少业务裁决的分支不进入实现。左栏路线或身份模型未关闭时，不进入 P1 的布局实现。

### P1 — 验证真实 DSH 三栏骨架

- [x] 补充最小 client 入口与实际发布产物，用 DSH CLI 管理独立 profile，不手改共享 profile manifest。
- [x] 接入自定义导航、自有 `main` key 的工作台面板；先用可控测试数据验证布局，不混入真实办理。
- [x] 接入 embedded 原生会话：`SessionProvider` 经声明 session 作用域子槽获得，右侧渲染 `conversation.content` 的 embedded 出现，全页单 Composer。引用释放与流式消息尚待实测。
- [x] 验证 `conversation` 面板不渲染时的替代落点：自绘 header 提供「历史」（列出会话并切换）、「新会话」与会话标题（无标题时显示「未命名会话」）；当前任务标识在面板头部。
- [ ] ui-workspace／ui-settings 重声明验证：ui-settings 已验证；ui-workspace 未接入（工作台不需要工作区切换，不阻塞闭环）。
- [x] 窄屏 rail：折叠态有品牌标记与展开按钮（☰），900px 实测可回到宽栏。
- [ ] 窄屏会话列：≤1180px 收到 320px，更窄时不折叠也不转浮层（V16 未过；不影响演示主流程）。

出口：真实 profile 能启动，原生会话可用，会话切换与新建会话有明确落点，无重复输入框、失效资源入口和卸载残留。此阶段不宣称后端联动完成。

### P2 — 建立 host 绑定与受控数据桥

- [x] 提供身份、任务清单、任务详情、ensure／读取任务会话的入口；复用现有后端客户端。
      （以 webserver 具名路由代替 Typert Remote，原因见 §2.1 修正与 §9。）
- [x] 实现持久双向绑定、并发 ensure、失败恢复及按账号／后端隔离；每次业务访问继续检查后端权限。
      （storage-domain 领域 `rmb_task_binding`；键 = 后端命名空间＋账号＋任务 id；记录带任务指纹。）
- [x] 客户端 retain／release 所需会话，不因导航创建自动消息或取消原会话运行。
      （会话由 host 的 ensure 建；会话事件流只有 `session/title` 与元数据，没有 user/assistant 消息。）
- [x] 测试非法会话／任务组合、跨账号引用、重启恢复和重复创建。
      （`test/binding.test.mjs`（10）、`test/routes.test.mjs`（11）、`test/browser/verify-workbench.mjs`（19 项，含 host 重启后同一绑定）。）

出口：同一任务可稳定恢复会话，不串账号、任务或后端，浏览器不可取得助手令牌。

### P3 — 接入任务详情与导航状态

- [x] 导航清单使用真实任务接口；支持加载、空态、失败、无权限详情与不支持类型。
      （随 P2 完成：`GET /rmb/workspace/tasks`；不支持类型显示后端 `blockedReason`。）
- [x] 按详情的对象类型选择中央渲染器；复用组件时分离 Web 身份／路由／API 依赖。
      （`src/client/renderers.tsx` 按对象类型；可编辑表单规格见 §11。）
- [x] 实现选择序号或取消控制，将任务详情与可发送会话作为一次选择提交。
      （`POST /rmb/workspace/select` 一次返回详情＋绑定＋会话；client 侧选择序号丢弃过期响应。）
- [x] 草稿按任务／对象隔离：页面菜单切走选择、不留隐藏上下文；编辑器草稿与表单内容不会串到另一任务（§13）。
- [ ] 草稿在切换任务与刷新后的保留：当前草稿在内存里，切任务即丢、刷新即失，未做持久化。

出口：快速 A→B→A 时三个区域一致，旧请求不覆盖新任务，未保存内容不串用。

### P4 — 注入上下文与实现结构化协作

- [x] host 按所属会话注入稳定任务身份和动态事实；诊断调用无 agent 时不泄露其他会话上下文。
      （`lib/workspace/context.mjs` + `agent/ctx.systemPrompt.section`（order 8500，agent 作用域）：
      身份来自持久绑定、事实来自 select 时读好的快照并带 `asOf`；没绑定的会话注入空串；
      快照缺失时明说「事实还没读，先 rmb_work」，不把空当没有。真实模型实测：直接答「审批单 #1 …」，
      并按要求先 `rmb_work` 复核再下结论。）
- [x] 为任务内写操作补充范围校验，保留既有后端权限与状态门禁。
      （`TASK_OBJECT_OF_ACTION` 只收 approve／reject／approveFiling／rejectFiling 这四类与任务一一对应的落锤；
      `host.targetAllowed` 比对绑定任务的目标对象。真实模型实测：让它批审批单 #2（当前会话绑定的是 #1）被拒，
      原文「对象 #2 不属于当前会话绑定的任务（taskId 2 的办理对象是 advanceApproval #1）」，单据状态未变。）
- [x] 实现定位内容与草稿提案（session ↔ form 联动）；显式发送草稿见 §12。
      **草稿提案已接通**：员工在页面会话里说「北京出差，3500 元」，助手调 `rmb_propose_form`
      把事由/费用归属/金额整理成结构化建议 → host 只收这三个字段（白名单 + 金额格式校验）并推 SSE
      `draft-proposal` → 客户端渲染「采用并填入 / 忽略」卡片 → 采用只改**本地表单**，不写业务、不提交。
      开表单时会自动建一条**页面会话**（不绑定任务），所以可以边聊边填。
      实测（真实模型）：它先 `rmb_me`/`rmb_options` 核对费用归属，再提建议；采用后三个字段都填进表单。
      **定位内容（会话驱动导航）已接通**：`rmb_open` 只认三个白名单去处（`new-application` /
      `edit-application` / `open-task`），可带 form 预填；host 校验后推 SSE `navigate`，客户端自己决定
      渲染什么（模型给不了 URL、选择器或脚本——按 §3.4 的口径）。
      实测（真实模型）：在「备用金申请待提交」任务页说「修改金额到 4000 元」，它调 `rmb_open`
      （`edit-application` + `form.amount`），工作台直接切到修改表单并预填 4000.00。
      显式发送草稿已补上（2026-12-08，见 §12）。
- [x] 字段白名单、越界落锤、无绑定不注入、快照缺失、通知按会话找绑定已有测试；编辑冲突（只填用户没动过的项）有实现与浏览器验证。
- [ ] 过时提案的采用时复核：提案只按会话保存 `objectType + fields`，`settle` 仅删除，没有对象／任务指纹复核与自动化测试。

出口：助手知道自己正在处理的任务；建议可以落到指定表单，但不会自动提交或改动其他任务。

### P5 — 完成办理与事实刷新闭环

- [x] 首轮接通会话内确认；没有可落锤动作时保持只读／草稿边界。
      （**会话内确认**：身份 = 实例助手令牌，428 → 服务端摘要 → 「确认并执行」带一次性凭据重试；
      动作已不在 409、凭据失效 403。已实测审批、声明、匹配等落锤。**不是人证**，D11 前保持该口径，
      见 §4 的 2026-12-08 再修订。）
- [x] 已有助手写动作成功后发出结构化变化通知，刷新清单和相关详情；不以模型结束事件替代提交结果。
      （`/rmb/workspace/events`（SSE）+ `publishWrite`：工具在**后端成功**后按会话反查绑定再广播
      `{kind:'task-changed', taskId, action, objectType, objectId}`；客户端订阅后重读详情并刷新清单。
      注意：本环境的助手令牌只有 read/propose，落锤仍被 `CONFIRM_CHANNEL_REQUIRED` 挡住，
      所以「助手写成功→刷新」这条链路的成功分支没有端到端跑过；通知本身有单测。）
- [x] Web 确认返回、浏览器重连、令牌失效、任务转交／结束时重新核验事实，保留合理的历史展示。
      （`window focus` / `visibilitychange` 触发重读；实测：作为人类在页面通道批准审批单 #1 后，
      工作台回到前台自动刷新——已结束的任务从清单消失、选中态回落到概览、新出现的「资金安排（待声明）」
      被标成「该类型暂未接入详情」。令牌失效已在 stub 后端上真实过期一次：status 标 `invalid`、
      横幅提示重签、业务路由 401（见 §15）。）
- [ ] 若范围包含完全内嵌确认，先完成身份、CSRF、内容变化与授权设计，再接入按钮；否则保留为后续阶段，不伪装完成。
      （保持不做：内嵌确认要人类登录态、CSRF、确认摘要与内容变化校验，未设计前不把面板里的点击当人类凭证。）

出口：成功、失败、拒绝与未知结果区分清楚；正式确认仍遵守渠道边界。

### P6 — 回归、打包与交付

- [x] host 契约测试、client 状态／生命周期测试、类型检查和实际包产物检查通过（`pnpm test` 51 项、`pnpm typecheck`、`pnpm build` 8 模块，见 §15）。
- [ ] 使用真实 DSH profile 和浏览器覆盖下表；保留关键证据，验证断线／重启及资源导航。
      （V16 窄屏、历史任务、草稿跨刷新、旧提案复核仍未覆盖；其余已按 §11–§15 的探针验证。）
- [x] 如改动 Web 组件或后端，执行对应现有测试和浏览器回归；如修改领域模型，另按仓库要求完成领域构建及用例验收（本轮只改 DSH 插件与本计划，未触 `app/web`、`domain/`）。
- [x] 验证从安装产物而非源码私有 import 启动；exports／files 完整，host 与 client 不重复携带共享运行时（tarball + 独立 profile + Chrome 探针 6/6，见 §15）。
- [x] 更新现有插件 README 的安装、独立 profile、运行、限制和验证入口（含安装产物与令牌重签两节，2026-12-08）。

出口：首批范围完成真实闭环，原有 Web／Agent 通道无回归，剩余待决项有明确边界。

## 7. 验收矩阵

| 编号 | 场景 | 通过条件 |
| --- | --- | --- |
| V01 | 首次选任务 | 详情、上下文标识、会话绑定同一任务；不自动发送 prompt |
| V02 | 快速 A→B 切换，A 晚返回 | A 的读取、回复、提案不覆盖 B |
| V03 | A 后台执行时浏览 B | A 继续归原会话；不自动取消、不抢焦点；B 不采用 A 的结果 |
| V04 | 刷新／host 重启 | 恢复已持久绑定，不重复建默认会话，不依赖旧聊天记忆确认任务身份；任务指纹与后端不符时不沿用旧会话 |
| V05 | 同账号、不同后端及不同账号 | 绑定和缓存隔离，跨范围访问被拒绝，token 不进入 client；该场景由独立 profile／独立进程承载，单进程单令牌不可执行 |
| V06 | 双击／并发选择同一任务 | 默认会话唯一，失败可恢复，无泄漏的引用或孤立可发送界面 |
| V07 | 新会话／恢复历史会话 | 新会话仍归原任务；旧会话不被重绑；中央目标随明确导航匹配 |
| V08 | 未保存草稿＋助手提案 | 草稿独立保留；覆盖需明确选择；采用不会发起业务提交 |
| V09 | 旧提案／越界字段／恶意文本 | 不写入其他任务，不执行脚本，不接受未登记字段和任意导航指令 |
| V10 | 普通菜单与任务互切 | 页面会话范围可见，无隐藏的上一任务上下文 |
| V11 | 任务无权限、结束、转交或 404 | 禁止继续办理；不凭 404 推断完成；历史记录与实时事实分开 |
| V12 | 办理成功／业务拒绝／结果未知 | 根据后端结果分别处理；清单与对象刷新，不用助手措辞判定成功 |
| V13 | 人工确认与助手通道 | 正式人类确认有独立认证；测试开关未被当作生产方案 |
| V14 | 断线重连／事件丢失 | 重取当前事实后恢复，无永久陈旧的清单或允许动作 |
| V15 | 原生聊天与文件资源 | 输入、流式回复、停止、附件、资源打开可用；无同会话双 Composer |
| V16 | 桌面、笔记本、窄屏与卸载 | 三栏／折叠策略符合裁决，可键盘操作，无横向溢出和残余监听／样式 |
| V17 | 会话跨越令牌有效期 | 过期后写操作被显式拒绝并提示重新签发，不以重试或本地兜底伪装成功；读取事实标注时效 |

## 8. 下一步与完成口径

下一次进入实现时从 P0 开始，先关闭范围和确认通道的待决项，再做 P1 的真实组合验证；不直接把 Mockup 移植为第二套聊天系统。

工作台完成意味着首批已确认任务类型通过真实“选择 → 详情与会话 → 上下文 → 草稿 → 人工办理 → 事实刷新”的闭环。只有静态三栏、工具可调用或主成功路径通过，都不足以宣称全部任务驱动 UI 已交付。

## 9. 实施记录（2026-12-07）

**P0 裁决（已关闭）**

| 项 | 结论 |
| --- | --- |
| 左栏路线 | A：停用 `ui-sidebar`，RMB client 接管整列；`sidebar.settings` 由 RMB 重新声明，ui-settings 仍注册在自绘页脚 |
| 确认通道 | 首轮 Web 跳转确认；内嵌办理保留为独立门禁 |
| 助手身份 | 切片 A：员工签发的用户令牌留在 host（D11 落地时按 §2.4 改） |
| 首批任务 | 备用金审批 + 报销审批 |

**隔离与构建**

- `DSH_HOME=rmb-edl/.dsh-home`（已 gitignore），独立 profile `rmb-workspace`，由 `dsh rmb-workspace --from-default-profile web` 初始化；共享 `rmb-agent-web` 未改动。
- `app/agent/dsh` 增加构建链：`pnpm build` = `scripts/dsh-types.mjs`（把 `@deepseek-ai/*` 指向运行时安装的 `.d.ts`）+ `tsc`（单入口 CJS）+ `scripts/build-client.mjs`（包进 `window.__ModuleLoader__.load`）。0.2.0-rc.2 不在 npm 默认 tag，因此类型只能取自本机安装。
- `lib/client.js` 作为安装产物保留；`node_modules/`、`build/`、`tsconfig.dsh.json` 不入库。

**已验证（真实 profile + 无头 Chrome）**

- profile 能启动，插件进入 roster，自有 `main` key 被选中，页面无 boot 错误。
- 左栏完全由 RMB 绘制（品牌、业务菜单、任务列表、profile 标签、用户条）；`ui-sidebar` 已让位，DSH 设置入口仍通过重新声明的 `sidebar.settings` 渲染。
- 取证的教训：`ctx.slots` 的类型来自 `@deepseek-ai/dsh-client-ui-renderer/client`，`sidebar.settings` 等座位键来自 `@deepseek-ai/dsh-client-ui-sidebar/client`，两者都要 type-only import 才能通过类型检查。

**第二轮增量（同日）**

- embedded 原生会话接进面板右侧：`SessionProvider` 通过面板声明 `rmb.workbench.session`（session 作用域子槽）获得；Factory 用 `variant: 'embedded'` 渲染，原生 Composer、模型选择与附件入口都在。
- 面板提供「新会话」：`ctx.sessions.create()` + `retain({ source: 'rmbWorkbench' })`，旧的引用先 release 再换绑；`sessions` 必须写进插件的 `inject`，否则 Cordis 拒绝取服务（本轮实际踩到）。
- 验证：无头 Chrome 下无异常、无 `slot entry crashed`，会话面板不再渲染，页面只有一个可编辑 Composer。

**第三轮增量（同日）**

- 自绘 header 增加「历史」：从 `ctx.sessions.list` 读取最近会话，点击 `retain` 后换绑并释放旧引用；「新会话」保持可用。实测切换正常、无异常。
- 窄屏（900px）实测暴露两个缺口：左栏折叠后是空 rail（无品牌/展开入口），会话列固定 390px 不随窄屏折叠。第四轮补了 rail（品牌标记 + ☰ 展开），会话列只在 ≤1180px 收到 320px，未做浮层。

**第四轮增量（2026-12-07，P2 + P3 的导航部分）**

- host 面新增 `lib/workspace/`：`contract.mjs`（路由路径／任务归一化／绑定键与指纹）、`backend.mjs`
  （身份、清单、详情，复用 `lib/api.mjs`）、`binding.mjs`（storage-domain 领域 `rmb_task_binding`）、
  `ensure.mjs`（按绑定键串行、指纹失效重建、写入重试）、`routes.mjs`（`/rmb/workspace/*` 与 connection 栅栏）、
  `index.mjs`（`ctx.inject(['webServer','connection','sessionController','storageDomain'])` 才挂载）。
- 传输方式的偏差与理由见 §2.1 修正：Typert generator 不在目标安装里，改用 webserver 具名路由 +
  `connection.requestRejection`；令牌只在 host，浏览器只拿事实。
- 会话由 host 的 `sessionController.create()` 建、按任务名 `rename()`，再落绑定。
  这与 §3.2 第 3 步「host 不代建会话」相反，理由：并发 ensure（V06）要在一个串行临界区里完成
  「查绑定→建会话→写绑定」，否则双击或两个标签页会留下孤立的空会话。§3.2 的意图（不为导航发送自动消息、
  不代客户端持有引用）仍然成立。
- 依赖：`@deepseek-ai/dsh-storage-domain@0.2.0-rc.2` 与 `zod@4.6.7`（与运行时同版本；升级 DSH 时须同步）。
  绑定记录用领域 schema 校验，介质由 base 层的 storage-domain 路由到 json 后端（`$DSH_HOME/storages`）。
- 构建：client 面已拆成多模块，`scripts/build-client.mjs` 现在把 tsc 产出的全部模块打进
  `window.__ModuleLoader__.load` 的工厂（相对 id 走本地模块表，其余交回平台 `require`）；
  只包入口会让 `require('./store')` 落到平台表上失败——这一条实测踩到过。
- 会话引用：换会话时旧引用不能在 `useEffect` cleanup 里立刻 release——旧 Provider 子树还在树上，
  会抛 `Session reference "…" is released`。改为「退下来 → 等新的一代提交 → 下一轮 effect 释放」
  （`src/client/session.ts`），卸载时延迟一拍释放。
- 决策（补 P0 未决项的一部分）：默认会话 = ensure 建的那个；用户「新会话」只追加到本任务的会话集，
  不改默认、也不把别的任务的会话重绑过来；任务会话标题取任务名。页面会话与草稿仍未实现。
- 第十六轮增量（2026-12-08，**合并主干并收尾**）：
  - 主干推进了 3 个提交（`497d64c` 编译器钉正式版坐标、`4cbb433` Case/任务声明迁入 integration +
    port 解耦、`6bd88a1` 编译器锚点跟随 5.0.1 重发并撤掉 Jackson 覆盖）。已并入本分支
    （合并提交 `5cc9eb1`），分支领先 main 2、落后 0。
  - 合并后重建：`domain/build.sh` 用新锚点（sha256 `19d239a1…`）校验通过，**156 项领域测试全过**；
    `mvn -pl web/server,agent/server -am package` 通过。页面/助手通道换新 jar 重启后，
    V_0_13 升级链执行（`MoveCaseTasksToIntegration.moveCasePackages:true`），存量任务槽完好。
  - 验证：浏览器断言 **10/10**（含会话内确认：审批单摘要 → 确认并执行）、会话链路单独复验
    （真实模型 2 秒回复并引用注入的任务上下文）、插件测试 **29 项**全过、`typecheck` 通过。
  - 修掉一处冗余确认：`declare`（声明已办理）与 `submit`（提交审批）**后端不收备注**，
    界面却让人先填一轮 → 改为无输入动作点一下直达服务端摘要，只剩「确认并执行」；
    审批类（意见进记录）仍保留输入轮。实测：点「声明已办理」直接出摘要、无备注框。
  - 教训：`scripts/rmb-workspace.sh start` 只补没在监听的端口，**换了 jar 不会自动重启**在跑的业务通道。
    换 jar 后要 `scripts/rmb-dev.sh stop && start`（或 restart），否则验证的是旧进程。
- 第十五轮增量（同日，**改正应用边界：工作台不再借用页面通道**）：
  - 删掉 `lib/workspace/human.mjs` 与 `/login`、`/human` 路由，以及工作台里的「登录页面通道」卡片；
    业务写动作全部改走助手通道（新增 `lib/workspace/writes.mjs`）。
  - 落锤改为会话内确认：428 + 服务端摘要 → 界面原样展示 → 「确认并执行」带一次性凭据重试。
    实测：E1002 批准一张真实审批单（摘要含审批单号/申请人/事由/金额/意见/结论），任务消失、
    资金安排出现，无额外登录。
  - 修掉一个自己引入的 bug：拿到摘要时不能收起确认框，否则摘要永远不显示。
  - 测试目录在清理时被我误删（`rm -rf test`，未提交），已按当前边界重建：绑定/上下文 12 项 +
    路由契约 17 项全过，另有 9 项浏览器断言脚本。
- 第十四轮增量（同日，**验证环境可自愈**）：后台作业会被环境回收（这轮已被回收三次：本地假模型、
  DSH 实例、助手通道），掉一个就看不出是功能坏了还是服务没起。新增 `scripts/rmb-workspace.sh`：
  `status`（五个部件 + 两个工作台入口地址）、`start`（缺什么起什么，幂等）、`watch N`（每 N 秒巡检，
  掉的直接拉起）、`stop`。助手通道单独走快速拉起（不经过 `rmb-dev.sh` 的整链等待——它对 `/login`
  的就绪判断会误报，一误报就整链中止）。实测：杀掉 8341 后 8 秒内被发现并拉起。
  注意：脚本里的变量后面跟全角标点要写 `${var}`，否则 bash 会把全角字符吞进变量名（`set -u` 直接报错）。
- 第十三轮增量（同日，**会话直接触发页面导航**）：新增 `rmb_open` 工具与 host 的 `navigate()`：
  白名单三个去处（开新建表单 / 开草稿修改表单 / 选中任务），可带 `form` 预填；host 校验后推
  SSE `navigate`，客户端 `applyNavigation()` 负责选任务、开表单、填初值。
  和「只提建议」分开：`rmb_open` 是导航，`rmb_propose_form` 是建议卡片；两者都不保存、不提交。
  实测：草稿任务页说「修改金额到 4000 元」→ 表单直接打开并预填。
- 第十二轮增量（同日，**session 与表单联动**）：新增 `rmb_propose_form` 工具 + 提案槽
  （`proposeDraft` / `settleProposal`）+ SSE `draft-proposal`；客户端在开表单时自动建**页面会话**，
  收到本会话的提案就渲染卡片，「采用」只改本地表单。提案只认事由/费用归属/金额三个字段，
  金额要过十进制校验；不写业务、不提交。实测真实模型从「北京出差，3500 元」直接填满表单。
- 第十一轮增量（同日，**让工作台能走完备用金申请全流程**）：
  - 新增应用生命周期路由（人的会话）：`GET /rmb/workspace/applications/options`、
    `POST /applications`（建草稿）、`PUT /applications/<id>`（改稿）、`POST /applications/<id>/revise`（驳回后修订）、
    `POST /applications/<id>/abandon`（作废，必填原因）、以及确认通道新增 `submit`（提交审批）。
  - 客户端：左栏「+ 新建备用金申请」→ 表单（事由、费用归属下拉、金额、收款账户只读）→ 保存草稿；
    草稿任务的「修改草稿 / 提交审批 / 作废」三个动作按语义分流（开表单 / 走确认 / 就地填原因）。
  - 未登录时不再只报错：主列常驻「登录页面通道」卡片，点新建申请会记住意图，登录后自动把表单打开。
  - 没接入的动作（报销填报的选票/配对、资金匹配等）在界面上**灰掉并说明原因**，不再是点了没反应的死按钮。
  - 实测（两个实例：E1001 申请人 5810、E1002 审批人/出纳 5801）：新建 2222.00 草稿 → 提交审批 →
    E1002 批准 → 资金安排（待声明）出现 → 声明已办理 → 进入「资金安排（待匹配）」。
    每一步都是页面交互，零控制台异常。
  - 仍未接：报销填报（advanceFiling 的选票/配对编辑器，属 UC-02-02）、结清/退款（UC-01-03）、资金流水匹配。
- 第十轮增量（同日，**按产品反馈改界面**：去掉调试视图、确认不再跳页）：
  - 详情不再用「后端事实（原样）」的键值表，改为**按对象类型渲染**（`src/client/renderers.tsx`）：
    备用金审批、报销审批、资金安排、备用金申请、结清各自给中文标签与格式化金额/时间；
    不认识的类型只说「还没有对应的表单视图」，不把驼峰键名倒给用户。任务壳卡片也去掉
    「办理对象 advanceApproval #4」「事实时间」这类词，只留类型/来源/生成时间 + 一句读取时间。
  - **工作台内确认**：新增 `POST /rmb/workspace/login` 与 `POST /rmb/workspace/confirm`
    （`lib/workspace/human.mjs`）。员工输密码 → host 代持页面会话 → 确认前重读详情核对
    actions 与 objectId → 用人的会话落锤；账号不一致 403、未登录 401、动作已失效 409。
    已实测批准一张真实审批单（单据转 awaitingFund，工作台自动刷新）。边界见 §4 修订。
  - 顺带修掉两处只有真跑才暴露的问题：确认端点的 `@RequestBody` 必须带 `{"comment":""}`（空意见也要发）；
    审批意见后端必填，界面先拦。
- 第九轮增量（同日，**把 P5.2 的成功分支跑通**）：给 E1002 签了一张带 `confirm` 的临时令牌，
  并临时用 `RMB_AGENT_DEV_CONFIRM=true` 起助手通道（**仅用于验证「工具写成功→通知→刷新」这条链路，
  不是产品路径**，验完立即撤掉，回到 read/propose + `confirmation: page`）：
  - 让助手批准审批单 3 → 单据变成 `awaitingFund` / `approvalOutcome: APPROVED` / 意见「同意」；
  - 工作台**没有手动刷新**：审批任务从左侧消失、新出现的「资金安排待办理」补进来、选中态回落概览；
  - 同样的链路第一次跑时抛了 `Session reference … is released`：SSE 刷新与对话子树收尾撞在同一拍，
    同步 release 被还没卸干净的子树读到。修法是把「退下来」的引用延后一个宏任务再释放
    （`src/client/session.ts`），重跑后 **零异常**。
- 第八轮增量（同日，**P4 + P5 主体落地**）：
  - P4.1 上下文注入：`lib/workspace/context.mjs`（会话→任务上下文仓库 + 渲染）＋ `index.js` 在
    `agent/created` 里给该 agent 注册 `rmb:task-context` 段（order 8500、同步 provider、空串即不注入）。
    真实模型实测：问「我现在正在处理哪一条任务」→ 直接答「审批单 #1（taskId 2）…」，并按要求先
    `rmb_work` 复核；不再是上一轮那句「你说的『这条』指哪条」。
  - P4.2 写范围校验：四类与任务一一对应的落锤（approve/reject/approveFiling/rejectFiling）先比对
    绑定任务的办理对象；越界直接拒绝，不打到后端。真实模型实测被拒，单据状态未变。
  - P5.1 人类确认入口：`select` 带 `confirm`，按钮落到页面通道（`RMB_WEB_BASE`），点开即 `/login`——
    人类身份挡在最前面。
  - P5.2 变化通知：`/rmb/workspace/events`（SSE）+ 工具写成功后 `publishWrite`（按会话反查绑定再广播
    `taskId`）；客户端订阅后重读详情、刷新清单。
  - P5.3 重新核验：`focus` / `visibilitychange` 重读清单与详情；实测「人类在页面批准 → 工作台回前台
    自动刷新 → 已结束任务消失、选中态回落、新出现的资金安排任务被标注未接入」。
  - 测试：`node --test` 27→30 项（含注入文本、两种 actions 形状、越界落锤、SSE 事件与断连）。
  - 仍未做：P4.3 草稿提案/定位（等 P3 表单渲染器）、完全内嵌确认（保持不做）、令牌过期实跑。
- 第七轮增量（同日，**真实模型**）：按用户要求改用 DSH 已配置的 DeepSeek key——隔离 home 里用
  **软链**指向 `~/.dsh/.credentials.yaml`（不复制密钥），并给进程 `ALL_PROXY/HTTPS_PROXY`
  （`dsh-http-proxy` 会把出站请求走代理、loopback 直连）。真实模型一轮 6 秒、3 步工具，
  读回的正是真实两张审批单（3500.00 / 2180.00、PENDING、actions=approve/reject、
  blockedReason 为空、confirmation=page）。
- **真实模型暴露的 P4 缺口（已确认，未修）**：模型不知道面板当前选中哪条任务。
  它只靠 `rmb_work` 读出两条待办，然后反问「你说的『这条』指哪条」。这不是 bug 而是没做——
  §3.3「按 `agent.session.id` 读绑定、把稳定任务身份放进 prompt section」属于 P4，
  目前 host 只持久化绑定，没有向会话注入任务身份。deck 第 10 页与 §12 都按这个口径写。
- 第六轮增量（同日，**改跑真实通道**）：上一轮用 stub 助手通道，是因为当时没有构建产物；
  这一轮补齐了真实链路——`domain/build.sh`（编译器要从 `domain/tools/edl-compiler.jar` 取，
  VS Code 扩展自带的那个落后、会把 `command/input` 文法报成语法错）→
  `mvn -pl web/server,agent/server -am package` → `scripts/rmb-dev.sh`（PostgreSQL 5740 /
  页面通道 8340 / 助手通道 8341）→ E1001 登录后真实提交两笔备用金申请 →
  用 E1002（审批人）签发的令牌跑工作台。
  真实通道下浏览器断言 **19 项全过**：真实待办（taskId 2/4）、真实详情
  （申请人张三、3500.00 CNY、第 1 轮、financeApproval、PENDING）、两条任务两个会话、
  重启后绑定不变（`session-6c310fbb…`）、会话里一问一答。stub 模式 21 项保留，
  用来覆盖真实数据里造不出来的分支（未支持任务类型、无权限阻断）。
- 仍未用真实模型：本机没有可用的 API key，`test/support/stub-llm.mjs` 按 Anthropic Messages SSE
  协议回固定文本，只证明交互链路；它不编业务事实。这一条在 slide 与 README 里都标明。
- 第五轮增量（同日，验证与演示）：`test/browser/verify-workbench.mjs` 从 19 项扩到 **21 项**，
  新增「在右侧原生会话里发一条消息、等回复落地」——用 `test/support/stub-llm.mjs`
  （按 Anthropic Messages SSE 协议回固定文本的本地假模型端点）跑通整条链路，
  证明嵌在业务面板里的会话是活的，而不只是挂上了一个 `SessionProvider`。
  假模型不编业务事实，回复里明确说事实只从 `rmb_*` 工具读。
- 出 slide 时发现并修掉的真问题：`sidebar` 上重声明的会话列里，历史下拉被 composer 盖住
  （`.rmb-chat-head` 需要 `position: relative; z-index`）；同一分钟新建的会话在历史里
  同名（改为「新建会话 N · HH:MM」）。这两处都是「静态三栏看着对、真用起来才发现」的接缝问题。
- 演示材料：`design/agent-driven/workspace-p2-verification.pptx`（14 页，页面证据全部
  来自本轮真实运行；截图按 2 倍像素抓取后裁切，避免投影上字太小）。
- 复验命令：
  - 单元与契约测试：`cd app/agent/dsh && pnpm test`（21 项）。
  - 真实组合：`node test/support/stub-backend.mjs --port 8341`（stub 助手通道）+
    `DSH_HOME=/tmp/rmb-ws-verify dsh --profile rmb-workspace --port 5801 --no-open` +
    `chrome-headless-shell --remote-debugging-port=9333 --no-sandbox …` +
    `node test/browser/verify-workbench.mjs --url '<dsh web 打印的地址>'`。
  - 本地开发实例仍是 `DSH_HOME=$PWD/.dsh-home dsh --profile rmb-workspace --port 5799 --no-open`。

**未完成（下一步）**

- 真实 Java 助手通道联调：本轮的验证用 stub 后端（只实现 `me`／`work`／`work/:id`），
  真实权限、任务状态迁移与 `blockedReason` 的真实取值都还没跑过。
- 窄屏会话列折叠/浮层（V16 仍不过：900px 下会话列固定 320px，只有手动「收起会话」）。
- 页面会话范围（V10）、未保存草稿（P3 余项）、上下文注入与结构化协作（P4）、办理闭环（P5）。
- 观察过一次 `renderSlot('settings.trigger') from a disposed registration`（`sidebar.settings`
  重声明接缝，重新加载后出现），未能复现；下一轮把「卸载残留」纳入固定检查项。


### P2 起手清单（下一轮直接照此开工）

- **host 侧**：`app/agent/dsh/src/host/` 下新增 `binding.ts`（storage-domain 域 `rmb-task-binding`，记录 `{ serverNamespace, accountId, taskId, fingerprint, sessionId, createdAt }`，键 = 三元组）、`ensure.ts`（串行化 ensure，指纹不符即重建）、`remote.ts`（`workspace.ensureTask`／`workspace.getBinding`／`workspace.taskList`／`workspace.taskDetail`）。
- **client 侧**：把 `acquireSession()` 从 `sessions.create()` 换成 `remote.ensureTask(taskId)` 返回的 `sessionId`；任务列表替换 `TASKS` 常量，先只接 `GET /api/agent/work`。
- **验收**：V01（首次选任务不自动发 prompt）、V04（重启后恢复绑定，指纹不符不沿用）、V06（并发 ensure 只建一个会话）。
- **注意**：`sessions` 必须在 `inject` 里；host 侧新增服务同样要声明 `inject`，Remote 注册走 Typert 的声明/生成链路，不能只注册 Cordis Service。

---

## 10. 交接（2026-12-08，本分支已并入 main）

**已完成**：P0 裁决、P1 三栏骨架、P2 host 绑定与真实数据桥、P3 的真实清单与按类型详情渲染、
P4.1 上下文注入 / P4.2 写范围 / P4.3 导航与提案、P5 会话内确认与事实刷新、验证环境脚本与证据；
本轮另完成 §10 第 1 项（按对象类型的可编辑表单，见 §11）。

**下次从这里继续**（按优先级）：

1. ~~**P3 余项：按对象类型的表单**~~ **已完成（2026-12-08）**：字段白名单收敛到 host 的
   `lib/workspace/forms.mjs`，经 `GET /rmb/workspace/forms` 交给客户端渲染；目前只登记
   `expenseApplication`（后端唯一有写契约的类型），其余类型如实显示「没有可编辑表单」。
   P4.3「显式发送草稿」也已补上（见 §12）。
2. ~~**报销填报（`advanceFiling`）**~~ **已完成（2026-12-08）**：选票/配对/明细编辑器已接入，
   契约与校验在 host（见 §13）。
3. ~~**结清/退款（`advanceRefund`）与流水匹配（UC-13-02）**~~ **已完成（2026-12-08）**：
   `initiateRefund` / `declareRefund` / `matchAuto` / `matchManual` 已接入，配一个流水核对编辑器（见 §14）。
4. **D11 代理身份**：现在的会话内确认**不是人证**（令牌持有者也看得到凭据）；
   要做真正的人证就落 D11（agentToken + 代表员工的 confirmationHandle）。
5. **deck 已落后于代码**：`workspace-p2-verification.pptx` 的截图是 P4 之前的，
   且当时还有「登录页面通道」卡片（已删除）；需要重拍。
6. **窄屏会话列**（V16）：≤1180px 固定 320px，只有手动「收起会话」。
7. ~~**令牌过期处理**~~ **已完成（2026-12-08）**：401 被标为 `token.invalid`、界面横幅提示重签，
   `scripts/rmb-workspace.sh reissue` 负责重签并重启；安装产物交付也已验证（见 §15）。

**验证环境**（本 worktree 的槽位端口，`scripts/rmb-slot.sh` 计算）：

- 共享库 PostgreSQL 5740、页面通道 8340、助手通道 8341（**启动时带 `RMB_AGENT_CONFIRM_IN_CHAT=true`**，
  否则工作台内的落锤会被拒为「确认只能在页面通道」）；
- 两个工作台实例：E1001 张三（5810）、E1002 李四（5801），各自一份隔离 `DSH_HOME`；
- `scripts/rmb-workspace.sh status|start|watch N|stop` 管这五个部件，`status` 会打印**已验证**的入口地址；
- 浏览器断言：`node app/agent/dsh/test/browser/verify-workbench.mjs --url '<地址>'`（需先起 headless Chrome 9333）。

## 11. 按对象类型的可编辑表单（2026-12-08）

**做法**：字段白名单原先散在三处（保存 `materialOf`、导航预填、提案 `proposeDraft`），
客户端 bundler 又不能与 host 共享运行时模块（`scripts/build-client.mjs` 只认 `src/client` 的 tsc 产物），
所以规格由 host 拥有：新增 `lib/workspace/forms.mjs`（唯一白名单），经 `GET /rmb/workspace/forms`
交给客户端；客户端 `src/client/object-form.tsx` 按规格渲染，`src/client/application-form.tsx` 删除。

- **登记原则**：只有后端真有写契约的类型才登记。今天只有 `expenseApplication`
  （`MaterialRequest(purpose, costCenter, amount)`）；没登记的类型不猜字段，界面如实说明。
- **目标类型由 host 定**：提案与导航预填都按「会话绑定任务的对象类型 / 可新建的类型」解析，
  绑定的类型没有表单就 409（`no-editable-form`），没绑任务的会话不能开「修改」表单。
  `proposeDraft` / `navigate` 因此变成异步（要按绑定补读一次详情），两个工具改为 `await`。
- **写通道仍按类型分派**：客户端只认 `expenseApplication` 的保存端点，其余类型在 store 里拒绝。
- **动作入口按规格闸门**：`update` / `revise` 只有在该对象类型有规格时才可点，避免别的类型打开一张假表单。
- **构建卫生**：`build-client.mjs` 先清 `build/client`，删掉/改名的模块不再被打进 `lib/client.js`。

**验证**：`pnpm test` 36 项全绿（新增 `/forms`、保存白名单、提案/导航按类型解析与拒绝）；
`pnpm typecheck` 干净；`pnpm build` 6 个模块。浏览器探针（stub 助手通道 + headless Chrome）确认：
左栏「新建」入口与表单字段/候选/只读项都由规格生成；金额校验与保存按钮按规格；草稿任务预填来自对象事实；
提案卡片按规格显示字段名，采用时仍只填没动过的项；审批任务与未接入类型都没有表单入口；控制台无错误。

**遗留**：
- 表单只覆盖 `expenseApplication`；`advanceFiling` 等类型要先有后端写契约才能登记规格。

## 12. 显式发送草稿（2026-12-08）

**做法**：按 §3.4「草稿交给助手 = 任务／对象、用户选定字段、未保存标识 → 作为本次明确发送的内容，
不自动上传整个表单」。契约与校验都留在 host，客户端只负责选字段与送正文。

- **host 新增 `POST /rmb/workspace/drafts/send {sessionId, objectId, fields}`**（`routes.mjs`）：
  对象归属按会话绑定核对——`objectId` 必须就是这条会话绑定任务的办理对象（不符 409 `object-not-bound`），
  没绑任务的会话不能发某个任务的对象（409 `session-not-bound`），新建表单（`objectId` 为空）按可新建的类型；
  字段走同一份 `cleanFields` 白名单，一个字段都没选（或选中的都为空／格式不对）就 400 `empty-handoff`；
  绑定的对象类型没有可编辑表单时 409 `no-editable-form`。
- **正文由 host 生成**（`handoffText`）：写明对象（新建的写「还没保存，系统里没有这条单据」）、
  只列选中的字段（按规格标签）、并带 `【员工从工作台表单发来的草稿 · 未保存】` 标识与
  「其余字段他没有发，不要当他的意思」「不要自行保存或提交」两条约束。浏览器不自己拼措辞。
- **客户端**：`object-form.tsx` 增加「把草稿交给助手」区块——按规格列出**全部字段的复选框，默认一项都不勾**，
  按钮文案带计数与「（未保存）」、0 项时禁用；`api.ts` 的 `sendDraftHandoff` 拿到 host 的
  `handoff.text`；`index.tsx` 的 `sendDraft` 先 `await reference.ready`，再
  `beginSubmission({mode:'queue', text, attachments: []})` 拿 `requestId`，随后
  `prompt([{type:'text', text}], 'queue', undefined, requestId)`——只有 prompt 抛错才 `handle.abandon()`。
- **回执按 host 实际发出的字段写**：`已发给助手（未保存）：…；没发出去（空或格式不对）：…`，
  不假装勾了的那项发出去了。

**验证**：`pnpm test` 38 项全绿（新增两条：只发选中字段＋正文带未保存标识＋对象归属/空交接被拒；
没绑任务的会话只能发新建表单、绑定的类型没有表单就拒）；`pnpm typecheck` 干净；`pnpm build` 6 个模块。
浏览器探针（stub 助手通道 8391 + DSH 5891 + headless Chrome 9333）确认：默认 0 项且按钮禁用；
只勾「公务事由」时 host 只收到并只发出这一项；勾了格式不对的「申请金额」时 host 丢掉该项、回执如实说明；
改草稿（任务 102／对象 9002）走对象归属核对；三次调用均 200，正文确实出现在会话里，控制台无错误。

**边界与遗留**：
- 「未保存」靠正文与按钮文案表达，`unsaved: true` 只在 host 响应里，没有独立的协议字段。
- 探针实例没配模型，正文进会话这一步已实测；模型是否消费它取决于实例配置。
- 助手侧仍应只提建议（`rmb_propose_form`）或开表单（`rmb_open`），不自行保存/提交；
  这两个工具在 `skills/rmb-agent/SKILL.md` 里还没有说明（见 §10 待办）。

## 13. 报销填报编辑器：选票 / 配对 / 明细（2026-12-08）

**做法**：三个写入口各有各的语义，不能混成一个「保存」——**选票**（把票据选入/移出本单）立即写后端
（会占用或释放票据，别人也看得见）；**配对与明细**是整单替换，只在点「保存整单」时写；
**提交**不在编辑器里，它仍是落锤，走确认通道。契约与校验都落在 host。

- **host 侧**（`lib/workspace/filing.mjs` + `routes.mjs`）新增五条路由：
  `GET /rmb/workspace/filings/<id>/editor?sessionId=`（单据事实 + 本单消费 + 候选票据）、
  `PUT /filings/<id>/lines`（整单替换明细与行级配对）、
  `POST /filings/<id>/evidences/<invoiceId>/select?sessionId=`、
  `DELETE /filings/<id>/evidences/<invoiceId>?sessionId=`（sessionId 走查询串，DELETE 不带体）、
  `POST /filings/<id>/abandon`。
- **归属核对**（`requireFilingTarget`）：会话必须绑定任务（409 `session-not-bound`）、
  绑定任务的办理对象类型必须是 `advanceFiling`（409 `not-a-filing`）、
  单号必须等于绑定任务的办理对象（409 `object-not-bound`）。
- **候选由 host 判**：本单消费按 `entry.filingId === orderId` 过滤（领域要求消费与本单同属一张报销单）；
  票据的 `occupied` 把本单自己占的也算进去，所以「能不能选入」由 host 用「是否已在 `filing.selectedInvoices`」
  ＋ 状态是否已准入 ＋ 是否被别的单占用」判定，并在不可选时给出原因（界面不自己判一遍）。
- **形状在 host 归一，业务拒绝原样透传**：host 只管数组、正整数 id、金额必须是十进制字符串
  （数字会过 JS 浮点，直接 400 `bad-amount`；空串归一成 null = 沿用消费金额）；
  `INVOICE_NOT_SELECTED` / `ENTRY_REUSED` / `LINE_REQUIRED` 这类拒绝由后端给，host 以 `business-rejected` 透传。
- **池读不到就如实降级**：agent 通道的 entries / invoices 池按 `reimbursement.fileDirect` 授权，
  而报销填报要的是 `fileAdvance`；只有后者的令牌会拿到 403。host 返回 `{ ok: false, message }`，
  编辑器此时只允许在本单已选票据之间配对、不冒充空清单。
- **自己的写不再把自己重读一遍**：工作台发起的写，通知带 `origin: 'workbench'`；浏览器已从返回值
  拿到新事实，不再按 SSE 重载（否则会冲掉未保存的草稿行）。助手/工具的写没有 origin，客户端重读编辑器。
- **办理区只留提交与作废**：选票、配对、保存这 5 个动作由编辑器承担，办理区隐藏它们
  （配对随整单保存写，单独调 pair/unpair 会被下一次整单保存冲掉）；明细有未保存改动时提交按钮置灰并写明原因。
- **客户端**（`src/client/filing-editor.tsx`）：三块「已选入本单的票据 / 明细行 / 候选票据」；
  本地只挡拼不出来的输入（没选消费、金额不是大于零的十进制数），后端一定会拒的情况（某行还没配票）
  只作提醒不拦截；票据被移出本单后，草稿里对它的配对跟着消失（后端已解除行级配对）。

**验证**：`pnpm test` 44 项全绿（新增 6 条：编辑器事实与可选项、归属核对三种拒绝、保存整单的形状与业务拒绝透传、
选票/移出与 `origin=workbench` 通知、池 403 如实降级、提交走确认通道与作废必填原因）；
`pnpm typecheck` 干净；`pnpm build` 7 个模块。
浏览器探针（stub 助手通道 8391 + DSH 5891 + headless Chrome 9333）20/20：选入票据立即生效并提示未配对、
加行选消费配票据、未保存时挡掉提交、保存整单后按后端事实重置（合计 450.00 / 2 行）、
提交先给服务端摘要再执行、页面里没有助手通道令牌、控制台无错误；三个进程已杀、端口已释放。

**边界与遗留**：
- 池读权限（`fileDirect`）与填报权限（`fileAdvance`）不一致是后端口径，是否为填报单独开池读权限需后端裁决；
  本轮只做如实降级，不在前端绕过。
- 整单保存后行 id 会变（后端先删后加），编辑器不缓存行 id。
- 会话内确认仍不是人证（令牌持有者看得到凭据），见 §10 第 4 项。

## 14. 结清/退款与流水匹配（2026-12-08）

**做法**：沿用「契约与校验在 host、客户端只出形」的分界。三类落锤共用确认通道，
新增一个**流水核对编辑器**承担勾选与净额前置试算；匹配的数组形状（`statementIds`）只在 host 归一。

- **host 新增 `lib/workspace/matching.mjs`**：`FUND_ARRANGEMENT` 对象类型、`arrangementIdOf`（正整数）、
  `requireArrangementType`（非资金安排 409 `not-an-arrangement`）、`statementIdsOf`
  （必须是非空数组、≤100 笔、每项正整数，去重保序；空选就 400 `bad-statements`——
  一笔都不选只能走自动匹配，这个判断不留给后端）。
- **落锤动作**（`writes.mjs` 的 `CONFIRM_CALLS`）：`initiateRefund` / `declareRefund` 的 objectId
  是**备用金申请 id**（与任务详情给的对象一致）；`matchAuto` / `matchManual` 的 objectId 是资金安排 id，
  人工匹配把 `statementIds` 一起带给后端。动作名与后端 `Actions` 完全一致，host 不另立别名。
- **`GET /rmb/workspace/arrangements/<id>/match?sessionId=`**（`routes.mjs`）：与填报编辑器同一归属口径——
  会话必须绑任务（409 `session-not-bound`）、绑定任务的对象类型必须是 `fundArrangement`
  （409 `not-an-arrangement`）、安排 id 必须等于绑定任务的对象（409 `object-not-bound`）；
  待声明与待匹配两条任务指向同一个安排，所以只比 objectId，不比任务类型。
  安排事实必读（缺 `arrangement.id` 按 502 `backend-contract`）；候选流水经 `pool()` 降级，
  读不到时返回 `{ ok: false, message }`，**不冒充空清单**。
- **候选口径由后端定**：`ARRANGEMENT_NOT_DECLARED`（安排还没声明）是最常见的「读不到」，
  编辑器据实显示原因并保留「重读候选」；此时自动匹配按钮也置灰（没有候选就没有可匹配的组）。
- **净额前置试算只在界面里把反馈提前**：净额＝同方向合计－反方向合计，须等于安排金额；
  金额按十进制字符串转「分」再相加（不走浮点），任何一项解析不了就返回 null、把判定交给后端。
  试算不通过时人工匹配按钮置灰并写明「不等于安排金额」——这与页面通道的口径一致，后端仍是最终判定。
- **客户端**（`src/client/match-editor.tsx` + `store.ts` + `index.tsx`）：
  只在任务给出 `matchAuto` / `matchManual` 时读取编辑器（待声明任务只给 `declare`，不读候选、不摆死按钮）；
  编辑器负责安排事实、候选勾选、「自动匹配 / 人工匹配（已选 n 笔）/ 重新读取」；
  两个匹配按钮直接进入确认通道（先看服务端摘要，再点「确认并执行」），
  `pendingStatementIds` 由面板保存，重试时带回同一组流水；办理区隐藏这两个动作并提示去上方编辑器操作。
- **失败的退款 / 重复发起也如实说明**：`initiateRefund` 只在服务端仍给出该动作时才能点；
  发起成功后服务端不再给这个动作，再点就是 409 `action-not-offered`，host 不替它猜状态。

**验证**：`pnpm test` 50 项全绿（新增 6 条：资金侧任务详情与动作、编辑器归属/形状与候选降级、
自动匹配 428→200、人工匹配形状拒绝＋净额业务拒绝透传＋`statementIds` 原样到后端、声明已办理与
退款方向无声明动作、退款发起与声明各走确认通道且落锤后动作消失）；`pnpm typecheck` 干净；
`pnpm build` 8 个模块（含 `match-editor`）。
浏览器探针（stub 助手通道 8391 + DSH 5891 + headless Chrome 9333）24/24：
待匹配任务出现编辑器（安排 #9502 / 600.00 / 3 笔候选，标出同方向与反方向）、
未勾选时人工匹配禁用、勾满三笔后净额试算 800.00 − 200.00 ＝ 600.00 等于安排金额、
点人工匹配先出服务端摘要（含 3 笔）再落锤并转为已匹配；
余额任务发起结清退款（摘要带 1,200.00）→ 退款待办声明已办理后动作消失；
待声明任务先声明、随后出现编辑器且净额不等于安排金额时明示并挡住人工匹配；
页面里没有助手通道令牌、控制台无错误；三个进程已杀、端口已释放。

**边界与遗留**：
- **V7 解除匹配没有任务锚点**：匹配组不是任务，工作台目前没有「匹配列表」入口，
  所以 `releaseMatch` 仍未接入；要接先要有按匹配组列出的读模型与入口。
- **退款方向的声明不走出纳端**：后端对退款安排直接 403 `REFUND_DECLARATION_BY_OWNER_ONLY`，
  退款只能由借款员工在结清页声明；
  工作台对这类任务只显示卡点、不提供 `declare`，宿主也不代它造动作。
- **「继续报销」（`createAdvanceFiling`）仍无 host 写通道**：按钮保持灰态并提示去页面通道，
  它需要后端一个「按余额开新报销单」的写契约才能接。
- 净额试算是显示级的提前反馈，不是放行门禁；后端对净额、流水占用与组内冲突的判定不变。
- 会话内确认仍不是人证（令牌持有者看得到凭据），见 §10 第 4 项。

## 15. 令牌过期与安装产物交付（2026-12-08）

**要解决的问题**：令牌默认 15 分钟即失效，而一次办理会话很容易跨过；此前界面只会说「后端未就绪」，
看不出是令牌过期。另一处空白是只验证过源码目录启动，没验证 `pnpm pack` 的安装产物能否真正跑起来。

**令牌失效的做法**

- host 把任何 401 归一成 `agent-token`，消息带「重新签发令牌并重启 DSH 实例」提示；
- `/rmb/workspace/status` 始终返回 HTTP 200：失败时 `ok:false`，并在 `token.invalid = true` 标出
  （过期与撤销都走 401，不去猜具体原因）；
- client 的 `fetchStatus()` 不再把 `ok:false` 当传输失败，而是取回状态、由横幅区分
  「令牌失效」与「后端未就绪」；令牌失效横幅给出两步指引（页面通道重签 → 重启实例）；
- 会话空闲卡与回到页面前的刷新也会重新取状态，避免后台过期后继续拿旧结论；
- `scripts/rmb-workspace.sh reissue [E1001|E1002|all]`：停实例（含强制收尾）、清缓存令牌、
  登录页面通道重签、重启；令牌仍只进进程环境，不进页面、URL 或日志。

**安装产物的做法**

- `pnpm pack` 的 tarball 含 `index.js`、`lib/client.js`、`lib/workspace/`、`skills/`、patch；
  `package.json` 的 `files` 与 `exports`（含 `./client`）覆盖这些入口；
- 在一份独立 `DSH_HOME` 里 `dsh plugin --profile <p> add <tarball>` 安装，依赖在 1 秒内解析完成
  （`@deepseek-ai/dsh-storage-domain@0.2.0-rc.2`、`zod@4.6.7`），不依赖源码目录。

**验证**

- `pnpm test` 51 项全绿（新增令牌失效一组：status 标 `invalid`、业务路由 401 带重签提示、
  confirm 401、status JSON 不含令牌）；`pnpm typecheck` 干净；`pnpm build` 8 个模块；
- stub 后端 + 独立 profile + headless Chrome 探针 6/6：安装产物能渲染任务清单（含资金侧任务）、
  host 路由身份正确、页面里没有助手令牌、`expire()` 后出现「助手令牌已失效」横幅与重签指令、
  运行期间无 console 错误；探针结束后进程与端口全部释放。

**边界**

- 重签是人工两步（重新签发 + 重启实例），没有页面内续期；这是刻意的——续期端点会让令牌在
  host 之外获得第二次生命；
- 令牌失效期间读也会被拒，界面不缓存旧事实冒充最新；
- 这仍不构成人证（D11），见 §10 第 4 项。
