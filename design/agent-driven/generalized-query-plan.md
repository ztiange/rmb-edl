# agent-driven：泛化查询（GraphQL 读侧）实施计划

> 状态：2026-12-13 经用户确认立项。读侧协议与两项业务口径已裁决，见 [TECH-20261213-01](../../domain/doc/decisions/2026-12-13-graphql-read-protocol.md)、[REV-QUERY-01](../../domain/doc/decisions/2026-12-13-agent-query-authorization.md)、[REV-QUERY-02](../../domain/doc/decisions/2026-12-13-role-assignment-disclosure.md)。
> 上游：[application-architecture.md](../application-architecture.md)（分层与 API 契约）、[plan.md](plan.md)（D2 由本计划部分取代）、[agentic-plugin-p1.md](agentic-plugin-p1.md)（管理读取 Scope 与五个只读端点）。
> 一句话：**已登记的业务概念与关系，面对新的组合式问题，无须新增工具、端点或提示词即可正确回答；「张三有哪些角色」是首个验收问题。**

## 1. 目标与非目标

**目标**

- G1 首个问题可达：管理员在会话中问「张三有哪些角色」，得到经真实绑定解析的角色分配与状态。
- G2 泛化可验证：同族组合问题（反向查询、存在性、授权项、职责、按角色计人数）用同一套工具回答；hold-out 问题零代码改动可答。
- G3 授权可判定：跨员工查询 = `management.read` ∩ 对应 RBAC（多概念取交集）；员工凭 `read` 可查本人角色；越权、撤权、停用即时拒绝。
- G4 口径诚实：区分「角色分配（含停用）」「有效权限」「流程职责」「能否办理」，不把前者答成后者。

**非目标**

- 不引入 Mutation；业务写入仍走确定性界面（TECH-20261211-01）。
- 不改 EDL 领域模型；`domain/build.sh` 只作回归。
- 不做通用分析统计、业务概念扩面与框架抽离（P5 另行立项）。
- 不替换现有七个查询工具与 View；收敛在本计划验收后另评审。

## 2. 架构

```
用户 ⇄ Agent（describe / query 两个只读工具）
        │ GraphQL over HTTP + Bearer
        ▼
app/agent/server  /api/agent/graphql
   Schema（可见性白名单生成）→ 语法/类型校验 → scope/RBAC/关系鉴权 → 深度/复杂度/分页限制
        ▼
app/core  关系查询服务（Employee↔Role↔Grant、Duty；行作用域服务端注入）
        ▼
EDL DAO / Criteria / 既有查询服务（EmployeeQuery、RoleQuery、DutyQuery、EmployeeAccounts）
```

- Schema 对外提供业务视角关系（如 `Employee.assignedRoles`），底层经 `AccountabilityRef → Account → RoleAssignment → Role` 解析；Agent 不接触账号标识拼接。
- 角色分配查询读取 `RoleAssignment` 全集并携带角色状态，不复用过滤停用角色的 `Account.roles()`（REV-QUERY-02）。
- 派生事实（有效权限、可办动作、余额）仍由服务端计算，模型不得自行推导（plan.md D9/D10 继续适用）。
- 错误契约：401/403 保持 HTTP 语义；执行期 `errors` 不携带受限数据；插件把任何 `errors` 按失败处理，不解释为空结果。

## 3. 分阶段计划

### P0 裁决与立案（前置门禁）

- 已完成：两项业务裁决与协议选型落决策日志（见头部链接）。
- 已起草待评审：[查询可见性矩阵](../../domain/spec/cross-cutting/query-visibility.md)（首批四概念的字段、关系、行范围、授权条件）；[UC-12-04 授权与职责事实查询](../../domain/spec/modules/module-12-access-control/use-cases/UC-12-04-授权与职责事实查询.md)（编号与归属以评审为准）。
- 退出：矩阵与用例过业务评审；未确认内容不进 P2。

### P1 技术验证 spike（2026-12-13 已完成，结论 go）

- `app/agent/server` 引入 `spring-boot-starter-graphql` 并显式钉 `${boot.version}`（根 pom 注明 langlab BOM 把 starter 锁在 2.7.18），验证与 Boot 4.0.9 及自定义 ORM 共存。
- 验证门禁：端点挂 `@RequiresAgentScope`，字段与关系级 RBAC 下沉查询服务；`PermissionGate` 只认 Controller 注解，须补位。
- 验证错误契约与深度/复杂度限制可配置生效。
- 核对 `edl-model.json` 导出完整性（当前快照 validation=partial，导出器版本与钉住的 5.0.1 编译器不一致），决定 P2 用手写 SDL 还是元模型生成器。
- 退出：最小查询 `employees → assignedRoles` 在 dev 库返回真实数据，给出 go/no-go；no-go 回退受控 JSON 协议并另立记录。

**验证结果（2026-12-13）**

| 验证项 | 结果 | 证据 |
|---|---|---|
| starter-graphql 与 Boot 4.0.9 / langlab BOM 共存 | 通过 | 显式钉 `${boot.version}`，解析到 spring-graphql 2.0.6 / graphql-java 25.1；`AgentGraphQuerySpikeTest` 3 项通过 |
| employees → assignedRoles 真实链路 | 通过 | HSQLDB 测试库经 `EmployeeAccounts` 与 `RoleAssignment` 解析，停用角色披露并标注状态（REV-QUERY-02） |
| 令牌与 Scope 门禁 | 通过，需适配 | Boot 4 把 GraphQL 端点注册为函数式路由（lambda handler），`AuthInterceptor` 按 `BEST_MATCHING_PATTERN_ATTRIBUTE` 识别端点后判 scope 与根查询 RBAC；401/403 保持 HTTP 语义 |
| 关系级 RBAC | 通过 | 缺 `accessctl:configure` 时 assignedRoles 拒绝、仅员工字段可查；拒绝以 GraphQL `errors` 返回（HTTP 200），错误分类待 P2 接 `DataFetcherExceptionResolver` |
| `edl-model.json` 导出完整性 | 结构可用 | 1026 个元素含 property/enum/关系引用（Employee/Account/RoleAssignment 属性与指向齐全）；validation=partial 的 43 条 warning 集中在状态机分析，不影响结构提取；导出器版本与钉住编译器不一致，P2 生成器须以 5.0.1 重新导出核对 |
| 回归 | 通过 | `mvn -pl app/web/server,app/agent/server -am test` 151 项全绿 |

遗留到 P2：错误分类与 `errors` 出站白名单、深度/复杂度限制、DataLoader 批量化、本人查询入口、审计查询标识。

### P2 查询服务与 GraphQL 端点（2026-12-13 服务端已落地）

- `app/core` 新增关系查询服务：员工→角色（经 `EmployeeAccounts` 与 `RoleAssignment`）、角色→成员反向、职责指定沿用 `DutyQuery`；两端共享口径。
- SDL 覆盖四概念与受控 filter（eq/in/contains、exists/none）；深度 ≤ 2、至多一个 to-many、分页上限、复杂度限制（沿用 plan-v2 D8）；DataLoader 防 N+1。
- 可见性按矩阵实现：行作用域服务端注入；聚合与存在性判断同样过授权，防组合泄漏。
- 每次请求重新鉴权；响应带 `asOf`；审计记录 channel、tokenId、sessionId 与查询标识。
- 按 [00-architecture](../../domain/design/modules/00-architecture/00-architecture.md) 核对依赖方向，查询层落 app 侧。
- Java 测试含负向：缺 scope、缺 RBAC、令牌撤销、账号停用、待首改、关系穿越越权、深度与复杂度超限。
- 退出：`mvn -pl app/web/server,app/agent/server -am test` 全绿，负向全部可复现拒绝。

- 落地记录：`app/core/query/FactQueryService`（批量关系解析）、`rmb.agent.query.QueryAccess`（逐关系鉴权）、`QueryScopeInstrumentation`（根查询 Scope）、`QueryExceptionResolver`（稳定错误码）；Schema 覆盖四概念与 myRoles；`AgentGraphQueryTest` 7 项通过，两端回归 158 项全绿。
- 未落地（待 P0 评审后补）：Q08 统计口径、深度/复杂度限制、审计查询标识细化。

### P3 插件接入（2026-12-13 已落地）

- 新增 `rmb_describe`（按需返回可查类型、字段、关系、参数与业务说明）与 `rmb_query`（只读 GraphQL）；现有工具与 View 保留过渡。
- `rmb-agent` skill 增查询段：同名先澄清工号；不把角色分配推断为有效权限；不把职责指定推断为办理权。
- 界面登记与 `sync.mjs` 快照机制不动；查询工具不注册写通道。
- 退出：`npm test`、`npm run test:session`、`npm pack` 与隔离安装通过；文字会话能答 Q01。

- 落地记录：`rmb_query` Capability 提供 `rmb_describe`（概念目录与口径）与 `rmb_query`（只读 GraphQL，errors 按失败处理）；`api.mjs` 增 graphql 客户端并同步 vendor 快照；skill 增 §2.2a 组合式查询段。插件 23 项测试、会话集成 2 项、旧工作台 113 项、npm pack 均通过。
- 未验证：隔离 DSH 安装与真实模型对话（P4 联调）；文字会话答 Q01 须以真实联调为证。

### P4 验收

正向八问：

| 编号 | 问题 |
|---|---|
| Q01 | 张三有哪些角色？（含停用并标注状态） |
| Q02 | 哪些员工拥有出纳角色？ |
| Q03 | 哪些在职员工没有分配角色？ |
| Q04 | 哪些员工分配了已停用的角色？ |
| Q05 | 出纳角色配置了哪些权限？ |
| Q06 | 哪些角色具有报销审批授权？ |
| Q07 | 张三承担哪些流程职责？ |
| Q08 | 每个角色分别有多少名在职员工？ |

负向：同名员工先澄清；账号标识不等于工号；未绑定账号；E1002 越权；会话中途撤权；停用账号；本人查询不得枚举他人。

泛化判据：hold-out 问题集（登记概念上的新组合）零代码改动可答。

真实联调走 `scripts/rmb-agent-dev.sh up / ask / smoke`，核对助手通道审计；区分业务桩与真实联调结果，出验收记录。

### P5 后续扩展（另行立项，不进本轮）

- 业务概念扩面（备用金、报销单、票据、资金安排）并注入本人行范围；派生字段接现有服务。
- 受控聚合与统计、通用查询结果 View、EDL→SDL 生成器产品化、agentic-ui 框架抽离评估。

## 4. 主要风险

| 风险 | 处置 |
|---|---|
| BOM 与 Boot 4 兼容性 | P1 spike 先证；失败回退受控 JSON 协议，语义层设计不变 |
| 自定义 ORM 无 Spring Data 集成 | DataLoader 与查询服务手工批量化；分页在查询服务内实现 |
| GraphQL 部分错误被当成空结果 | 插件按失败处理任何 `errors`；负向测试守护 |
| 聚合与存在性判断泄漏 | 可见性矩阵覆盖统计口径；越权聚合拒绝而非静默过滤 |
| 双套模型漂移 | 可见性矩阵为唯一授权输入；SDL 与 EDL 一致性由测试守护 |

## 5. 权威归属

| 事实 | 家 |
|---|---|
| 概念、关系、属性 | EDL 模型 |
| 谁能看到什么 | [查询可见性矩阵](../../domain/spec/cross-cutting/query-visibility.md)（草案，评审后生效） |
| 查询行为与完成判据 | [UC-12-04](../../domain/spec/modules/module-12-access-control/use-cases/UC-12-04-授权与职责事实查询.md)（草案） |
| 角色披露与授权组合 | REV-QUERY-01 / REV-QUERY-02 |
| 协议选型与回退条件 | TECH-20261213-01 |
