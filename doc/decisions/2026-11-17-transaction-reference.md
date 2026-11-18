# REV-EXP-38 · 交易引用契约取代抽象交易继承

- 记录日期、确认日期：2026-11-17。
- 背景：REV-EXP-34 与 REV-EXP-36 以往来结算的抽象「往来交易」承接四类具体交易的继承。评审要求交易采用与资金来源引用相同的契约与绑定形式，并移除继承表达。
- 确认依据：用户要求按资金来源引用的方式处理交易部分，移除继承内容。

## 确认结论

1. 往来结算定义 `TransactionRef«ref-contract»`，保存来源实体标识和来源类型；往来变动关联该契约，不编译引用具体交易类。
2. 备用金发放、员工退款、企业补付和报销认账交易各自拥有实体标识，并保留原有归属、业务上下文和收付条件；不再共享抽象父类。
3. 图 05a 集中表达四类来源交易到 `TransactionRef` 的绑定。每个 `«ref-binding»` 是独立适配器框，实现交易引用契约，并引用对应来源交易。
4. 绑定适配器所在模块依赖往来结算的交易引用契约；往来结算仍不反向引用费用授权、报销或任何具体交易类型。

## 影响与替代范围

- 替代 REV-EXP-34 的抽象交易继承设计，以及 REV-EXP-36 第 3 点中的抽象继承安排；具体交易的模块归属、业务上下文、收付登记条件与往来余额口径不变。
- 新增[图 05a](../../design/uml/diagrams/05a-transaction-integration.puml)，同步[图 00](../../design/uml/diagrams/00-modules.puml)、[图 05](../../design/uml/diagrams/05-current-account.puml)、[图 06](../../design/uml/diagrams/06-settlement.puml)及[图册说明](../../design/uml/README.md)。
- 同步 EDL 的 `TransactionRef` 契约、四类绑定与测试；不修改用例业务规则。
