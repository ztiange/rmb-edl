// 泛化查询的业务语义目录（TECH-20261213-01 P3）。
// 字段与关系以查询可见性矩阵为准；授权由后端逐关系判定，目录只解释含义。
// 角色分配含停用并标注状态（REV-QUERY-02）；有效权限与能否办理不由查询回答。

const OVERVIEW = `可查询概念（管理查询需 management.read 令牌与对应权限，后端逐关系鉴权）：
- Employee 员工：employeeId、name、status(onjob/resigned)、accountBound；关系 assignedRoles（已分配授权角色，含停用）、duties（承担的流程职责）
- Role 授权角色：code、name、status(active/disabled)；关系 members（成员员工）、grants（授权项）
- Grant 授权项：resourceCode、resourceName、actionCode、actionName、status
- Duty 流程职责：code、label、assigneeEmployeeId、assigneeName、assignedAt；未指定时后三项为空

入口：
- employees(employeeId, name, status, page, size) → EmployeePage{asOf,page,size,total,items}
- roles(info, page, size) → RolePage{asOf,page,size,total,items}
- duties → [Duty]
- myRoles → [Role]（本人已分配角色，基础 read 令牌即可）
- roleMemberCounts → [RoleMemberCount{roleCode,roleName,roleStatus,onjobEmployeeCount}]
  （每个角色的在职成员数：按员工去重、只计在职；停用角色单列并标注状态）

口径提醒：
- 「有哪些角色」返回全部已分配角色并标注启用/停用；这不是「当前有效权限」。
- 「谁承担某职责」看 Duty 指定结果，不从角色成员推断；「能否办理」不由本查询回答。
- 姓名可能重名：命中多人时请用户选定工号，再用 employeeId 精确查询。
- 查询失败会报错，不会返回空结果冒充「没有」。
- 查询层级最多两层（根查询 → 关系 → 叶子字段），更深会被拒绝，请拆成多次查询。`

const CONCEPTS: Record<string, string> = {
  employee: `Employee 员工
字段：employeeId（工号，保留前导零）、name、status(onjob/resigned)、accountBound（是否绑定账号）
关系：assignedRoles → [Role]（全部角色分配，含停用并标注状态；需员工管理与角色配置权限交集）
      duties → [Duty]（承担的流程职责；需员工管理与职责配置权限交集）
示例：{ employees(name: "张三") { items { employeeId name assignedRoles { code name status } } } }`,
  role: `Role 授权角色
字段：code、name、status(active/disabled)
关系：members → [Employee]（成员员工，反查；需员工管理与角色配置权限交集）
      grants → [Grant]（授权项；需角色配置权限）
示例：{ roles(info: "出纳") { items { code members { employeeId name } } } }`,
  grant: `Grant 授权项
字段：resourceCode、resourceName、actionCode、actionName、status(active/disabled)
随 Role.grants 查询；启用的授权项不单独证明某账号当前具备有效权限。`,
  duty: `Duty 流程职责
字段：code(financeApproval/cashier)、label、assigneeEmployeeId、assigneeName、assignedAt
未指定时后三项为空。指定不赋权，也不改派在办任务。
示例：{ duties { code label assigneeEmployeeId assigneeName } }`,
}

export function describeConcept(concept?: string): string {
  if (!concept || !concept.trim()) return OVERVIEW
  const text = CONCEPTS[concept.trim().toLowerCase()]
  if (!text) return `没有登记名为「${concept}」的可查询概念。\n\n${OVERVIEW}`
  return text
}
