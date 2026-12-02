# REV-AC-11 · 账号直接绑定员工，流程参与者统一为 WorkflowParticipantRef

- 记录日期、确认日期：2026-12-02。
- 确认依据：用户要求按当前运行时能力继续重构并提交；运行时 `TSKTaskOwners.newParticipantOwner` 已直接接受 `WorkflowParticipantRef`。

## 背景

[REV-AC-07](2026-11-18-identity-bridge-useractor.md) 建立身份桥时，运行时任务系统只接受 `UserActor`（平台身份非空）作为待办归属，因此增加 `EmployeeUser` 平台身份与 `ProcessActor` 流程参与者适配。

当前运行时已提供 `WorkflowParticipantRef` 与 `TSKParticipantOwner`：流程参与者可由来源模块通过 ref-binding 直接投影，任务系统不再要求先建立 `UserActor` 或平台用户。继续保留 `EmployeeUser` / `ProcessActor` 会让账号、员工与流程参与者之间多出两层仅用于适配的类型。

## 确认结论

1. **账号直接绑定员工**：`Account.employee : Employee` 可选；同一员工至多由一个账号代表，同一账号至多绑定一名员工。
2. **流程参与者统一为引用**：组织模块声明 `WorkflowParticipantFromEmployee for WorkflowParticipantRef`，以员工标识为引用标识、姓名为展示名；职责解析与待办归属都使用该引用。
3. **待办归属落参与人引用**：任务使用 `TSKParticipantOwner`，不再建立 `ProcessActor`。
4. **会话身份分层**：`SessionSystemUserService` 从会话 accountId 解析 `Account.employee`，`currentEmployee()` 返回员工、`getCurrentParticipant()` 返回员工投影的流程参与者；平台 `ISystemUserService.getCurrentUser()` 只为活动日志保留账号标识，不再承担流程参与者身份。
5. **业务约束不变**：绑定不参与开通、登录与授权判定；员工建档自动开通账号时同事务绑定该员工；未绑定账号可登录但不能成为流程参与者；解绑 / 换绑仍待裁决。

## 替代与影响

- 替代 [REV-AC-07](2026-11-18-identity-bridge-useractor.md) 结论 1–5 的技术形态（`EmployeeUser`、`ProcessActor`、`Account.user` 与会话经平台 User 取参与者）；其业务约束继续由本记录承接。
- 不替代 [REV-ORG-07](2026-11-19-onboarding-auto-bind-workflow-identity.md)：建档自动开通即由账号代表该员工的业务口径不变，只是绑定落点改为 `Account.employee`。
- 同步：`accctk.edl`、组织模块 ref-binding、任务驱动待办、职责解析接口、会话身份桥、领域与应用测试，以及 UC-12-02 / UC-12-03、02 / 07 设计书与 UML。
- 失效条件：运行时重新要求流程参与者必须为 `UserActor`，或引入外部身份接入并重新裁决参与者身份来源。
