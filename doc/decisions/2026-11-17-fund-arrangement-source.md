# REV-EXP-37 · 资金安排的业务来源与引用链

- 记录日期、确认日期：2026-11-17。
- 背景：资金安排的完整定义只在图 07 中出现；图 01 仅表达首次放款且基数写成 0..1，图 04 未引用直报补付安排，图 05 的收付交易只显示匹配标识，无法从业务视图完整追溯资金安排及其来源。
- 确认依据：用户确认直报补付安排的业务来源引用指向报销单，并要求在其他业务视图中补齐资金安排引用。

## 确认结论

1. 资金安排归资金执行拥有。来源业务单据成立时请求形成安排；来源业务不另造安排对象，不以集合关系持有安排。
2. 每笔安排恰好引用一份业务来源单据，来源单据与安排为一对多；具体数量约束仍由各来源用例维护。备用金首次放款、退款及差额补付以费用申请单为来源；直报补付以报销单为来源。
3. 收付交易保留资金安排标识与有效匹配标识。交易通过安排追溯业务来源，通过匹配组追溯银行流水；匹配标识不替代安排标识。
4. 资金安排生命周期为「待办理 → 已办理 / 待匹配 → 已匹配」；解除匹配后回到「已办理 / 待匹配」，原匹配及解除记录保留。
5. 匹配组生命周期仍由图 07a 独立表达，不并入资金安排状态。

## 影响与替代范围

- 调整 [图 01](../../design/uml/diagrams/01-application.puml)、[图 04](../../design/uml/diagrams/04-reimbursement.puml)、[图 05](../../design/uml/diagrams/05-current-account.puml)及[图 06](../../design/uml/diagrams/06-settlement.puml)，新增[图 07b](../../design/uml/diagrams/07b-fund-arrangement-lifecycle.puml)。
- 在 [UC-02-02 步骤 9](../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#5-主事件流)明确直报补付安排以报销单为业务来源；[UC-01-03](../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)明确退款与差额补付安排以原备用金申请为来源。
- 补充 [UML 图册说明](../../design/uml/README.md)及[资金执行模块说明](../../spec/modules/module-13-fund-execution/README.md)。
- 图 07 以 `«ref-contract»` 展开 `FundSourceRef`；新增[图 10](../../design/uml/diagrams/10-integration.puml)，集中表达引用契约及费用申请单、报销单到 `FundSourceRef` 的 `«ref-binding»` 适配关系，明确资金执行不依赖具体来源类型。
- 现有 EDL 的 `ReimbursementFundService` 已以报销单为来源，其他资金安排已以费用申请为来源，本记录不改变模型或测试。
- 本记录补充 [REV-EXP-31](2026-11-15-settlement-account-model.md)与 [REV-EXP-36](2026-11-17-transaction-contexts.md)：收付交易的业务上下文仍是费用申请，资金安排的业务来源则可指向费用申请或报销单，两者回答不同问题。
