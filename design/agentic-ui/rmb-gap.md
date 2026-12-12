# RMB 现状 → 框架契约：差距清单

日期：2026-12-12。**只列不迁**：本轮没有搬 RMB 任何代码，也没有改 `app/agent/dsh` 与 `app/agent/server`。

依据：`app/agent/dsh/lib/workspace/` 的文件职责与 [design/agent-driven/README.md §4](../agent-driven/README.md) 的接缝表。
**未逐行核对实现细节** —— 每项在迁移前必须回到代码复核；本清单是迁移的起点，不是迁移方案。
契约侧的权威见 [app/agent/framework/README.md](../../app/agent/framework/README.md)。

## 1. 可平移（已是通用件，机制可直接承接）

| RMB 现状 | 契约落点 | 备注 |
|---|---|---|
| `surfaces.mjs` 的派生函数 | `registry.mjs`：`validateRegistry` / `toolNameOf` / `parametersOf` / `describeSurface` / `uiToolSpecs` / `surfacePromptSection` | 派生已是纯函数；迁移主要是把 RMB 专用登记换成域登记 |
| `forms.mjs` 的部分 / 整单清理 | `draft.mjs`：`cleanDraft(..., 'partial' \| 'whole')` | 语义一致；字段声明改为通用 `FieldSpec`（见 §2） |
| `binding.mjs` + `ensure.mjs` 的绑定与串行 | `host.mjs`：`ensure` / `attach` / `createKeyedQueue`，存储落 `HostPort.store` | 键为 `namespace\0accountId\0taskId`；按会话反查必须带身份范围 |
| `confirmations.mjs` 凭据仓 | `host.mjs`：`stashConfirmation` / `takeCredential` | 句柄一次性、TTL 120s、绑定 `session + action + targetKey`；凭据只留 host 内存 |
| SSE 与心跳 | `host.mjs`：`eventsRoute`（`data:` 帧 + 25s `: ping`） | 框架直接写 `res`，因此要求宿主交出原始 `req`/`res`（见 §4） |
| `navigate` / `navigate/ack` 去重 | `host.mjs`：`navigationCommands` + `ackNavigation` | 回执状态 `applied / inactive / unavailable / conflict` |
| `workspace-config.mjs` | `createAgenticHost({ workspace })` | 框架只认一个目录字符串，不认配置结构；配置解析留在宿主侧 |

## 2. 需泛化（机制在，但形状是 RMB 的）

| RMB 现状 | 契约要求 | 泛化点 |
|---|---|---|
| 数字 id（申请、发票、流水…） | 任务 id、对象 id、参数与草稿里的 id 列表**一律不透明字符串** | RMB 适配器在边界与后端互转；契约不假设主键形态 |
| 框架内置的 `target` 枚举 | 领域 `resolveTarget` + `NavigateTarget` | 框架只校验一件事：`scope: 'task'` 的面必须落回会话绑定的任务 |
| `fields` / `actions` 两类草稿 | 通用字段声明 `FieldSpec[]` + `draft.required` | 动作退化为 `enum` 字段；「哪些字段必填」由登记声明，跨字段规则由领域判 |
| `contract.mjs` 的任务形状（`sourceKind` / `declaration` 等 EDL 概念） | `TaskRef` + 领域 `fingerprintOf` | 哪些字段构成任务身份是领域判断，框架不内置 |
| `CONFIRM_CALLS` 动作表 | 领域 `execute` + `tasks.detail` 的 `actions` | 可办动作由后端裁决；框架与模型都不从状态推断 |
| `context.mjs` 的 `FACT_KEYS` | 领域 `renderContext`（缺省由框架渲染通用段） | 事实原样透传，框架不挑字段、不推算派生事实 |
| 提示段里的业务部分 | 领域自己注册 prompt 段 | 框架只派生「界面即工具」与「当前任务」两段 |
| 工具白名单里混着 RMB 工具清单 | `HostPort.tools.restrict` 收窄到「只读工具 + 派生工具」 | 领域工具只能通过 `adapter.readTools` 进入；框架没有注册写工具的入口 |

## 3. 留领域（不进框架）

- 业务读写路由（`/applications`、`/invoices`、`/filings` 等）—— 领域自己注册，框架路由表里没有它们；
- 业务只读事实工具 —— 作为 `adapter.readTools` 接入，工具名与入参由领域给；
- `writes.mjs` 的动作映射、`matching.mjs`、`filing.mjs` —— 业务规则与落锤实现；
- 确认摘要内容 —— 由业务后端生成，框架只摘凭据、换句柄、注回；
- 身份与令牌配置（助手通道 Bearer、页面通道签发）—— 宿主与部署侧；
- 业务提示段（`SKILL.md` 的业务部分）—— 领域侧维护。

## 4. 契约侧的缺口（写 DSH 适配器时必须回答）

1. **工作区文件读取**（`documents.*`）目前没有端口落点：它是宿主能力，还是要补一个端口？本轮未定。
2. **原始流要求**：框架自己读请求体、写 SSE 与心跳，因此 `HostPort.http.route` 必须交出**原始** `req`/`res`，不能只给解析后的 body。
   这一点是隐含要求，写适配器时容易踩。
3. **存储语义**：框架假设 `KV` 按 key 存整条记录、`entries()` 可枚举、`put` 原子。DSH 的 storage-domain 是否满足（schema 校验与写链）？
4. **工具收窄**：`tools.restrict(allow)` 是否真能收窄模型可见工具面？不能的话「会话只读」就只剩后端门禁。
5. **prompt 段必须同步**：`text(context)` 是同步契约，框架用「最近一次可信身份」规避异步；DSH 侧是否同样同步？
6. **会话对应物**：`session.create({ title, workspace })` 与 `session.currentOf(exec)` 在 DSH 里的对应物与失败模式。
7. **同 prefix 混挂**：领域业务路由与框架路由挂在同一 prefix 时，谁优先、谁负责 404。
8. **11 个面的登记迁移**：`lands` / `appliesTo` / `params` / 草稿形状须逐面复核后重写，不自动搬运。
9. **对象面 / 页面面的事实从哪里读**：`tasks.detail(taskId)` 只覆盖「任务」。`ticket.detail`（object 面）与 `ticket.board`（page 面）
   要展示事实时，契约里没有读取落点 —— 归领域读工具（模型读），还是给壳补一个只读端点？样例壳目前如实显示「只作导航」。

## 5. 迁移的前置条件

- 三个保留能力（业务回执、表单实例与版本、提交幂等）在契约里只有形状；实现前按 [agent-driven §7](../agent-driven/README.md) 评审。
- 迁移按域渐进：先接一个面跑通 `verifyInvariants`，再扩面；任何一处需要改框架，都视为契约缺口，回到 §4 记账而不是在适配器里绕。
