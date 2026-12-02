# 应用工程架构（app / ui / deploy）

> 状态：2026-11-18 与用户讨论确认。本文是**产品级工程架构**——应用层、前端与部署的形态与纪律；领域概念与模块依赖设计在 [domain/design/](../domain/design/README.md)，需求权威是 [domain/spec/](../domain/spec/README.md) 的用例。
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
- **流程引擎身份**：运行时 `ProcessManagerImpl` 需要 `ISystemUserService` bean（domain 测试用 EDL 桩满足）；app 层 `SessionSystemUserService` 已实现会话身份桥（REV-AC-11）：会话 accountId → `Account.employee` → `Employee`，`getCurrentParticipant` 经组织模块 ref-binding 投影为 `WorkflowParticipantRef`；未绑定账号的员工与参与者身份为空。平台 `ISystemUserService.getCurrentUser` 只为活动日志提供账号标识，不再承担流程参与者身份。平台唯一活消费点是 `ProcessManager.createActivity` 的 executer 留痕（`ActivityLogService` 无调用方；状态机日志走另一接口 `ICurrentLoginUserService`，当前 NULLIMPL，是否接会话待裁决）。

## 4. API 与鉴权契约

- REST + JSON，路径按模块组织（`/api/authorder/...` 等），动作命名对齐用例；查询与命令分离，命令返回可观察结果（新建标识、状态变化），供 UI 与验收核对。
- **错误契约**：EDL `Assert` 业务拒绝统一映射 `4xx + { code, message }`；code 稳定可枚举，message 面向用户；系统异常 5xx 不泄露内部细节。DTO 不直接暴露实体，字段以用例可观察结果为准。
- **鉴权**：登录 `POST /api/auth/login` 调 `AccountService.authenticate`，成功建立 session cookie；**authenticate 失败返回 null（不抛异常），应用层映射 401，不得解引用**；受保护端点执行前调 `RbacService.isAllowed(account, resource, action)`。待首改账号仅放行改密端点，停用账号拒绝登录与访问——语义域内已有，应用层透传不另造。
- **权限点**：resource/action 码是 UI 菜单与按钮显隐的唯一依据，前端不自行推断权限。
- **助手接入（agent API）**：`/api/agent/**` 是独立进程（`app/agent/server`，默认 8082），只认 `Authorization: Bearer <token>`，不认 session cookie。令牌由员工在页面通道经 `POST /api/agent-tokens` 签发（session + CSRF），`GET`/`DELETE /api/agent-tokens[/{id}]` 列出与撤销；两个进程经同一张表共享令牌状态，服务端只存哈希，默认 15 分钟，撤销后助手进程下一次调用即失效。**页面 UI 目前不承载助手接入**：令牌签发是接入层能力，由调用方（脚本、运维工具）通过 HTTP 使用；按 [agent-driven](agent-driven/plan.md) §7 的接入页待做，做好后入口留在页面。令牌能力三档：`read` 读事实、`propose` 提议（建草稿/改稿）、`confirm` 落锤（仅开发测试）。每次请求的授权 = 令牌能力 ∩ 该账号的 RBAC，且只返回本人数据；停用、终止与待首改账号即时拒绝。
- **确认不在令牌里**：提交、批准、驳回、声明、匹配、解除都过助手通道的 `rmb.agent.channel.WriteGuard`，默认返回 `CONFIRM_CHANNEL_REQUIRED`；开发测试可用 `rmb.agent.dev-direct-confirm=true` 且令牌带 `confirm` 才放行。开关默认关闭，只影响助手通道。
- 助手侧的事实走事实形状（状态码、十进制金额字符串、ISO 时间、`asOf`），不复用页面 DTO。当前提供 `/api/agent/{me, work}`、`/api/agent/applications[/{id}|/options]`、`/api/agent/approvals[/{id}|/{id}/approve|/{id}/reject]`、`/api/agent/arrangements[/{id}|/{id}/candidates|/{id}/declare]`、`/api/agent/matches/{auto|manual|active|/{id}/release}`、`/api/agent/filings[/{id}|/options|/{id}/submit|/{id}/abandon]`，、`/api/agent/entries`（在报销单内登记/修改/作废，登记需 `filingId`）、`/api/agent/invoices`（含收票/纠正重验）、`/api/agent/advance-filings[/{id}|/options|/{id}/submit|/{id}/abandon]`、`/api/agent/statements/{preview|import|batches}`、`/api/agent/company`（公司开票抬头与税号，只读、不挂业务权限码）。每个对象事实自带 `actions`（服务端按状态机 ∧ 权限 ∧ 职责算出）与 `blockedReason`。
- **跨通道共享的应用编排**放在 `app/core`（`AdvanceApplicationCommands`、`DirectFilingCommands`、`AdvanceFilingCommands`、`FilingAccess`、`FilingLines`、`ExpenseEntryCommands`、`InvoiceCommands`、`FundMatchOrchestrator`、`StatementImportCommands`、`ApprovalTaskQuery`）：两个入口各自保留控制器与 DTO，但材料校验、归属判定与「匹配后登记放款/退款/补付」的顺序只有一份。审计按进程写不同文件，分别记录 `channel=web|agent`、`agentSessionId` 与 `agentTokenId`。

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
| 流程引擎需 `ISystemUserService` | `ProcessManagerImpl` 注入失败，启动报错 | app 层提供实现（§3.1） |

另确认：`AccountService.authenticate` 失败返回 null 而非抛异常（§4 已入契约）。

## 8. 实施顺序

1. 本文（架构确认）——已完成；
2. Boot 兼容性 spike（§7.3）——已通过；
3. app 骨架 + 登录/鉴权链路 + ui 骨架（登录页、ProLayout、权限点）——已完成；
4. 按业务结果片段铺 API 与页面，每个用例以 spec 主流程与已确认变体为验收依据；分步清单、待确认事项与每步验收边界见 [应用层分步实施计划](app-rollout-plan.md)。
