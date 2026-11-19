# REV-EXP-23 · 审批流程归备用金形式

- 记录日期、确认日期：2026-11-15。
- 背景：处理记录曾建模为申请方案上的通用流程实例，直报因此产生没有审批、待办或参与者的登记流程；申请方案也同时暴露两个具体形式关联。用户确认将审批流程改挂到备用金形式，直报不保留处理记录，并为申请方案提供单一逻辑形式访问器。

## 确认结论

1. 每份申请方案在业务上只有一个申请形式，通过 `form()` 单一逻辑访问器读取；具体类型必须与申请单分类一致。
2. `ExpenseApplicationApproval` 直接关联 `AdvanceApplicationForm`，不以致申请方案作为流程主关联；一份备用金形式至多对应一个审批流程实例。
3. 直报提交直接使直报形式登记生效并开立零余额往来账户，不建立审批流程、登记流程或其他处理记录；生效时间仍作为单据审计事实保留。
4. 驳回、修订继续新建方案及新的备用金形式。旧审批流程继续关联旧形式，不改写或迁移到新形式。
5. 审批参与者解析上下文以申请标识和备用金形式标识定位业务对象。

## 实现约束

- EDL 的 `abstract entity ApplicationForm` 生成 `@MappedSuperclass`，不能作为 JPA 关联目标；申请方案因此保留 `advanceForm` 与 `directForm` 两个具体持久化关联。
- 上述两个关联只表示二选一的持久化映射。业务代码通过 `form()` 读取单一形式，并在方案内容替换时集中校验“恰好一个形式”和“类型匹配申请分类”。
- 直报登记流程及其服务删除，不由流程实例承担状态迁移审计；直报形式状态机是唯一状态权威。

## 影响与替代范围

- 本记录替代 [REV-EXP-20](2026-11-15-expense-application-proposal.md) 第 4 点“直报方案关联登记流程”及每方案至多一个流程实例的通用表述；统一申请单、多方案、提交冻结、账户快照和历史保留规则继续适用。
- [REV-EXP-22](2026-11-15-form-owned-state-machines.md) 的状态归属规则继续适用；本记录进一步明确处理记录类型与形式子类的对应关系。
- 现行要求投影归[费用申请公共规则](../../spec/cross-cutting/expense-application-policy.md)、[UC-01-01](../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)和[UC-01-02](../../spec/modules/module-01-expense-authorization/use-cases/UC-01-02-直报事由登记.md)。
- UML 图 01 只关联备用金形式与审批流程，图 01b 不再出现流程实例；EDL 落在 `src/model/authorder.edl`、`src/model/approval-process.edl` 与 `src/model/loan-integration.edl`。
