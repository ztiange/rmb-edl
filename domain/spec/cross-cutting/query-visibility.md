# 查询可见性矩阵（草案）

> 状态：2026-12-13 起草，待业务评审。授权组合与角色披露口径已裁决（[REV-QUERY-01](../../doc/decisions/2026-12-13-agent-query-authorization.md)、[REV-QUERY-02](../../doc/decisions/2026-12-13-role-assignment-disclosure.md)）；本矩阵的字段与关系清单、本人查询细则仍待逐项确认，未确认行不得作为实现前提。
> 定位：助手泛化查询的字段、关系与行范围授权唯一输入；查询行为归 [UC-12-04](../modules/module-12-access-control/use-cases/UC-12-04-授权与职责事实查询.md)，实施计划归 [generalized-query-plan.md](../../../design/agent-driven/generalized-query-plan.md)。
> 首批范围：员工、授权角色、授权项、流程职责四个概念。

## 1. 通用规则

- QV-R1 每次查询请求重新鉴权；令牌撤销、账号停用、终止、待首改即时拒绝（沿用 UC-12-03 与既有门禁）。
- QV-R2 行作用域由服务端注入，不接受调用方指定或扩大；本人查询的目标账号取自令牌绑定，不由参数传入。
- QV-R3 关系导航逐关系鉴权；跨概念关系按两端概念权限的交集判定（REV-QUERY-01）。
- QV-R4 存在性判断、计数与聚合同样过授权；不得借统计数字或反查绕过行范围。
- QV-R5 未授权时拒绝并给原因，不返回受限记录，也不泄露目标是否存在；查询失败不得以空结果代替。
- QV-R6 出站字段以本矩阵白名单为准；收款资料、凭证、令牌、绑定账号标识不在首批出站范围。

## 2. 概念与字段

| 概念 | 可查询字段 | 授权条件 | 状态 |
|---|---|---|---|
| 员工 Employee | employeeId、name、status、accountBound | `management.read` + `organization:manageEmployee` | 待评审（沿用 P1 端点口径） |
| 授权角色 Role | code、name、status | `management.read` + `accessctl:configure` | 待评审（沿用 P1 端点口径） |
| 授权项 Grant | resourceCode、resourceName、actionCode、actionName、status | 随所属角色 | 待评审 |
| 流程职责 Duty | code、label、assigneeEmployeeId、assigneeName、assignedAt | `management.read` + `duty:configureDuty` | 待评审（沿用 P1 端点口径） |
| 本人授权角色 | 角色 code、name、status | `read`（本人绑定账号） | 已裁决授权组合（REV-QUERY-01）；出站字段待评审 |

## 3. 关系

| 关系 | 方向 | 授权条件 | 行范围 | 状态 |
|---|---|---|---|---|
| Employee.assignedRoles | 员工 → 角色分配（含停用，标注状态） | `management.read` + `organization:manageEmployee` + `accessctl:configure` | 全部在职与离职员工 | 授权已裁决；关系落点待评审 |
| Role.members | 角色 → 成员员工 | 同上交集 | 同上 | 待评审 |
| Role.grants | 角色 → 授权项 | `management.read` + `accessctl:configure` | 全部角色含停用 | 待评审 |
| Employee.duties | 员工 → 承担的流程职责 | `management.read` + `organization:manageEmployee` + `duty:configureDuty` | 全部员工 | 待评审 |
| self.assignedRoles | 本人 → 角色分配（含停用，标注状态） | `read` | 仅令牌绑定账号 | 授权已裁决；细则待评审 |

## 4. 待评审事项（TODO）

- [ ] 本人角色查询是否同时披露角色下授权项摘要，还是仅角色清单。
- [ ] 无绑定账号的员工与无员工绑定的账号，查询返回口径（区分「未绑定」与「无分配」）。
- [ ] 离职员工的角色分配是否照常披露（建议照常，与员工档案保留可查一致）。
- [ ] 计人数（Q08）的统计口径：按员工去重、在职过滤、停用角色是否单列。
- [ ] 同名员工的澄清交互归用例还是提示层。
- [ ] 矩阵扩展到业务概念（备用金、报销单等）时的本人行范围声明方式，随 P5 立项。
