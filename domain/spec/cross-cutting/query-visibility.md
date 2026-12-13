# 查询可见性矩阵

> 状态：✅ 已确认（2026-12-13 用户逐项评审确认，见 [REV-QUERY-03](../../doc/decisions/2026-12-13-query-review-confirmation.md)）。授权组合与角色披露口径见 [REV-QUERY-01](../../doc/decisions/2026-12-13-agent-query-authorization.md)、[REV-QUERY-02](../../doc/decisions/2026-12-13-role-assignment-disclosure.md)。
> 定位：助手泛化查询的字段、关系与行范围授权唯一输入；查询行为归 [UC-12-04](../modules/module-12-access-control/use-cases/UC-12-04-授权与职责事实查询.md)，实施计划归 [generalized-query-plan.md](../../../design/agent-driven/generalized-query-plan.md)。
> 首批范围：员工、授权角色、授权项、流程职责四个概念。

## 1. 通用规则

- QV-R1 每次查询请求重新鉴权；令牌撤销、账号停用、终止、待首改即时拒绝（沿用 UC-12-03 与既有门禁）。
- QV-R2 行作用域由服务端注入，不接受调用方指定或扩大；本人查询的目标账号取自令牌绑定，不由参数传入。
- QV-R3 关系导航逐关系鉴权；跨概念关系按两端概念权限的交集判定（REV-QUERY-01）。
- QV-R4 存在性判断、计数与聚合同样过授权；不得借统计数字或反查绕过行范围。
- QV-R5 未授权时拒绝并给原因，不返回受限记录，也不泄露目标是否存在；查询失败不得以空结果代替。
- QV-R6 出站字段以本矩阵白名单为准；收款资料、凭证、令牌、绑定账号标识不在首批出站范围。
- QV-R7 查询深度 ≤ 2（根查询 → 关系 → 叶子字段），超限拒绝并提示收窄查询；分页上限沿用共享查询的 100。
- QV-R8 统计口径：角色成员计数按员工去重、只计在职；停用角色单列一行并标注状态，不混入启用角色合计。

## 2. 概念与字段

| 概念 | 可查询字段 | 授权条件 | 状态 |
|---|---|---|---|
| 员工 Employee | employeeId、name、status、accountBound | `management.read` + `organization:manageEmployee` | ✅ 已确认（沿用 P1 端点口径） |
| 授权角色 Role | code、name、status | `management.read` + `accessctl:configure` | ✅ 已确认（沿用 P1 端点口径） |
| 授权项 Grant | resourceCode、resourceName、actionCode、actionName、status | 随所属角色 | ✅ 已确认 |
| 流程职责 Duty | code、label、assigneeEmployeeId、assigneeName、assignedAt | `management.read` + `duty:configureDuty` | ✅ 已确认（沿用 P1 端点口径） |
| 本人授权角色 | 角色 code、name、status（仅角色清单，不含授权项摘要） | `read`（本人绑定账号） | ✅ 已确认（REV-QUERY-01/03） |
| 角色成员统计 RoleMemberCount | roleCode、roleName、roleStatus、onjobEmployeeCount | `management.read` + `organization:manageEmployee` + `accessctl:configure` | ✅ 已确认（QV-R8） |

## 3. 关系

| 关系 | 方向 | 授权条件 | 行范围 | 状态 |
|---|---|---|---|---|
| Employee.assignedRoles | 员工 → 角色分配（含停用，标注状态） | `management.read` + `organization:manageEmployee` + `accessctl:configure` | 全部在职与离职员工 | ✅ 已确认 |
| Role.members | 角色 → 成员员工（离职成员照常披露） | 同上交集 | 同上 | ✅ 已确认 |
| Role.grants | 角色 → 授权项 | `management.read` + `accessctl:configure` | 全部角色含停用 | ✅ 已确认 |
| Employee.duties | 员工 → 承担的流程职责 | `management.read` + `organization:manageEmployee` + `duty:configureDuty` | 全部员工 | ✅ 已确认 |
| self.assignedRoles | 本人 → 角色分配（含停用，标注状态） | `read` | 仅令牌绑定账号 | ✅ 已确认 |

## 4. 已确认细则（2026-12-13 评审）

- 本人角色查询仅返回角色清单（code、name、status），不含授权项摘要。
- 「未绑定账号」与「无角色分配」都返回空角色列表，靠 `accountBound` 字段区分；回答措辞须区分两者。
- 离职员工的角色分配照常披露，反查成员含离职员工并标注状态。
- Q08 统计按 QV-R8：按员工去重、只计在职、停用角色单列。
- 同名员工的澄清交互归提示层（skill），用例 V1 只约定「未选定不查询」的行为边界。
- 矩阵扩展到业务概念（备用金、报销单等）时的本人行范围声明方式，随 P5 立项，不在本轮范围。
