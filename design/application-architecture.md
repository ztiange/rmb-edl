# 应用工程架构（app / ui / deploy）

> 状态：2026-11-18 与用户讨论确认。本文是**产品级工程架构**——应用层、前端与部署的形态与纪律；领域概念与模块依赖设计在 [domain/design/](../domain/design/README.md)，需求权威是 [domain/spec/](../domain/spec/README.md) 的用例。
>
> 本文不重复领域设计：模块职责与依赖方向以 [00-architecture §3](../domain/design/modules/00-architecture/00-architecture.md) 为权威，本文只规定它在工程上的落点。

## 1. 已确认决策

| 决策 | 结论 | 依据 |
| --- | --- | --- |
| 总体形态 | 模块化单体 + 前后端分离开发；不上微服务 | 业务单闭环，模块边界已在 EDL 包层面表达 |
| 仓库布局 | 根目录并列 `domain/`、`app/`（内含 `ui/` 前端子工程）、`deploy/`；spec/doc 随 domain 工程 | 2026-11-18 用户确认；app/ui 合并为唯一部署单元，目录边界跟部署边界 |
| 前端栈 | React + TypeScript + Vite + antd 5 + ProComponents + TanStack Query + React Router | 用户指定 React + antd；ProComponents 经确认 |
| 后端栈 | Spring Boot 4.0.9 + Spring Framework 7.0.10 + Hibernate 7.4.14，JDK 21；spike 已验证（§7.3） | 生成代码即 Spring bean；2026-11-18 spike 通过 |
| 数据库 | MySQL 8 + HikariCP + Hibernate/JPA | 运行时 starter 自带 MySQL 驱动，摩擦最小；用户确认 |
| 鉴权 | session cookie；登录与判定复用域内 `AccountService` / `RbacService` | 内部单体系统，JWT 为过度设计 |
| 外部依赖 | 预算、员工档案、税务校验等 port 本期接 fixture 桩实现 | 用户确认；接真实外部系统另立裁决 |
| 部署 | Docker compose：mysql8 + app 单 jar（含前端静态资源） | 用户确认 Docker 服务器 |

## 2. 工程结构

```
rmb-edl/
├── domain/      # EDL 领域工程（需求、设计、模型、测试），构建发布 rmb jar
├── app/         # 唯一部署单元：Spring 应用层 + 前端子工程
│   ├── src/main/java/...        # REST API + 用例编排 + 事务边界 + 鉴权入口
│   ├── src/main/resources/static/  # ← 前端构建产物，jar 直接服务 SPA
│   └── ui/      # React SPA 子工程：独立 package.json 与 Vite 构建
├── deploy/      # docker-compose 与 DDL 脚本
└── design/      # 本文：产品级工程架构
```

| 工程 | 职责 | 不做 |
| --- | --- | --- |
| `domain/` | 领域模型与规则的唯一家；`build.sh` 生成、测试并 `mvn install` 发布 `rmb` jar | 不承载 HTTP、会话、页面 |
| `app/` | 用例编排、事务边界、鉴权入口、DTO 与错误契约、port 桩实现；集成前端产物为唯一部署物 | 不复制领域逻辑，不绕过生成 bean 直写 SQL |
| `app/ui/` | 用例交互呈现；权限点控制菜单/按钮 | 不承载业务规则判定（判定结果来自 API） |
| `deploy/` | 运行拓扑、环境变量、数据库 DDL | 不含业务代码 |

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
- **流程引擎身份**：运行时 `ProcessManagerImpl` 需要 `ISystemUserService` bean（domain 测试用 EDL 桩满足）；app 层 `SessionSystemUserService` 已实现会话身份桥（REV-AC-07）：会话 accountId → Account → 可选绑定的 EmployeeUser，`getCurrentUserAsParty` 经 user.employee → ProcessActor；未绑定账号身份为空。平台唯一活消费点是 `ProcessManager.createActivity` 的 executer 留痕（`ActivityLogService` 无调用方；状态机日志走另一接口 `ICurrentLoginUserService`，当前 NULLIMPL，是否接会话待裁决）。

## 4. API 与鉴权契约

- REST + JSON，路径按模块组织（`/api/authorder/...` 等），动作命名对齐用例；查询与命令分离，命令返回可观察结果（新建标识、状态变化），供 UI 与验收核对。
- **错误契约**：EDL `Assert` 业务拒绝统一映射 `4xx + { code, message }`；code 稳定可枚举，message 面向用户；系统异常 5xx 不泄露内部细节。DTO 不直接暴露实体，字段以用例可观察结果为准。
- **鉴权**：登录 `POST /api/auth/login` 调 `AccountService.authenticate`，成功建立 session cookie；**authenticate 失败返回 null（不抛异常），应用层映射 401，不得解引用**；受保护端点执行前调 `RbacService.isAllowed(account, resource, action)`。待首改账号仅放行改密端点，停用账号拒绝登录与访问——语义域内已有，应用层透传不另造。
- **权限点**：resource/action 码是 UI 菜单与按钮显隐的唯一依据，前端不自行推断权限。

## 5. 持久化

- MySQL 8，HikariCP 连接池，Hibernate/JPA（jakarta）——均运行时自带；
- 实体表名经 `rmb-orm.xml` 覆盖（`rmb_` 前缀，避免与平台实体冲突，沿用测试已验证的做法）；生产 `hbm2ddl=validate`，DDL 由 `deploy/` 脚本管理；
- 测试库 HSQLDB 与测试上下文留在 domain 工程，app 不重复模型测试。

## 6. 前端（app/ui/）

- React + TypeScript + Vite；antd 5 + ProComponents（ProLayout 布局、ProTable 查询表格）；TanStack Query 管服务端状态，React Router 路由，表单用 antd Form；
- 目录：`src/pages/` 按模块组织（与 app 包对应），`src/api/` 统一 fetch 封装、DTO 类型与错误处理，`src/auth/` 登录与权限点；
- 开发期 Vite proxy `/api` → app（默认 `localhost:8080`），无跨域；HMR 不受后端构建影响；
- 页面流程以 spec 用例主流程与已确认变体为依据，页面命名可回溯用例编号。
- 信息层级与交互纪律（不写重复说明、状态优先、草图带状态、浏览器走查）见 [app-rollout-plan.md](app-rollout-plan.md) §2.4。

## 7. 构建与部署

### 7.1 构建链

1. `domain/build.sh`：生成 → 编译 → 测试 → `mvn install`（发布 `edu.fudan.lang.edl:rmb:1.0.0-SNAPSHOT` 到本地仓库）；
2. `app/ui/`：`npm run build` 产出 `dist/`，复制到 `app/src/main/resources/static/`；
3. `app/`：Maven 构建依赖 rmb jar 与 `langlabruntime-starter-edl`，打包静态资源为单 jar；**Maven 默认不触发 npm 构建**（后端迭代不被前端拖慢），前端集成由脚本或显式 profile 控制。

### 7.2 部署拓扑

```
docker-compose
├── mysql:8        # 数据卷持久化；DDL 由 deploy/ 脚本初始化
└── app            # 单 jar：REST API + SPA 静态资源，单进程单端口
```

- 开发期同形态单进程（app 直接服务静态资源），不引入 nginx；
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