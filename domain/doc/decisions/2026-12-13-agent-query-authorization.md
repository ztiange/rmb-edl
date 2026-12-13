# REV-QUERY-01 · 助手查询的授权组合与本人角色可见性

- 裁决日期：2026-12-13；记录日期：2026-12-13。
- 确认依据：用户在泛化查询方案评审中明确裁决「跨员工查询要 management.read 加对应 RBAC，员工可查本人角色」。
- 背景：助手需要回答「张三有哪些角色」等跨概念查询。现有管理读取（[P1 记录](../../../design/agent-driven/agentic-plugin-p1.md) §4.2）只覆盖五个管理端点；员工经助手查询本人授权角色没有已确认口径。

## 确认结论

1. **跨员工与跨概念管理查询**沿用管理读取门禁：令牌须含 `management.read`，且账号具备对应业务 RBAC 权限。涉及多个概念的关系查询按各概念权限的交集判定，例如「员工的授权角色」须同时具备 `organization:manageEmployee` 与 `accessctl:configure`。
2. **员工可查询本人授权角色**：基础 `read` 能力即可，不要求 `management.read`，不要求任何管理 RBAC 权限。可见范围仅限本人绑定账号的角色分配，不得借本人查询枚举他人。
3. 本人角色查询与跨员工查询是两个独立入口口径；同一份可见性规则由服务端统一裁决，不因入口不同而放宽。
4. 授权判定沿用现行权限四条件与账号状态门禁（[UC-12-01](../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md) §7、UC-12-03）；令牌撤销、账号停用、待首改即时拒绝。

## 影响范围

- spec：查询可见性矩阵与查询用例按本结论起草（草案见[可见性矩阵](../../spec/cross-cutting/query-visibility.md)）。
- 实现：`app/agent/server` 查询端点按概念与关系分别鉴权；统一查询入口的字段级授权为新增机制，Controller 注解门禁保留。
- 会话只读边界不变，见 [TECH-20261211-01](2026-12-11-agent-ui-write-boundary.md)。

## 关联

- 角色披露口径见 [REV-QUERY-02](2026-12-13-role-assignment-disclosure.md)。
- 读侧协议选型见 [TECH-20261213-01](2026-12-13-graphql-read-protocol.md)。
