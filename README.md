# RMB EDL 项目

报销领域的产品工程。仓库布局：

- `domain/`：EDL 领域工程——以用例确认需求，以 UML 领域模型形成设计，再用可执行的 EDL 沉淀模型并验证行为；包含基础金额值对象、账户实体、员工引用和访问控制（本地账号 + RBAC）模型
- `app/`：应用层工程，两个**平级入口**（各自独立进程）+ 共享接入层：
  - `app/core/`：共享接入层——鉴权门禁、权限判定、错误契约、REST 审计、助手令牌存储；不承载业务控制器
  - `app/web/`：页面入口
    - `app/web/server/`：页面 REST 控制器 + SPA 静态资源（独立进程，默认 8081）
    - `app/web/ui/`：React 前端子工程
  - `app/agent/`：助手入口
    - `app/agent/server/`：`/api/agent/**` 事实形状 API + Bearer 令牌门禁（独立进程，默认 8082）
    - `app/agent/dsh/`：DSH 插件（助手通道的客户端，非 Maven 模块）
  - `web` 与 `agent` 互不依赖，只共同依赖 `core`
- `design/`：产品级工程架构（[应用工程架构](design/application-architecture.md)：app / ui / deploy 形态与纪律）

AI 代理与开发者的工作约定见 [AGENTS.md](AGENTS.md)。

## 目录

- `domain/spec/`：业务用例需求；具体用例位于 `domain/spec/modules/module-*/use-cases/`
- `domain/doc/`：业务理解与已确认决策
- `domain/doc/materials/`：用例评审所用原始资料与样例
- `domain/design/`：模块设计书与 UML 领域模型；按模块组织在 `design/modules/NN-模块名/`（设计书 + `uml/` 源码与渲染图），总览与共享渲染工具在 `design/uml/`
- `domain/src/model/`：EDL 模型源文件，按模块组织子目录（目录名 = EDL 包末段名）；跨边界契约绑定在各模块 `integration/` 子目录
- `domain/src/test/model/`：EDL 模型单元测试，目录与模型模块镜像
- `domain/src/test/acceptance/`：针对用例的验收测试，按 spec 模块组织
- `domain/src/model/shared/`：共享内核——`Money`、`RefundMethod` 与 `ApplicantRef` 引用契约
- `domain/src/model/accessctl/`：访问控制模型——登录账号、角色、资源、动作与授权服务
- `domain/src/model/organization/`：组织与员工（`Employee`）及其 DAO；`integration/` 为员工到 `ApplicantRef` 的契约绑定，员工与登录账号生命周期不联动
- `domain/src/model/expenseaccount/`：费用往来账户 BC（账户／往来变动／抽象往来交易／资金来源坐标）
- `domain/src/model/authorder/integration/loan-integration.edl`、`domain/src/model/reimbursement/integration/reimbursement-integration.edl`：跨模块记账编排；四类具体交易继承往来结算的抽象交易
- `domain/src/test/model/accessctl/RbacQueryTest.edl`：RBAC 查询与授权行为测试
- `domain/src/test/model/accessctl/AccountLifecycleTest.edl`：本地账号开通、凭证生命周期与 RBAC 对接测试
- `domain/src/test/model/expenseaccount/ExpenseAccountTest.edl`：费用账户记账、余额派生、关账与查询测试
- `domain/PORTING-expense-account.md`：`expense-account.ddd` → EDL 的映射与语言缺口说明
- `domain/DESIGN-employee-loan-account.md`：参考 `test/` 账户模型的员工借款账户设计方案（草案）
- `domain/edlconfig.json`：EDL 持久化配置
- `domain/pom.xml`：生成 Java 代码的运行时依赖与编译配置
- `domain/build.sh`：生成 EDL Java 源码并编译
- `app/core/`：两个通道共用的接入层——`PermissionGate`/`RequiresPermission`、错误契约、审计、助手令牌存储；`app-context.xml` 与共享配置也在这里
- `app/web/server/`：页面通道——登录鉴权（`AuthController`/`AuthInterceptor`）、页面控制器、SPA 静态资源
- `app/web/ui/`：React 前端源码（Vite + antd），构建产物拷入 `app/web/server/src/main/resources/static/` 随 jar 发布
- `app/agent/server/`：助手通道——`/api/agent/**`、Bearer 令牌门禁、事实形状读模型
- `app/agent/dsh/`：DSH 插件（助手通道的客户端）

## 构建

需要 JDK 21、Maven 3.9+，以及 `domain/edl-compiler.version` 钉住的那份 EDL 编译器。
然后在 `domain/` 目录运行：

```bash
cd domain
./build.sh
```

编译器只有两个来源：

1. 环境变量 `COMPILER` 指定的路径（临时覆盖，不校验 sha256）；
2. `domain/edl-compiler.version` 钉住的正式版坐标：
   `~/.m2/repository/edu/fudan/lang/edl/edl-compiler/<version>/edl-compiler-<version>.jar`，
   文件存在且 sha256 与锚点一致才用。

钉住的版本不在本机、或内容与锚点不符时，`build.sh` 直接失败并给出安装命令。它**不再**回退到
`domain/tools/`、上层仓库的 `target/` 或 VS Code 扩展——那些是别的 checkout 的在途产物，
语法可能与本工程模型不匹配，会报成一堆看似模型错误的解析失败。

安装或换版本：

```bash
# lang-edl-v5 侧：按该版本发布的 commit 构建并装进 ~/.m2
./release.sh --compiler 5.0.1 --ref 49ffdaa
# 本工程侧：改 domain/edl-compiler.version 的 version / sha256 / source
```

`source` 记录编译器来自哪个 commit，应与依赖的运行时版本（`langlabruntime-dependencies`）同源。

本工程模型会引用 `WorkflowParticipantRef` 等运行时概念。这些运行时概念的**模型与实现都由 maven 依赖提供**：
`edl.common` 与 `edldomain` 把各自的 `.edl` 打进 jar，编译器直接索引 classpath 里的模型即可解析父类型，
本工程只生成自己的 `rmb/**`。`build.sh` 会断言生成目录与 `rmb` jar 中都不含 `edu/fudan/langlab` 类，
避免运行时实现被重复生成、与依赖 jar 形成两份同名类。

编译器必须与依赖的运行时版本同源：编译器落后于依赖 jar 里的运行时模型时（如缺少 `IUpgrader.getSteps`），
模型里的运行时概念会解析不到。

生成的 Java 源码位于 `domain/target/edl-gen/`，EDL 模型单元测试与验收测试源码位于 `domain/target/test-edl-gen/`。
构建脚本会生成主模型和测试源码、编译并运行测试；修改模型或测试后重新运行即可。

## 运行应用

应用侧是多模块反应堆（`app/core` → `app/web/server` / `app/agent/server`），域库由 `domain/build.sh` 先安装到本地仓库。
在仓库根目录构建：

```bash
cd domain && ./build.sh
cd .. && mvn package
```

只构建 / 测试一个通道及其依赖：`mvn -pl app/web/server -am package` 或 `mvn -pl app/agent/server -am package`。

### 并行 worktree 隔离

多个 worktree 并行跑任务时，共享资源会互相污染：`domain/build.sh` 的 `mvn install` 把
`edu.fudan.lang.edl:rmb:1.0.0-SNAPSHOT` 写进共享 `~/.m2`（版本号相同，别的 checkout 的 app 会静默用上别人的
领域模型）、`/tmp/rmb-run` 里的 pid 与 jar 副本是全局的、端口与数据库也是固定的。

`scripts/rmb-slot.sh` 按 checkout 派生槽位（linked worktree 取「上级目录名-目录名」，主仓库为空槽、行为不变），
`scripts/rmb-dev.sh`、`rmb-agent-dev.sh`、`rmb-agent-pages.sh` 与 `domain/build.sh` 会自动 source 它。
**手工跑根级 `mvn`（package / test）前必须先 `source scripts/rmb-slot.sh`**，否则 app 仍从共享仓库解析 rmb jar。

| 资源 | 主仓库 | worktree |
|---|---|---|
| Maven 本地仓库 | `<root>/.m2-head` + tail `~/.m2/repository` | 同左（install 只写自己的 head，第三方依赖仍读共享仓库） |
| 运行目录 | `/tmp/rmb-run` | `/tmp/rmb-run-<slot>` |
| 页面 / 助手通道 | 8081 / 8082 | 8100+偏移 / 8101+偏移 |
| agent 页面 | 3080 / 3081 | 3100+偏移 / 3101+偏移 |
| PostgreSQL | 容器 `rmb-postgres`、`5433`、库 `rmb_edl` | 容器 `rmb-postgres-<slot>`、`5500+偏移`、库 `rmb_edl_<slot>` |

偏移由槽位哈希得出（撞车概率 1/100，撞了用 `RMB_*` 显式覆盖）；`RMB_SLOT`、`RMB_RUN_DIR`、`RMB_WEB_PORT`、
`RMB_AGENT_PORT`、`RMB_AGENT_PAGE_PORT_E1001`、`RMB_AGENT_PAGE_PORT_E1002`、`RMB_DB_PORT`、`RMB_DB_NAME`、
`RMB_PG_CONTAINER`、`RMB_MAVEN_REPO_LOCAL` 都可显式覆盖。按端口兜底的 `adopt` / `stop` 只动本 checkout 的进程
（命令行或工作目录命中本 checkout），不会误杀别的 worktree 的通道。链式本地仓库需要 Maven 3.9+。

仍未隔离的一处：DSH profile `~/.dsh/profiles/rmb-agent-web` 是全局的（`dsh-rmb-agent` 软链指向某个 checkout）。
编译器不再算在内：它钉在 `~/.m2` 的正式版坐标上，新 worktree 不需要各自准备 jar。

两个通道是两个进程，必须连同一个数据库（令牌与业务事实都要跨进程可见）。开发运行使用 Docker 里的
PostgreSQL 16 容器 `rmb-postgres`（`127.0.0.1:5433`），数据库 `rmb_edl`；容器已存在时脚本直接复用，
不存在时按默认镜像创建。测试仍用 HSQLDB 内存库，生产是 MySQL，三者互不影响。

```bash
scripts/rmb-dev.sh start      # 起 PostgreSQL 容器（如需）+ 页面通道 + 助手通道
scripts/rmb-dev.sh status     # 进程 / 端口 / 容器 / 构建产物是否已过期
scripts/rmb-dev.sh restart    # 换用最新构建产物重启两个通道
scripts/rmb-dev.sh stop       # 停两个通道；stop --all 连 PostgreSQL 容器一起停
scripts/rmb-dev.sh db-start   # 只起 PostgreSQL 容器
scripts/rmb-dev.sh db-reset   # 停通道后重建 rmb_edl 数据库
scripts/rmb-dev.sh logs web   # 跟踪日志：web | agent | db（db 走 docker logs）
```

agent-driven 调试有两个项目级 skill（会话语义：起环境、发令牌、开张三/李四的 agent 页面）：

```bash
scripts/rmb-agent-dev.sh up          # 后端三件套 + E1001 令牌/env；up --build 先构建
scripts/rmb-agent-dev.sh status      # 进程/端口/jar/dev-confirm/令牌到期
scripts/rmb-agent-pages.sh open      # 打开张三 3080、李四 3081 的 agent 页面
scripts/rmb-agent-pages.sh refresh   # 重开最新启动 URL；restart 用新 token 重启实例
```

- `.agents/skills/rmb-agent-dev/` 与 `.agents/skills/rmb-agent-pages/` 是说明入口；具体命令在 `scripts/`。
  项目级 skill 放在 `.agents/skills/`：DSH 与 Qoder 都按这个标准目录发现（DSH 另有 `.dsh/skills/`，只放仅 DSH 用的）。
- 两个 DSH web 实例沿用全局 `rmb-agent-web` profile；`restart` 会写该 profile，需在终端运行（agent 沙箱会拦）。

**不要对着 `target/` 里的 jar 直接 `java -jar` 跑开发环境。** Spring Boot 的嵌套 jar 是懒加载：
已加载的类照常工作，第一次才用到的类则 `ClassNotFoundException`。只要进程起来之后有人 `mvn package`，
原 jar 被原地重写，进程不会退出、端口还在听，但请求永远得不到响应——首次加载的类往往正好在打异常日志的路径上，
异常还会打死 Tomcat 的 socket 线程。脚本每次启动把 jar 复制到 `/tmp/rmb-run/jars/` 再运行，
`target/` 里怎么重建都不影响在跑的进程；`status` 会提示「已更新 → 需 restart 生效」。

手工等价命令（自己负责构建时不在跑）：

```bash
# 1. 起 PostgreSQL 容器（已有 rmb-postgres 时直接 docker start）
docker start rmb-postgres

# 2. 页面通道（先起，负责开发种子）
cd app && java -Dhibernate.auto_quote_keyword=true -jar web/server/target/rmb-web.jar \
  --db.driver=org.postgresql.Driver \
  --db.url='jdbc:postgresql://127.0.0.1:5433/rmb_edl' --db.user=postgres --db.password=postgres

# 3. 助手通道（不播种，只读同一库）
cd app && java -Dhibernate.auto_quote_keyword=true -jar agent/server/target/rmb-agent.jar \
  --db.driver=org.postgresql.Driver \
  --db.url='jdbc:postgresql://127.0.0.1:5433/rmb_edl' --db.user=postgres --db.password=postgres
```

`hibernate.auto_quote_keyword=true` 是 PostgreSQL 必需的：运行时有 `user` 这类保留字表名；
脚本已带上，手工启动不要漏。PostgreSQL 驱动已加入 `app/core` 依赖；若 jar 尚未重建，脚本会用
`app/tools/postgresql-*.jar` 外挂。

单进程开发仍可只用页面通道（端口 8081，同一个 `rmb_edl` 库）。

首次启动时**页面通道**执行受控首启引导（`AdminBootstrap` / `AdminProvisioner`，开发与生产同一段）：
创建 `admin` 账号并绑定管理侧角色。非 prod 未提供密码时随机生成并只在控制台打印一次；生产必须提供
`RMB_ADMIN_INITIAL_PASSWORD`，缺失则拒绝启动。两种情况登录后都必须立即修改密码。

`admin` 只做管理侧的事——访问控制、员工档案、流程职责（`accessctl:*`、`organization:manageEmployee`、
`duty:configureDuty`）；不持业务权限点、不绑员工流程身份，因此业务页面与助手通道对它返回
`EMPLOYEE_IDENTITY_REQUIRED`，这是设计（[REV-AC-10](domain/doc/decisions/2026-12-02-admin-management-only-bootstrap.md)）。

生产首次部署：

```bash
RMB_ADMIN_INITIAL_PASSWORD='<强密码>' java -jar rmb-web.jar   # 建 admin，按该密码首登后立即修改
java -jar rmb-web.jar                                          # 之后正常启动，引导幂等跳过
```

口令强度与页面改密同一口径（8-64 位、字母+数字）；`app.admin.bootstrap=false` 可关闭引导，
**生产不要关**——关掉就回到「全新库没有任何账号」的自举死锁。

开发库是 `rmb-postgres` 容器里的 `rmb_edl` 数据库（Docker volume，不入版本库）。旧 HSQLDB 的
`app/data/devdb*` 文件已不再使用，可自行删除。

开发种子同时创建审批人与出纳员工（`E1001` 报销经办、`E1002` 财务审批兼出纳），并把「财务审批」与「出纳」职责指定到 `E1002`（`DevSeed.seedDuties`，幂等）。资金安排成立即按「出纳」职责建待办理待办，**出纳职责未指定时认账会整体失败**——新环境先起页面通道播种，或登录后在职责配置页指定出纳（UC-11-05）。

前端开发热更新：`cd app/web/ui && npm run dev`（5173，代理 `/api` 到 8081）。

## 访问控制模型

访问控制模型全部位于 `rmb.domain.accessctl` 包（`domain/src/model/accessctl/`）。
登录账号与 RBAC 主体合并在同一个包内，不依赖员工管理模块。

角色与权限：

- `RoleAssignment` 把 `Role` 分配给 `Account`，重复分配幂等，移除分配即撤销该角色。
- `Resource` 包含多个 `Action`；`Action.code` 在资源内唯一且创建后不可变，只允许修改名称。
- `Role` 与 `Grant` 分别使用状态机表达启用/停用。`Grant` 把一个动作授予角色，停用保留关系但不放行，
  重新授予恢复；撤销则删除关系。本期不提供删除动作。
- `RbacService` 提供目录查找与创建、角色分配/撤销、授权授予/停用/撤销，以及 `isAllowed` 判定。
  判定要求账号正常、角色启用、授权启用且资源码与动作码匹配。

登录账号：

- `Account` 保存只读 `accountId`、只读凭证哈希及停用前状态；账号标识唯一，停用不释放。
- 账号状态为 `passwordChangeRequired`、`active`、`inactive`。管理员开通后进入待首改；
  本人验旧改密后转正常；管理员重置不验旧并回到待首改；启用时恢复停用前状态。
- `AccountService` 提供独立开通、账号查找、登录认证、改密、重置及启停，并委托 `RbacService`
  处理角色分配与访问判定。开通时由系统随机生成初始密码，只保存哈希且不返回明文。

`AccountLifecycleTest`、`RbacQueryTest` 验证模型内部行为；`domain/src/test/acceptance/access-control/`
下的 UC-12-01～03 验收测试覆盖主流程及已确认变体。

待首改账号可登录但只能改密，不能获得业务动作通行权；停用账号拒绝登录与访问。
账号开通不验员工档案，账号标识查重覆盖停用账号，凭证只保存慢哈希。

业务服务应在执行受保护操作前调用 `isAllowed`。当前模型未声明数据库唯一约束；
生产环境应对账号 `accountId`、角色/资源/动作 `code` 以及角色分配和授权关联建立唯一约束，
以防并发写入产生重复记录。角色继承、租户隔离和数据范围授权不在此基础框架内。

## 在 VS Code 里编辑

编辑 EDL 模型时建议以 `domain/` 为工作区根目录打开（编译器靠其根目录的 `edlconfig.json`
决定持久化 API 等生成选项）。装了 EDL 扩展后，打开任一 `.edl` 文件即可获得语法高亮、大纲、
跳转定义、补全与编译诊断：

- 扩展包里自带编译器 jar；如果本工程仍位于编译器仓库内，扩展还会优先用仓库里
  `lang-edl/cli/target/edl-compiler.jar` 的最新构建。
- JVM 类型来自 `domain/target/gen-cp.txt`（`domain/build.sh` 生成），没有它时模型里引用的 Java 类型会解析失败，
  表现为大量 “undefined for the type …” 诊断；先构建一次即可。
