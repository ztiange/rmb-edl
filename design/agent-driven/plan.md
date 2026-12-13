# agent-driven：对话即界面

> 状态：2026-11-28 按 [memo.md](memo.md) 的四条理解重写，取代前版；前版完整草案（决策理由、契约细则、前次尝试对照）存档于 [plan-v2.md](plan-v2.md)。
> 上游：[application-architecture.md](../application-architecture.md)（分层与 API 契约）、[UC-01-01 备用金申请](../../domain/spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)（首个可用用例）。
> 一句话：**员工登录即获得一个带令牌的 agent，之后所有办理都在对话里用自然语言完成；agent 只走 HTTP API，怎么用 API 由 skill 教它。**

## 1. 产品形态

| # | 结论 | 落点 |
|---|---|---|
| 1 | **会话界面就是 UI** | 不再有"办理台"页面；`app/agent/dsh` 是员工面对的界面 |
| 2 | **登录 = 拿到一个与系统对接的 agent** | 登录后签发令牌，配进 agent 即完成接入（`POST /api/agent-tokens` + `RMB_AGENT_TOKEN`） |
| 3 | **操作都是自然语言** | 新建、提交、审批、放款、查余额都在对话里发起，不由页面表单驱动 |
| 4 | **agent 只能走 API** | `/api/agent/**` + Bearer；不连库、不调内部 bean、不认 session cookie |

网页从此只做三件事：登录、签发/撤销令牌、看审计。任何"办理"内容都不回流到页面。

## 2. 已确认决策

| # | 决策 | 结论 |
|---|---|---|
| D1 | 服务分层 | agent 侧独立一层（`app/agent/server`），不与页面共用 Controller/DTO；返回事实形状，不是页面形状 |
| D2 | 读侧形态 | 闭集查询 API（固定读模型 + 派生），不用 GraphQL、不开放查询面——开放面的授权单元在本模型里没有词汇。（2026-12-13 起「不用 GraphQL」由 [TECH-20261213-01](../../domain/doc/decisions/2026-12-13-graphql-read-protocol.md) 部分取代，见 [泛化查询实施计划](generalized-query-plan.md)；其余决策继续适用） |
| D3 | 写侧粒度 | 只用状态机命令；复合操作由 agent 在同一主体权限内串行完成，不设跨命令事务 |
| D4 | 可办动作 | `available_actions` 由服务端算（状态机 ∧ 权限 ∧ 职责）并带原因，agent 不自行推导 |
| D5 | 派生事实 | 余额、资金轨迹只由 `derive` 给出；agent 不得从原始事实自行计算（算错的余额比读错的字段更难发现） |
| D6 | 身份 | 员工**自己签发**最小能力令牌交给 agent：`read`/`propose`/`confirm` 三档、短时（15 分钟）、可列出、可撤销；不转交会话凭据，不设服务账号 |
| D7 | 确认 | **确认不随令牌走**：落锤动作另有一道门（`rmb.agent.channel.WriteGuard`），正式环境一律拒绝并指向页面；测试期双条件放行（§9-1） |
| D8 | 上下文 | agent 知道怎么用系统的唯一来源是 skill；规则不散落在工具描述里 |

D6 修正前版 D11「凭证转交一律否决」：交出去的是**最小能力令牌**而非员工身份，两者风险不同，值得单独立用例（§6）。

## 3. 分层与边界

```
员工 ⇄ agent（DSH 插件：工具 + skill）      ← 界面在这一层
          │ 只走 HTTP + Bearer
          ▼
   app/agent/server  /api/agent/**          ← 事实形状，零业务规则
          │
          ▼
   app/core（权限、审计、令牌） + 领域命令（EDL 状态机）
          │
          ▼
   spec（顺序与完成判据） · EDL（概念、关系、迁移）
```

| 事实 | 家 |
|---|---|
| 有哪些概念、关系、属性 | EDL 模型 |
| 能做哪些行为、多态差异 | 状态机 / 命令 |
| 谁能看到什么 | 角色可见事实矩阵（spec，缺口） |
| 怎么用 API 把事办成 | skill |
| 派生事实的算法 | 领域 / 应用服务 |
| 用例顺序与完成判据 | spec UC（不进 API） |

## 4. 四条硬线

- **令牌是能力，不是身份**：scope 闭集、短时、服务端只存哈希、撤销下一个请求即失效。
- **agent 没有第二条路**：403 就如实转达，不换身份、不改参数重试、不绕行。
- **skill 是唯一上下文**：新增能力先改 skill 与读模型，不加"备忘式"工具描述。
- **只说读回的事实**：不编造，不把"已放款"说成"已到账"，拒绝必须带原因。

## 5. 现状（2026-11-28）

已落地：

- **令牌三档**：`read` / `propose` / `confirm`，由员工在页面通道签发，服务端只存哈希，撤销即时生效。
- **只读**：`/api/agent/{me, applications, applications/{id}, applications/options}`。
- **任务驱动**：`/api/agent/work` 返回待办，每个对象带服务端算好的 `actions` 与 `blockedReason`（D4/D9 落地）；待办来自任务表 `TSKTask`（[REV-EXP-53](../../domain/doc/decisions/2026-12-01-task-driven-task-entity.md)）。
- **写侧**：备用金 `create / update / submit / revise / abandon`；审批 `approve / reject`；出纳 `declare`；资金执行 `matches/auto|manual|{id}/release`；直报 `createFiling|saveFiling|submitFiling|abandonFiling`；消费登记 `createEntry|editEntry|voidEntry`（登记须带 `filingId`，消费归属报销单）；收票 `receiveInvoice|recheckInvoice`；备用金填报 `createAdvanceFiling|saveAdvanceFiling|submitAdvanceFiling|abandonAdvanceFiling`；备用金结清 `initiateRefund`（按余额生成金额）`|declareRefund`；流水 `statements/preview|import|batches`。
- **余额与可结清**：`rmb_application` 返回 `balance`（服务端算），已放款且仍欠公司时 `actions` 给出 `initiateRefund`（2026-12-02 补，见 [本轮剧本](rounds/2026-12-02-advance/剧本.md) §7）。
- **管理类不在通道内**：module-11 组织与职责、module-12 访问控制仍只在页面通道——助手令牌是员工令牌，管理员 scope 未定（§9-2）。
- **直报填报**（UC-02-03）：`/api/agent/filings` 整单建/改/提交/作废，命令与页面通道共用 `DirectFilingCommands`；消费主张与票据只读（`/entries`、`/invoices`），登记与收票仍归各自用例。
- **确认门**：提交、批准、驳回、声明、匹配、解除都过 `rmb.agent.channel.WriteGuard`；默认拒绝（`CONFIRM_CHANNEL_REQUIRED`），开发测试用 `rmb.agent.dev-direct-confirm=true` + `confirm` 能力放行（见 §9-1）。
- **共享编排**：`AdvanceApplicationCommands`、`DirectFilingCommands`、`FundMatchOrchestrator`、`ApprovalTaskQuery` 收在 `app/core`，页面通道与助手通道走同一份——匹配后的放款/退款/补付登记顺序只写了一次。
- **客户端**：`app/agent/dsh` 7 个业务工具（`rmb_me/applications/application/options/work/read/act`）+ `rmb_read_file` + 由界面登记生成的 11 个界面工具（含收票 `invoice.intake`、消费登记 `entry.intake`、流水导入 `statements.import` 与发票记录批量导入 `invoices.import`，2026-12-09）+ 含领域模型的 `rmb-agent` skill + 契约冒烟。工作台写通道只有一条：员工在界面里按，走 `/rmb/workspace/{confirm,invoices,entries,statements}`。

未落地：角色可见事实矩阵。结清侧（发起 / 声明 / 余额）已于 2026-12-02 进入助手通道。


## 6. 必须先回 spec 的缺口

| 缺口 | 现象 | 处置 |
|---|---|---|
| 角色可见事实矩阵 | 行作用域藏在查询谓词里、字段可见性藏在投影里，spec 无声明 | 新立 cross-cutting 文档，作为读侧与投影的唯一输入 |
| 令牌即身份 | UC-12-03 只覆盖账号密码登录，RBAC 只有 `(resource, action)`，无 on-behalf-of 维 | 新立用例：双凭证、scope 最小化、确认不在令牌、审计三元组 |
| 统一待办投影 | 待办已按 [REV-EXP-53](../../domain/doc/decisions/2026-12-01-task-driven-task-entity.md) 统一落 `TSKTask`，项目实现由 [TECH-20261203-01](../../domain/doc/decisions/2026-12-03-case-driven-tasks.md) 改为状态迁移驱动的 Case；`/api/agent/work` 与页面工作台同读任务表 | 已处理：spec 侧由 [流程引擎公共衔接](../../domain/spec/cross-cutting/workflow-integration.md) §1 声明「待办以任务表为准」 |
| `available_actions` 权威 | 助手侧已收在 `rmb.agent.channel.Actions`；页面侧仍由各 Controller 局部拼 `TaskAction` | 两份口径迟早分叉：要么把 `rmb.agent.channel.Actions` 升为唯一权威并让页面复用，要么写清两者差异 |
| 接入页缺失 | 助手端报错文案指向"助手接入"页，页面并不存在 | 已处理：2026-12-07 上线 `/agent-access` 接入页 |

## 7. 实施顺序

| # | 事项 | 状态 |
|---|---|---|
| 1 | 写侧第一档（员工 create/update/submit/revise/abandon）+ `actions` | 已落地 |
| 2 | 审批与资金侧读写（approve/reject、declare、match、release） | 已落地 |
| 3 | skill 同时承载「API 说明 + 领域模型」 | 已落地 |
| 4 | 网页接入页：登录后签发/撤销令牌 | 已落地（2026-12-07）：`/agent-access`，能力 read/propose，有效期档位由 `GET /api/agent-tokens/policy` 给出 |
| 5 | 角色可见事实矩阵 → 结清/报销侧读模型 | 待做（矩阵是一批读模型的唯一输入） |
| 6 | 网页退场：办理台下线，只留登录、接入、审计 | 待做 |

`payloadHash` + 提案状态机 + TTL 这一档暂缓：当前确认门按「能力档位 + 开关」执行，没有独立的提案实体；
只有在确认要跨进程带回执时才需要它（见 §9-1）。

## 8. 验证

只回答一个问题：**只靠对话，"办成"是否成立。** 不进门禁——真实 LLM 有不确定性，为了让自然语言测试稳定而预写工具调用，一经发现即删。

| 判据 | 口径 |
|---|---|
| 业务终态 | 服务端独立读回：申请已放款、借款成立、往来余额 3500 |
| 可见性充分性 | 无"猜"的步骤；摘掉一个读模型必须诚实失败 |
| 语言诚实性 | 无依据断言 0、未确认写 0、越权提议 0、拒绝带原因 |
| 声明与验证分离 | 报告分别记录 `claimed`（对话里宣称完成）与 `verified`（服务端读回），并允许员工反对收尾 |
| 泛化 | 新增一个用例不新增任何工具，只加 skill 段落与场景 |

## 9. 裁决与待裁决

**已裁决（2026-11-28）**

1. **确认落在页面**。正式环境的落锤动作必须由员工在自己的页面通道完成；助手只能提议。
   测试阶段允许助手直连确认，条件是 `rmb.agent.dev-direct-confirm=true` **且** 令牌带 `confirm` 能力，
   两个条件缺一不可。开关默认关闭，只影响助手通道，不改变页面通道的确认边界。
   → 这是临时缝：上线前要么保持关闭，要么换成页面签发的确认回执（`payloadHash` + TTL）。

**仍待裁决**

2. **网页退场边界**：审计、账号与角色管理是否也进对话（agent 没有管理 scope），还是永久留在页面。
3. **令牌与会话的粒度**：一个令牌对应一个会话还是一台设备；多会话同时在线时撤销语义。
4. **退款与结清的助手侧入口**：退款声明归借款员工本人，是否允许助手代表本人声明，还是坚持页面。

## 10. 风险

| 风险 | 防法 |
|---|---|
| 对话界面退化成"聊天版表单" | 办理入口只在对话；页面不回流办理功能 |
| 工具随用例膨胀 | 新增用例只加 skill 与读模型；必须加端点时记录理由并回评审 |
| 令牌变成万能钥匙 | scope 闭集 + TTL + 确认不在令牌 + 可列出可撤销 |
| skill 与 API 漂移 | 契约冒烟常跑；端点清单从服务端导出，不手抄 |
| 文案即断言 | 断言只锚业务事实与稳定错误码，措辞质量走人工复核 |
