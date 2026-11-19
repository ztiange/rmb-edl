# REV-EXP-24 · 申请形式多态承接类别行为

- 记录日期、确认日期：2026-11-15。
- 背景：`ExpenseApplication` 曾保留 `isPending`、`isAwaitingFund`、`isAdvance` 等类别状态判断与类别专属操作，调用方必须识别具体形式子类；新增形式或状态时须修改申请单。用户确认由抽象 `ApplicationForm` 承接共同形式行为，申请单只保存两类申请共同的事实，避免以类别分支破坏开闭原则。

## 确认结论

1. `ApplicationForm` 是申请单与具体类别形式之间的统一行为契约，承接形式与申请的匹配校验、可编辑性判断、提交和草稿作废；`ExpenseApplication` 通过当前方案唯一的逻辑 `form()` 委托这些行为，不按具体子类分支。
2. `ExpenseApplication` 只保存共同事实：申请人、申请分类、全部方案、当前方案与生效方案指针、生效时间及作废审计事实。申请单不保存申请金额、收款账户、借款、放款或经济结清等备用金专属事实，也不提供待审批、待放款等类别状态判断或批准、驳回、放款、结清等类别专属操作。
3. `AdvanceApplicationForm` 保存申请金额、收款账户快照、借款引用、放款时间与经济结清时间，承接提交门禁、预算占用、批准生效、驳回释放预算、修订、放款与经济结清等备用金专属行为。
4. `DirectApplicationForm` 不保存预支字段，承接提交即登记生效与草稿作废；直报不产生借款、预算占用、审批流程或放款、结清状态。
5. `ApplicationProposal` 继续保存某一轮共同业务内容、起草与提交事实及预算占用引用；提交、生效和作废仍是单据级共同事实，但状态迁移由具体形式多态决定。
6. 类别专属用例可以显式使用对应具体形式，例如审批使用 `AdvanceApplicationForm`；该用法不得反过来把类别状态或类别专属操作上推到申请单。
7. 持久化仍沿用申请方案上的两个具体形式关联作为 JPA 适配；`form()` 是唯一业务访问入口，两个具体关联不构成申请单或方案的类别行为接口。

## 实现约束

- EDL 中 `ApplicationForm` 为抽象实体，共同操作为无实现的抽象操作；两个具体子类各自实现并运行本类别状态机。
- UML 类图按约定不列方法；抽象形式及其两个子类表达行为契约的归属，具体状态迁移见图 01a、01b。
- 申请方案保留 `advanceForm` 与 `directForm` 两个具体关联只用于持久化“二选一”；业务读取统一经 `form()`，替换内容时集中校验恰好一个形式且类型与申请分类一致。

## 影响与替代范围

- 本记录收紧 [REV-EXP-22](2026-11-15-form-owned-state-machines.md) 第 4 点：“单据级审计事实”仅指两类申请共有的生效与作废事实，不含备用金专属的借款、放款、经济结清事实；并替代第 6 点中“申请单上的类别状态查询只是对当前形式状态的派生投影”的旧口径。当前方案的可编辑性由当前形式状态决定这一结论继续适用。
- [REV-EXP-22](2026-11-15-form-owned-state-machines.md) 的状态主体、生命周期划分及修订保留规则继续适用；[REV-EXP-23](2026-11-15-approval-record-on-advance-form.md) 的单一 `form()` 访问器与审批流程归属继续适用。
- 不改变 [REV-EXP-19](2026-11-15-advance-receiving-account-required.md)、[REV-EXP-20](2026-11-15-expense-application-proposal.md)、[REV-EXP-21](2026-11-15-advance-loan-at-disbursement.md) 的业务结论。
- 现行要求投影归[费用申请公共规则](../../spec/cross-cutting/expense-application-policy.md)、[UC-01-01](../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)和[UC-01-02](../../spec/modules/module-01-expense-authorization/use-cases/UC-01-02-直报事由登记.md)。
- UML 静态结构归图 01，类别生命周期归图 01a、01b；EDL 落在 `src/model/authorder.edl`、`src/model/approval-process.edl`、`src/model/loan-integration.edl` 与 `src/model/reimbursement-integration.edl`，测试归 `CashAdvanceTest.edl` 与 `ReimbursementTest.edl`。

## 同日补充收敛

- 备用金形式是备用金申请状态的唯一权威。借款单只保存借款金额、放款时间与经济结清时间等资金事实，不再运行独立生命周期或提供申请状态的第二套判断。
- 首次放款安排与直报往来账户的业务来源均为费用申请单；首次放款的金额和收款账户取自申请生效方案中的备用金形式，直报开户由直报形式在登记生效时触发。
- 草稿保存保持当前方案身份，以新的草稿形式对象整体替换方案内容与旧形式对象；对象替换不产生新方案、审批流程或预算占用。
- `ApplicationProposal` 只允许草稿替换内容；`ExpenseApplication` 只允许本申请已提交的当前方案成为生效方案，并通过独立入口把新的草稿方案设为当前方案。
- 上述约束同步落到 EDL、图 01、01a、01b、费用申请公共规则、两个申请用例及模型测试；图 05 的借款到申请单关系继续表示借款只向原申请追溯。
