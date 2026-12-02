# REV-AC-12 · 账号以可选引用绑定责任主体

2026-12-02 用户确认。账号持有可空的 `AccountabilityRef`，首启管理员可以独立开通并获授管理角色。

- 访问控制定义 `AccountabilityRef`。账号至多绑定一个主体，查重和反查使用 `(source, id)`。显示名是绑定时的快照。
- 集成包绑定 `Employee`。员工建档联动和手工绑定均构造员工主体引用。管理员及开发账号可以在无主体的情况下开通和登录，授权按账号及角色判定。
- 应用需要员工身份时经集成包解析员工绑定。工作流继续使用 `WorkflowParticipantRef`，会话中的员工经独立绑定投影为工作流参与者。
- 本次替代 REV-AC-11 中 `Account.employee` 的直接关联。员工绑定、离职终止、首启管理授权和工作流留痕沿对应规则执行。

依据见 [账号生命周期](../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md) 和 [REV-AC-11](2026-12-02-workflow-participant-ref.md)。
