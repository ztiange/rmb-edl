# 应用工程架构（app / ui / deploy）

> 状态：2026-11-18 与用户讨论确认；2026-12-04 按用户要求固化任务驱动架构与建模检查（§3.2–3.3）。本文是**产品级工程架构**——应用层、前端与部署的形态与纪律；领域概念与模块依赖设计在 [domain/design/](../domain/design/README.md)，需求权威是 [domain/spec/](../domain/spec/README.md) 的用例。
>
> 本文不重复领域设计：模块职责与依赖方向以 [00-architecture §3](../domain/design/modules/00-architecture/00-architecture.md) 为权威，本文只规定它在工程上的落点。

## 1. 已确认决策

| 决策 | 结论 | 依据 |
| --- | --- | --- |
| 总体形态 | 模块化单体 + 前后端分离开发；不上微服务 | 业务单闭环，模块边界已在 EDL 包层面表达 |
| 仓库布局 | 根目录并列 `domain/`、`app/`（内含 `core/`、`web/`、`agent/`）、`deploy/`；spec/doc 随 domain 工程 | 2026-11-18 用户确认；2026-11-28 改为两个平级入口（web / agent）各自独立进程，目录边界跟通道边界 |
| 前端栈 | React + TypeScript + Vite + antd 5 + ProComponents + TanStack Query + React Router | 用户指定 React + antd；ProComponents 经确认 |
| 后端栈 | Spring Boot 4.0.9 + Spring Framework 7.0.10 + Hibernate 7.4.14，JDK 21；spike 已验证（§7.3） | 生成代码即 Spring bean；2026-11-18 spike 通过 |
| 数据库 | MySQL 8 + HikariCP + Hibernate/JPA | 运行时 starter 自带 MySQL 驱动，摩擦最小；用户确认 |
| 鉴权 | session cookie；登录与判定复用域内 `AccountService` / `RbacService` | 内部单体系统，JWT 为过度设计 |
| 外部依赖 | 预算、员工档案、税务校验等 port 本期接 fixture 桩实现 | 用户确认；接真实外部系统另立裁决 |
| 部署 | Docker compose：mysql8 + `rmb-web`（页面通道）+ `rmb-agent`（助手通道）两个进程，同一库 | 用户确认 Docker 服务器；双进程为 2026-11-28 平级入口裁决的必然结果 |

## 2. 工程结构

```
rmb-edl/
├── domain/        # EDL 领域工程（需求、设计、模型、测试），构建发布 rmb jar
├── app/           # 应用层工程：两个平级入口 + 共享接入层
│   ├── pom.xml    # 应用聚合器：core / web / agent
│   ├── core/      # 共享接入层：权限判定、错误契约、审计、助手令牌存储、启动装配
│   ├── web/       # 页面入口（浏览器）
│   │   ├── server/  # 页面控制器 + SPA 静态资源；独立进程，默认 8081
│   │   └── ui/      # React SPA 子工程（非 Maven 模块）
│   └── agent/     # 助手入口（外部 AI）
│       ├── server/  # /api/agent/** + Bearer 门禁；独立进程，默认 8082
│       └── dsh/     # DSH 插件（助手通道的客户端，非 Maven 模块）
├── deploy/        # docker-compose 与 DDL 脚本
└── design/        # 本文：产品级工程架构
```

| 工程 | 职责 | 不做 |
| --- | --- | --- |
| `domain/` | 领域模型与规则的唯一家；`build.sh` 生成、测试并 `mvn install` 发布 `rmb` jar | 不承载 HTTP、会话、页面 |
| `app/core/` | 两个通道共用的接入能力：权限码与判定、错误契约、审计、助手令牌存储；还承载 `app-context.xml` 与共享配置 | 不承载业务控制器，不依赖 `app/web` / `app/agent` |
| `app/web/server/` | 页面通道：页面控制器、页面编排、会话门禁、SPA 静态资源 | 不依赖 `app/agent` |
| `app/web/ui/` | 用例交互呈现；权限点控制菜单/按钮 | 不承载业务规则判定（判定结果来自 API） |
| `app/agent/server/` | 助手通道：`/api/agent/**`、Bearer 令牌校验、事实形状投影 | 不依赖 `app/web`，不复用页面 Controller/DTO |
| `app/agent/dsh/` | 助手侧的 DSH 插件：只读工具 + 交互 skill | 不含业务规则判定，不持有账号密码 |
| `deploy/` | 运行拓扑、环境变量、数据库 DDL | 不含业务代码 |

**依赖方向（Maven 反应堆强制）**：

```
domain  ←  app/core
              ↑        ↑
   app/web/server   app/agent/server     （两个平级入口，互不依赖）
```

- `app/core` 不依赖两个入口；
- `app/web/server` 与 `app/agent/server` 之间没有编译期引用，也没有运行时调用；
- 两个入口都是可执行 jar，各自启动一个进程。

**双进程带来的三条硬约束**（不是选择，是两进程的必然结果）：

1. **同一个数据库**：令牌与业务事实都要跨进程可见。开发运行使用 PostgreSQL（Docker `rmb-postgres:5433/rmb_edl`），测试库仍是 HSQLDB 内存库，生产是 MySQL；
2. **令牌落库**：令牌由页面通道签发、助手通道校验，服务端只存哈希；撤销即时生效（两个进程读同一张表），重启不丢；
3. **启动顺序**：开发种子由页面通道执行（助手通道 `app.dev.seed=false`），双进程联调先起页面通道。

## 3. 应用层（app/）

### 3.1 分层与模块

包按领域模块组织，与 EDL 包一一对应：

| app 包 | 领域包 | spec 模块 |
| --- | --- | --- |
| `app.authorder` | `rmb.domain.authorder` | module-01 费用授权 |
| `app.evidence` | `rmb.domain.evidence` | module-02（UC-16-01 收票与校验准入） |
| `app.reimbursement` | `rmb.domain.reimbursement` | module-02 报销 |
| `app.fundexecution` | `rmb.domain.fundexecution` | module-13 资金执行 |
| `app.accessctl` | `rmb.domain.accessctl` | module-12 访问控制 |

往来结算（`rmb.domain.expenseaccount`）是纯模型能力，无 spec 模块，**不设独立 Controller**；其记账由 authorder / reimbursement 的 AppService 经账户服务编排调用。

每个模块三层：

- **Controller**：HTTP 参数 ↔ DTO 转换、会话身份取用、调用前鉴权；不含业务判断；
- **AppService**：一个用例方法对应一段编排，`@Transactional` 边界在此；跨模块一致性（交易创建、记账、资金事实）由调用方 AppService 协调——落实 [00-architecture §3](../domain/design/modules/00-architecture/00-architecture.md)「跨模块编排归应用层，事务边界与失败恢复归调用方」；
- **生成的 DAO / 服务 bean**：领域规则与状态机的唯一执行者，直接注入使用。
- **流程引擎身份**：`SessionSystemUserService` 从会话账号的 `Account.accountability` 解析当前员工，经组织模块的绑定提供 `CurrentWorkflowParticipant`。工作流把该员工的身份和显示名保存到 `Activity.executerRef`。平台操作日志 `ActivityLogService` 仍注入 `ISystemUserService` 读取账号标识。状态机日志走 `ICurrentLoginUserService`，当前为 NULLIMPL。

### 3.2 任务驱动架构（2026-12-04 基线）

后续涉及待办、审批、状态交接的建模与应用实现以本节为共同参考。这里记录已打通的机制与边界，不替代业务用例或 [领域模块依赖规则](../domain/design/modules/00-architecture/00-architecture.md#3-模块间依赖关系)，也不把尚待裁决的业务分支视为已实现。依据是 [REV-EXP-53](../domain/doc/decisions/2026-12-01-task-driven-task-entity.md) 的统一任务结论、[TECH-20261203-01](../domain/doc/decisions/2026-12-03-case-driven-tasks.md) 的 Case 实现选择及[流程引擎公共衔接](../domain/spec/cross-cutting/workflow-integration.md)；历史记录不改写，当前宿主与入口以以下源码为参照。

**业务动作改变事实，Case／流程据此维护任务；Web 与助手从任务找到业务，不从业务状态拼出待办。**

| 层 | 回答的问题 | 职责与边界 |
| --- | --- | --- |
| 业务实体与 `domain-behavior` | 业务现在是什么状态，动作是否合法？ | 实体命令维护不变量与状态迁移；跨对象协作经既有事件监听和编排，不能用“完成任务”替代业务动作 |
| `case` | 当前状态和条件下，谁还需要办什么？ | 围绕稳定宿主声明任务目标、负责人和激活条件；运行时创建、复用、销办并保留轮次，不另建一套业务状态 |
| `process` | 审批由哪个节点承接？ | 既有提交动作启动流程，节点生成审批任务；`handled by workflow` 只核对流程和节点任务，不重复启动或补派 |
| `TSKTask` 与任务扩展 | 现在有哪些真实任务，归谁？ | Case 与流程共用任务壳、状态、时间和负责人；`CaseTaskExtension` 保存声明与目标，`ProcessTaskExtension` 关联流程实例 |
| `app/core` 的 `TaskCenter` | 本人名下有哪些在办任务？ | 复用 `ApprovalTaskQuery` 和运行时参与者查询，两端共享取数口径，不按业务种类合并多份列表 |
| 两端任务详情与业务入口 | 这件事是什么，我可以怎样办？ | 由 `taskId` 校验任务归属、解析目标、判权限并加载业务详情；执行仍走受保护的业务命令端点，执行后重新查询任务 |

**稳定身份、任务轮次与模块责任**

| 当前 Case / 流程 | 宿主或关联 | 模型落点 |
| --- | --- | --- |
| `AdvanceApplicationCase` | 稳定的 `AdvanceApplication`；草稿、驳回待改归本人；审批绑定 `currentProposal` | [申请 Case](../domain/src/model/authorder/integration/advance-application-case.edl) |
| `AdvanceBalanceCase` | 同一 `AdvanceApplication`，余额与活动报销、退款事实决定是否出现“继续报销或发起结清”任务；放在报销模块的集成包，避免申请模块反向依赖报销 | [余额 Case](../domain/src/model/reimbursement/integration/reimbursement-cases.edl) |
| `ReimbursementCase` | `ReimbursementOrder`；填报与修订归本人，提交交审批，待补付交资金安排 Case | [报销 Case](../domain/src/model/reimbursement/integration/reimbursement-cases.edl) |
| `FundArrangementCase` | 每笔 `FundArrangement`；付款待办理归出纳，退款待办理归借款人，声明后待匹配归出纳 | [资金安排 Case](../domain/src/model/fundexecution/integration/fund-arrangement-case.edl) |
| `ExpenseApplicationApproval` / `ReimbursementApproval` | 提交轮次 / 报销单关联审批流程，办理事实与历史留在流程实例 | [申请审批](../domain/src/model/authorder/approval-process.edl)、[报销审批](../domain/src/model/reimbursement/approval-process.edl) |

- 申请身份、提交轮次和任务轮次是三件事：编辑、驳回重提不能把稳定业务宿主换成一次性表单；审批必须关联正确的提交事实，旧流程和任务历史不能被新轮次覆盖。
- Case 任务槽按“Case 定义＋宿主类型与 ID＋任务声明”定位；持续激活复用原在办任务，结束后再次激活产生新轮次。不能按业务对象 ID 去重整个待办列表，同一对象可以有不同任务。
- 宿主、任务目标和办理入口的业务对象不必相同。当前退款任务的宿主与目标都是退款安排，详情再沿来源解析备用金申请；不能因退款命令收申请 ID 就把任务挂回申请。
- 负责人由任务系统保存为 `WorkflowParticipantRef` / `TSKParticipantOwner`。查询按已落库的任务归属，不按当前职责重新算人；调整职责不自动移动在办任务，指定职责也不授予业务权限。
- **业务结清不等于全部任务结束**：付款执行确认后可登记放款／补付，员工填报或经济结清可与出纳流水核对并行；父业务结束不能顺带关闭资金安排的核对任务。匹配组是证据事实，不是待办。

**触发与事务边界**

- 宿主状态机实际迁移触发 Case 重算；在业务事务内完成任务的创建、复用、销办和工作流交接核对，业务失败时一并回滚。任务调度不搬到浏览器、助手提示词或清单查询中。
- 创建时首次派单依赖的关系须在 `create T(...) [ ... ]` 初始化块内准备好，不能放到状态机启动后的 `=> [ ... ]` 链式赋值中。
- 宿主状态不变而余额、关联报销单等事实变化时，不能假定会自动重算。当前由 `CaseTaskRefreshPort` 与 [CaseTaskRefresher](../domain/src/main/java/rmb/domain/reimbursement/integration/CaseTaskRefresher.java) 补充刷新；这是现行接入点，不是已经具备全量跨对象依赖自动追踪的声明，后续建模须检查触发是否完整。
- 编辑材料等动作可保留原任务；只有业务结果使该任务不再适用时才销办。失败操作不应留下下一环节任务或误关原任务。

**清单、详情、办理三段契约**

| 阶段 | Web | 助手 |
| --- | --- | --- |
| 清单 | `GET /api/tasks` | `GET /api/agent/work` |
| 详情 | `GET /api/tasks/{taskId}` | `GET /api/agent/work/{taskId}` |
| 办理 | 各业务命令端点 | 各业务命令端点，另受令牌能力与确认机制约束 |

清单的共享实现是 [TaskCenter](../app/core/src/main/java/rmb/app/core/workflow/TaskCenter.java) / [ApprovalTaskQuery](../app/core/src/main/java/rmb/app/core/workflow/ApprovalTaskQuery.java)，两端入口是 [TaskController](../app/web/server/src/main/java/rmb/app/web/task/TaskController.java) / [WorkController](../app/agent/server/src/main/java/rmb/agent/workflow/WorkController.java)。

1. 清单一条任务一行，仅投影 `taskId`、类型、名称、说明、任务状态、生成时间、来源类别、目标类型与 ID、Case 声明；不另外加载金额、单据状态或可办动作，不用业务状态二次筛选。说明可以包含派单时已保存的业务快照。
2. 清单仍受登录身份、员工身份及助手 `read` 能力门禁约束；“权限不闸清单”仅指不因缺少具体业务办理权限而隐去本人任务，绝不表示匿名或跨人可读。
3. 详情先确认任务仍在本人名下且在办，再做目标解析和业务权限判定。无权限时保留任务壳并给 `blockedReason`，不返回受限业务详情；已结束或非本人任务返回 `TASK_NOT_FOUND`。
4. 办理端点独立复核权限、归属与业务守卫，不信任先前详情或客户端按钮。没有通用的“完成 Task”业务端点；任务由 Case／流程随业务结果销办。
5. **新增任务自动进入清单，不等于自动获得详情与办理能力。** 当前两端仍需显式业务适配；缺适配器时任务照常列出，详情说明不支持。Case 声明不自动生成 Web 表单、助手工具或全部授权逻辑。
6. Web 与助手共享事实与查询口径，不互相调用 Controller 或复用通道 DTO；业务列表、历史和匹配组查询可以独立保留，但不得重新混入任务清单。

### 3.3 后续建模与验收检查

新增或改变一段业务时，沿“已确认用例 → 领域状态与命令 → Case／流程责任 → 任务详情与办理 → 验收”检查，不从页面按钮或任务类型反推业务规则：

- 明确稳定宿主、业务状态、任务目标、负责人、触发事实和结束条件；逐个稳定状态说明由谁承接，或为何暂不产生任务。`quiescent` 不能用来掩盖未裁决或无人承接的分支。
- 审批由 `process` 管节点，持续待办由 `case` 声明；同一项任务只保留一个生命周期管理入口，不在事件监听器或两端查询中再造一套派单／销办逻辑。
- 检查宿主不迁移时的跨对象变化、首次创建、驳回重提、解除匹配后的重开；验证持续命中不重复派单、新轮次不覆盖历史、失败事务不泄漏任务。
- 同步两端的详情、动作、权限与归属适配；新增业务类型不应要求给统一清单增加一份业务查询。沿原有模块依赖方向接入，不为“总 Case”引入反向依赖。
- 验收按参与者的真实任务推进：查本人在办任务 → 定位任务并核对目标 → 执行业务动作 → 核对旧任务保留或销办及下一办理人的任务，同时断言业务结果。不能只断言单据状态，也不能用直接设置任务状态代替业务执行。

现有可执行参照及其证据边界：

| 层次 | 参照 | 证明什么，不证明什么 |
| --- | --- | --- |
| 领域跨模块旅程 | [备用金全闭环](../domain/src/test/acceptance/e2e/UC0101AdvanceFullCycleE2EAcceptanceTest.edl) `completesAdvanceFullCycleByTasks`；[直报全闭环](../domain/src/test/acceptance/e2e/UC0203DirectFullCycleE2EAcceptanceTest.edl) `completesDirectFullCycleByTasks` | 经真实领域入口核对按人派单、交接与业务结果；部分业务对象由领域查询取得，不是逐步经 HTTP 详情接口办理，也不覆盖浏览器或模型对话 |
| 应用 API 集成测试 | [Web 审批与权限](../app/web/server/src/test/java/rmb/app/reimbursement/ReimbursementApprovalControllerTest.java)、[助手申请与资金链路](../app/agent/server/src/test/java/rmb/agent/AgentWriteApiTest.java) | MockMvc 验证任务清单、详情与业务命令边界，不替代真实双进程及浏览器验证 |
| 双通道与浏览器联调 | 2026-12-04 已核对两端任务 ID 集合、办理后任务交接、非任务事实排除、空态及已结束任务提示 | 这是当次实测记录，尚未固化为一套可重放的双进程浏览器 E2E 脚本；不能把领域 E2E 称作 UI E2E |

模型变更运行 `domain/build.sh`；应用变更在仓库根运行 `mvn -pl app/web/server,app/agent/server -am test`；UI 变更另需构建并在浏览器验证。工具链的系统任务能力不等于本项目已使用系统任务：当前业务 Case 未声明 `owner system`；任务超时、改派入口及待裁决业务分支也不因主链打通而自动纳入已实现范围。DSH 冒烟仍有开发账号权限错配，“无详情适配器”默认分支尚缺专门运行验证，不将两项缺口写成已通过。

## 4. API 与鉴权契约

- REST + JSON，路径按模块组织（`/api/authorder/...` 等），动作命名对齐用例；查询与命令分离，命令返回可观察结果（新建标识、状态变化），供 UI 与验收核对。
- **错误契约**：EDL `Assert` 业务拒绝统一映射 `4xx + { code, message }`；code 稳定可枚举，message 面向用户；系统异常 5xx 不泄露内部细节。DTO 不直接暴露实体，字段以用例可观察结果为准。
- **鉴权**：登录 `POST /api/auth/login` 调 `AccountService.authenticate`，成功建立 session cookie；**authenticate 失败返回 null（不抛异常），应用层映射 401，不得解引用**；受保护端点执行前调 `RbacService.isAllowed(account, resource, action)`。待首改账号仅放行改密端点，停用账号拒绝登录与访问——语义域内已有，应用层透传不另造。
- **权限点**：resource/action 码是 UI 菜单与按钮显隐的唯一依据，前端不自行推断权限。
- **助手接入（agent API）**：`/api/agent/**` 是独立进程（`app/agent/server`，默认 8082），只认 `Authorization: Bearer <token>`，不认 session cookie。令牌由员工在页面通道经 `POST /api/agent-tokens` 签发（session + CSRF），`GET`/`DELETE /api/agent-tokens[/{id}]` 列出与撤销；两个进程经同一张表共享令牌状态，服务端只存哈希，默认 15 分钟，撤销后助手进程下一次调用即失效。**页面提供「助手接入」入口**（`/agent-access`，登录即可、无权限点）：签发、查看与撤销本人令牌，明文只在签发响应里显示一次，不可回看；签发档位与有效期上下限由 `GET /api/agent-tokens/policy` 给出（页面不重复硬编码边界，confirm 不在页面可签发范围内）。脚本与自动化仍可直接调同一组端点。令牌能力三档：`read` 读事实、`propose` 提议（建草稿/改稿）、`confirm` 落锤（仅开发测试）。每次请求的授权 = 令牌能力 ∩ 该账号的 RBAC，且只返回本人数据；停用、终止与待首改账号即时拒绝。
- **确认不在令牌里**：提交、批准、驳回、声明、匹配、解除都过助手通道的 `rmb.agent.channel.WriteGuard`，默认返回 `CONFIRM_CHANNEL_REQUIRED`；开发测试可用 `rmb.agent.dev-direct-confirm=true` 且令牌带 `confirm` 才放行。开关默认关闭，只影响助手通道。
- 助手侧的事实走事实形状（状态码、十进制金额字符串、ISO 时间、`asOf`），不复用页面 DTO。当前提供 `/api/agent/{me, work}`、`/api/agent/applications[/{id}|/options]`、`/api/agent/approvals[/{id}|/{id}/approve|/{id}/reject]`、`/api/agent/arrangements[/{id}|/{id}/candidates|/{id}/declare]`、`/api/agent/matches/{auto|manual|active|/{id}/release}`、`/api/agent/filings[/{id}|/options|/{id}/submit|/{id}/abandon]`，、`/api/agent/entries`（在报销单内登记/修改/作废，登记需 `filingId`）、`/api/agent/invoices`（含收票/纠正重验）、`/api/agent/advance-filings[/{id}|/options|/{id}/submit|/{id}/abandon]`、`/api/agent/statements/{preview|import|batches}`、`/api/agent/company`（公司开票抬头与税号，只读、不挂业务权限码）。业务详情提供可办动作与阻塞原因（服务端结合业务状态、权限和归属判定）；统一任务清单只返回任务壳，不带业务 `actions`，任务详情另走 `/api/agent/work/{taskId}`（§3.2）。
- **跨通道共享的应用编排**放在 `app/core`（`AdvanceApplicationCommands`、`DirectFilingCommands`、`AdvanceFilingCommands`、`FilingAccess`、`FilingLines`、`ExpenseEntryCommands`、`InvoiceCommands`、`FundMatchOrchestrator`、`StatementImportCommands`、`ApprovalTaskQuery`、`TaskCenter`）：两个入口各自保留控制器与 DTO，但材料校验、归属判定、统一任务查询与资金办理后的业务登记编排只有一份。审计按进程写不同文件，分别记录 `channel=web|agent`、`agentSessionId` 与 `agentTokenId`。

## 5. 持久化

- MySQL 8，HikariCP 连接池，Hibernate/JPA（jakarta）——均运行时自带；
- 实体表名经 `rmb-orm.xml` 覆盖（`rmb_` 前缀，避免与平台实体冲突，沿用测试已验证的做法）；生产 `hbm2ddl=validate`，DDL 由 `deploy/` 脚本管理；
- 测试库 HSQLDB 与测试上下文留在 domain 工程，app 不重复模型测试。

## 6. 前端（app/web/ui/）

- React + TypeScript + Vite；antd 5 + ProComponents（ProLayout 布局、ProTable 查询表格）；TanStack Query 管服务端状态，React Router 路由，表单用 antd Form；
- 目录：`src/pages/` 按模块组织（与 app/web/server 的包对应），`src/api/` 统一 fetch 封装、DTO 类型与错误处理，`src/auth/` 登录与权限点；
- 开发期 Vite proxy `/api` → app（默认 `localhost:8080`），无跨域；HMR 不受后端构建影响；
- 页面流程以 spec 用例主流程与已确认变体为依据，页面命名可回溯用例编号。
- 信息层级与交互纪律（不写重复说明、状态优先、草图带状态、浏览器走查）见 [app-rollout-plan.md](app-rollout-plan.md) §2.4。

## 7. 构建与部署

### 7.1 构建链

1. `domain/build.sh`：生成 → 编译 → 测试 → `mvn install`（发布 `edu.fudan.lang.edl:rmb:1.0.0-SNAPSHOT` 到本地仓库）；
2. `app/web/ui/`：`npm run build` 产出 `dist/`，复制到 `app/web/server/src/main/resources/static/`；
3. `app/web/server/`：Maven 构建依赖 `core` 与 `langlabruntime-starter-edl`，打包 SPA 静态资源为 `rmb-web.jar`；`app/agent/server/` 产出 `rmb-agent.jar`。**Maven 默认不触发 npm 构建**（后端迭代不被前端拖慢），前端集成由脚本或显式 profile 控制。

### 7.2 部署拓扑

```
docker-compose
├── mysql:8        # 数据卷持久化；DDL 由 deploy/ 脚本初始化（含 rmb_agent_access_token）
├── rmb-web        # 页面通道：REST API + SPA 静态资源，默认 8081
└── rmb-agent      # 助手通道：/api/agent/**，默认 8082；与 rmb-web 连同一库
```

- 开发期同形态：页面通道直接服务静态资源，不引入 nginx；助手通道只出 JSON，与页面通道连同一库；
- 数据库连接、会话密钥等经环境变量注入，不入镜像与仓库。

### 7.3 Spring Boot 兼容性 spike（2026-11-18 已通过）

最小 Boot 工程（本地 scratch `spike-boot/`，已 gitignore，app 骨架落地后移除）引入 starter + rmb jar，验证通过：

- bean 装配 + JPA 持久化 + 事务：账号开通 → 重置 → 待首改登录 → 改密 → 正常登录 → 错密拒绝，全部通过；
- web 层：内嵌 Tomcat 11 + Jackson JSON，HTTP 登录端点正确/错误密码均返回预期结果。

**结论：app 用 Spring Boot 4.0.9。** 装配方式：Boot 只管 web 与启动，数据源 / EMF / 事务经 XML 手工装配（蓝图 = domain 测试上下文 `HibernateApplicationContext-test.xml`，含 objectFactory 事务代理与 pf 注入器），排除 Boot 的 DataSource / HibernateJpa / Transaction 自动配置。

spike 暴露的四个坑（app 骨架必须沿用对策）：

| 坑 | 现象 | 对策 |
| --- | --- | --- |
| 运行时 BOM 把 `spring-boot-starter-web` / `starter` / `starter-security` 锁在 2.7.18 | 与 4.0.9 autoconfigure 混搭，DispatcherServlet 不装配，所有端点 404 | BOM 顺序保持运行时在前（保 Spring 7.0.10 / Hibernate 7.4.14），用到的 Boot starter 显式钉住 4.0.9 |
| `pf` 带入 commons-logging 1.2 + log4j 1.2.17 | Spring 日志被劫持到无 appender 的 log4j，启动异常被吞、进程静默退出 | 从 rmb / starter 依赖排除两者 |
| Spring 7 移除 spring-jcl | `pf` 报 `NoClassDefFoundError: LogFactory` | 加 `org.slf4j:jcl-over-slf4j` 桥接 |
| 流程执行人需 `CurrentWorkflowParticipant` | 未提供当前员工时，流程活动的执行人字段为空 | 会话身份服务提供员工引用（§3.1） |

另确认：`AccountService.authenticate` 失败返回 null 而非抛异常（§4 已入契约）。

## 8. 实施顺序

1. 本文（架构确认）——已完成；
2. Boot 兼容性 spike（§7.3）——已通过；
3. app 骨架 + 登录/鉴权链路 + ui 骨架（登录页、ProLayout、权限点）——已完成；
4. 按业务结果片段铺 API 与页面，每个用例以 spec 主流程与已确认变体为验收依据；分步清单、待确认事项与每步验收边界见 [应用层分步实施计划](app-rollout-plan.md)。
