# REV-EXP-58 · 稳定申请、不可变提交轮次与模式子类型

- 记录日期、确认日期：2026-12-03。
- 确认依据：用户确认同一张备用金申请可反复修订；每次成功提交冻结当轮材料；审批绑定该轮；报销引用最终批准材料。用户同时要求将备用金模式与直报模式分开，并先完成备用金模式，避免为兼容旧设计保留重复的申请形式对象。
- 背景：前版模型由申请方案、抽象 `ApplicationForm`、`AdvanceApplicationForm` 与 `DirectApplicationForm` 组成。草稿编辑会替换形式对象，审批又挂在备用金形式上，导致申请、轮次、审批和后续报销之间的身份关系复杂。现有业务只需要稳定申请身份、按成功提交形成的材料轮次，以及分别承载备用金和直报生命周期的具体申请类型。

## 确认结论

1. `ExpenseApplication` 是同一张费用申请的稳定身份，贯穿草稿、审批、放款、报销与结清。草稿编辑、驳回修订和重新提交均不替换该身份。
2. `ApplicationProposal` 表示一轮业务材料，保存事由、费用归属、金额、收款账户快照和提交事实。草稿阶段可在同一轮内修改；成功提交后该轮冻结且不可改写。
3. 驳回修订在同一 `ExpenseApplication` 下新建下一轮 `ApplicationProposal`，旧轮次及其审批记录保留。同一申请可以按此过程反复修订。
4. 审批流程直接绑定被提交的 `ApplicationProposal`。审批流程展示并处理的材料来自该轮冻结快照；修订后新审批不得覆盖或复用旧轮记录。
5. 报销单引用该 `ExpenseApplication` 的最终批准轮次读取事由、费用归属和收款账户。报销单保留自身填报金额、消费明细、凭证、报销审批和结算事实，不复制备用金申请材料对象。
6. 备用金模式与直报模式分别由独立文件中的 `AdvanceApplication`、`DirectApplication` 承载，并直接继承 `ExpenseApplication`。`ExpenseApplication` 只保存两种模式共享的申请身份、提交轮次、当前轮次、生效轮次和作废审计；`AdvanceApplication` 负责备用金全部生命周期、提交门禁、审批生效、放款与经济结清，`DirectApplication` 只负责直报生命周期。`ExpenseApplication` 内不得再通过分类字段、两个可空模式引用、运行时 `if` 或包装对象分派模式行为。
7. 本轮优先完成备用金模式全流程。直报模式保持既有行为兼容，后续可在其独立文件中继续简化，不与备用金模型耦合。

## 影响与替代范围

- 部分替代 [REV-EXP-20](2026-11-15-expense-application-proposal.md) 第 1、2、4、6 点中关于申请形式、修订复制形式和方案与流程关系的表述；稳定申请、提交后冻结、历史轮次保留、当前轮次与生效轮次等业务结论继续适用。
- 替代 [REV-EXP-22](2026-11-15-form-owned-state-machines.md) 第 1、7 点及实现约束中的申请形式子类结构；两条生命周期分离、申请单不再运行两类合并状态机的原则继续适用，状态主体改为 `AdvanceApplication` 与 `DirectApplication`。
- 替代 [REV-EXP-23](2026-11-15-approval-record-on-advance-form.md) 第 1、2、4、5 点及实现约束中的 `form()` 和备用金形式关联；审批流程绑定提交轮次，旧轮审批保留、直报不建立审批流程等结论继续适用。
- 替代 [REV-EXP-24](2026-11-15-form-polymorphic-behavior.md) 中 `ApplicationForm` 行为契约、形式多态和方案双形式关联的全部结构性结论；申请单只保存共同事实、备用金专属状态不回到申请单等边界继续适用。
- [REV-EXP-31](2026-11-15-settlement-account-model.md) 第 4 点中的“备用金形式”按本记录改称 `AdvanceApplication`，账户粒度、余额派生及结算边界不变。
- 现行要求投影归[费用申请公共规则](../../spec/cross-cutting/expense-application-policy.md)、[UC-01-01](../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)和[UC-02-02](../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)。
- 设计归图 01、01a、01b；EDL 落在 `domain/src/model/authorder/expense-application.edl`、`advance-application.edl`、`direct-application.edl`、`approval-process.edl` 与三个跨模块集成文件；共享申请事实用 `ExpenseApplication`，备用金入口与行为统一使用 `AdvanceApplication`，直报入口与行为统一使用 `DirectApplication`。

## 未确认事项

- 直报模式的进一步简化不包含在本轮范围。
- 放款后若业务允许再次修订备用金申请，其审批、资金安排与报销影响规则尚未确认，本记录不据此开放该路径。
