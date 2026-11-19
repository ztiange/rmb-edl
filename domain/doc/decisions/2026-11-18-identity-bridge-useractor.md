# REV-AC-07 · 可选流程身份桥：Account 挂 EmployeeUser，ApprovalActor 转 UserActor

- 记录日期、确认日期：2026-11-18。
- 确认依据：用户裁决（运行时 5.0.0 适配讨论中两次确认）：采用语料模式（shrclbp `RCEmployeeUser`）建立登录身份与平台流程身份的桥；发现与 REV-AC-03 冲突后，修正为**可选绑定**，保留 REV-AC-03。

## 背景

运行时 5.0.0（lang-edl-v5 `00dcb40`，clean-break 任务体系重构）删除 Task/TaskService 适配层：

1. `TSKTaskOwners.asTaskOwner(Party)` 强制要求 `UserActor`（`user : BaseUser` 非空），其它 Party 子类型须先转成 UserActor 再进流程（运行时 `tsktask.edl` 注释约定）；
2. `ProcessManager.getTask(Token)` 删除，流程待办直达 TSK（`TSKTask.extension : ProcessTaskExtension` 承载 token 与描述）。

rmb 原 `ApprovalActor extends Party` 在新运行时下无法注册待办；app 层 `SessionSystemUserService` 空实现也需落实会话身份。

## 确认结论

1. **organization 新增 `EmployeeUser extends BaseUser`**（`required employee : Employee`，userid 取工号），每员工至多一个；`Employee.asUser()` 反查（语料 `RCEmployee.asUser()` 模式）。
2. **Account 增加可选 `user : EmployeeUser`** 与 `bindEmployeeUser` 操作；**开通流程不变**——不依赖员工建档，授权判定（isAllowed）不读 user。REV-AC-03 全部条款继续有效；本桥不是外部身份接入（IdP/SSO），不触发 AC-03 第 5 点的后续评审。
3. **`ApprovalActor extends UserActor`**；`ApprovalActorDAO.^create(employee)` 在 `employee.asUser` 为空时自动创建 EmployeeUser（沿用运行时「TSKUserOwner 不存在则创建」的同一约定，平台身份在首次流程参与时建立）。
4. **会话桥**：app 层 `SessionSystemUserService` 经会话 accountId → Account → user 取平台 User；`getCurrentUserAsParty` 经 user.employee → ApprovalActor。未绑定账号的流程身份为空（纯管理账号可登录但不能成为流程参与者）。
5. 同一 EmployeeUser 至多绑定一个 Account（绑定时查重）。

## 替代与影响

- 不替代 REV-AC-03；为其补充可选身份桥。被否决的替代方案：required 绑定（推翻 AC-03「开通不依赖员工建档」）、Account 直接 extends User（本地密码策略与平台认证职责重叠）。
- 模块依赖表新增一行：访问控制 → 组织（可选身份桥 `Account.user`）；「访问控制独立于员工主数据」规则口径收窄为**授权判定**独立于员工主数据。
- 语料依据：shrclbp `organization.edl`（RCEmployeeUser/RCEmployee）、运行时 `process/User.edl`（UserActor/BaseUser）、`tsktask.edl`（Party→UserActor 约定）、test `user/Users.edl`（LSUserActor）。
- 失效条件：外部身份接入评审（AC-03 第 5 点）启动时，桥的形态重新裁决。

## 落地同步

UC-12-02 增流程 E（可选绑定）、UC-12-03 投影会话桥、cross-cutting/workflow-integration 更新 UserActor 约定；organization/accessctl/authorder 模型与 UML、AccountLifecycleTest 绑定测试、CashAdvanceTest 待办查询适配；app 层 SessionSystemUserService 实现会话桥。