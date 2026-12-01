# 04 · 消费与报销模块设计说明

> 状态：设计说明。模块对应 [module-02 报销](../../../spec/modules/module-02-reimbursement/README.md)，设计视图编号 04（两套编号的对应见 [00 应用架构说明 §2](../00-architecture/00-architecture.md)）。
>
> 图形：[04 消费与报销](uml/04-reimbursement.svg) · [04a 消费生命周期](uml/04a-expense-lifecycle.svg) · [04b 报销生命周期](uml/04b-reimbursement-state.svg) · [04i 报销凭证集成](uml/04i-evidence-integration.svg)
> 源码：[04-reimbursement.puml](uml/04-reimbursement.puml) · [04a-expense-lifecycle.puml](uml/04a-expense-lifecycle.puml) · [04b-reimbursement-state.puml](uml/04b-reimbursement-state.puml) · [04i-evidence-integration.puml](uml/04i-evidence-integration.puml)

## 1. 模块功能概述

### 1.1 模块定位

消费与报销是执行段模块，承载两类职责：报销单内的消费登记与报销填报、公司认账及本张结算。消费登记与报销认账在同一边界内，不以 package 分隔；消费自登记起归属唯一一张报销单，不另设单外消费账（[REV-EXP-51](../../../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md)、[图册「UML 约定」](../../uml/README.md)）。

模型由四个核心业务概念和一个引用契约构成：

| 概念 | 职责 |
| --- | --- |
| 消费明细 | 员工对消费事实的主张，登记即归属唯一一张报销单；不是资金事实 |
| 报销单 | 承载提交轮次、状态与本单已选消费凭证的报销单据；备用金自创建即引用申请，直报以整单填报草稿在提交时同成败成立并引用申请 |
| 报销明细 | 报销单中的一行：引用一笔消费、配对至少一张本单已选消费凭证（提交时）、承载报销金额；必须与其引用的消费同属一张单 |
| 消费凭证引用 | 报销单访问凭证来源的 `ConsumptionEvidenceRef`，只保存身份来源机制与票面金额、币种、开票日期；不是凭证实体的副本 |
| 认账事实 | 公司认账的时间、金额与审批结论引用，批准后成立 |

### 1.2 核心能力

| 能力 | 说明 | 结果 |
| --- | --- | --- |
| 消费登记、修改与作废 | 本人在本单草稿内登记消费事实；单据可写时可修改或作废 | 消费归属本单；提交生效后拒绝修改作废 |
| 创建备用金报销草稿 | 首张由系统在放款成立后预建，后续张由员工新建；引用已放款申请，事由与归属沿申请定格 | 草稿成立，不另建收款账户；已有活动单时返回该单，不重复建单 |
| 创建直报填报草稿 | 填写公务事由与费用归属，系统从员工主数据取得收款资料；可并存多份 | 草稿成立，不成立费用申请、不开立账户 |
| 创建直报补报草稿 | 从已生效直报申请发起，事由、费用归属与收款账户沿申请只读 | 草稿成立并绑定该申请；不新增方案版本、不重复开户 |
| 活动报销单唯一 | 创建与提交时校验同一费用申请的活动报销单 | 至多一张；结清或作废后释放，可再建 |
| 凭证选入与配对 | 登记消费；把已准入凭证选入本单；再把本单已选凭证配对到明细 | 选入即单级独占；解除配对仍留本单；移出才释放占用 |
| 提交与门禁 | 明细、每行至少一张、全部已选恰好配对、金额勾稽、主体与占用等门禁 | 通过则冻结材料进入审批；否则保持草稿 |
| 直报一次提交 | 申请生效、零余额账户开立与报销单提交同一提交动作 | 三者同成败；任一失败整体不生效 |
| 认账 | 报销审批流程实例批准后公司认账 | 认账事实成立，冲减往来、预算认账即消耗 |
| 本张结算 | 按往来余额方向分流补付、平账或中间张结清 | 本张报销结清；备用金经济结清为条件性结果 |

### 1.3 核心语义

- **消费是主张不是资金事实**：登记不产生账户交易，费用确认经认账成立（[REV-EXP-07](../../../doc/decisions/2026-11-14-expense-terminology.md)）。
- **首张由系统预建**：备用金放款成立后自动建立空白报销草稿，员工直接进入填报；自动预建只发生在放款时点，后续张由员工新建，建单失败不回滚放款（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）。
- **活动报销单唯一**：同一费用申请至多一张未结清且未作废的报销单；结清或作废后释放名额，可在同一申请再建；直报因此支持作废后重建与结清后补报，补报沿申请只读、不新增方案版本（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）。
- **消费归属由登记确定**：消费在报销单草稿内登记即归属该单，不再有「个人消费账」这一独立容器；一笔消费对应一条报销明细，提交生效后随单冻结（[REV-EXP-51](../../../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md)）。
- **单级选入与行级配对分离**：凭证先选入报销单，形成本单级独占；再与一条明细配对，表达对应消费。解除配对不移除本单已选凭证，移出凭证或整单作废才释放占用（[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md)、[UC-02-02 §7.1](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)）。
- **跨模块只取匹配参考**：报销核心通过本模块声明的 `ConsumptionEvidenceRef` 使用票面金额、币种和开票日期；凭证实体、归属、准入与校验留痕仍归消费凭证模块。来源绑定见 04i，报销核心不导入凭证实体类型。
- **两层结清**：本张报销结清（单据闭环）不等于备用金经济结清（往来归零）；中间张结清后借款仍可有余额（[UC-02-02 V5](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、[图册取舍 8](../../uml/README.md)）。
- **事由、归属与收款账户沿申请单**：报销单引用申请单定格内容，不自带（[费用申请公共规则](../../../spec/cross-cutting/expense-application-policy.md)）。直报草稿期由报销单暂存，提交时转由直报申请承载并定格（[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
- **直报草稿不先成立申请**：直报填报草稿只保存事由、归属、收款资料与单内消费明细，不成立费用申请、不开立账户；提交时申请生效、开户与报销单提交同成败，不出现只有申请生效的中间态。

## 2. 领域结构

[![04 消费与报销 — 单内消费、凭证选入、行级配对与认账](uml/04-reimbursement.svg)](uml/04-reimbursement.svg)

### 2.1 结构关系

概念、组合、凭证选入、行级配对、多重性与认账关系见图 04；消费凭证来源适配见图 04i；UML 语法无法表达的集合与同单约束见 §2.2。

视图取舍：

- 报销单—费用申请单的关联：一张报销单引用一份申请，申请端可被 `0..*` 张报销单引用（备用金分次、直报作废后重建与结清后补报），但同一申请至多一张活动报销单（`0..1`），活动性判定与校验见 §2.2 不变式 8；直报草稿期为空、提交时同成败成立并绑定；备用金关联资格（须执行确认）是跨模块状态前置，见 §3.2；
- 报销单直接持有 `0..*` 个 `ConsumptionEvidenceRef` 组成本单已选集合，不另建“本单选用凭证”实体；报销明细另持有自己的配对集合。草稿允许明细配对集合为空，提交时每行至少一张，且本单已选集合必须全部被行级配对精确覆盖；
- 凭证引用由 `(source, id)` 识别来源对象；EDL 的引用身份机制负责该识别，UML 只展开匹配参考字段。来源绑定只映射票面金额、币种与开票日期，不在报销单复制归属、准入、发票编号或购买方等来源事实；
- 资金安排不展开：直报补付安排以报销单为来源的绑定见图 06i，报销单不持有安排集合；认账交易继承见图 05i。

### 2.2 不变式

仅列 UML 语法无法表达的约束；门禁与票据绑定规则以 [UC-02-02 §7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md) 为权威。

1. **明细与消费同单**：报销明细引用的消费明细必须与明细同属一张报销单（`明细.消费.所属单 = 明细.所属单`）；UML 多重性无法表达这条跨关联约束，由领域校验兜底（UC-02-02 §7.1、[REV-EXP-51](../../../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md)）。单内一笔消费至多一行由 `0..1` 多重性表达，不在此列。
2. **单级占用排他**：凭证选入某张未作废报销单后，不得同时由另一张未作废报销单选入；选入建立占用，解除行级配对不释放占用。只有移出凭证或整单作废释放（[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md)、UC-02-02 §7.1）。
3. **行级配对为单级集合子集**：每个明细的配对凭证必须属于本单已选集合；一张凭证至多配对一条明细，一条明细可配对多张。草稿允许存在未配对凭证；提交要求明细非空、每行至少一张，且本单已选集合等于各行配对集合的无重复并集。
4. **消费作废与删行只解除配对**：消费转为已作废或报销明细被删除时，相关凭证配对解除，凭证仍属于本单已选集合；已保存明细不得引用已作废消费（UC-02-01 §6.2、UC-02-02 §7.1）。
5. **逐行金额勾稽**：每行同时满足消费金额 ≥ 报销金额、所配对凭证票面金额合计 ≥ 报销金额；单内同一消费不重复出现（UC-02-02 §7，UC2-T2/T3）。
6. **一笔消费只被一张报销单认账**：消费不可重复认账（UC-02-02 §7）。
7. **至多一笔认账交易**：一张报销单至多一笔认账交易（[图册「申请方案模型」交易段](../../uml/README.md)、[REV-EXP-36](../../../doc/decisions/2026-11-17-transaction-contexts.md)）。
8. **关联基数与活动单唯一**：一张报销单恰好引用一份费用申请单；一份费用申请单可被多张报销单引用，但至多一张活动报销单（未结清且未作废，即草稿、待审批、已认账待结算），创建与提交均校验，已有活动单时不建立第二张，既有活动单及其材料不变。报销单结清或作废后释放名额，可在同一申请再建；备用金借款经济结清后不得再建。关联资格（备用金须执行确认）是本条之外的另一项前置，见 §3.2（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md) 部分取代 [REV-EXP-26](../../../doc/decisions/2026-11-15-direct-reimbursement-cardinality.md)）。
9. **直报草稿提交前不成立申请**：直报填报草稿不引用费用申请、不开立账户；一次提交内申请生效、开户与报销单提交同成败，申请绑定后不得换绑（UC-02-03 §4–§7、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
10. **单据作废连带消费作废**：报销单转已作废时，全部行级配对解除、本单已选凭证移出并释放占用，全部消费明细转为已作废、报销明细终止；原始凭证及其校验、准入留痕保留（[REV-EXP-51](../../../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md)、[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md)）。

### 2.3 状态机视图

[![04a 消费生命周期](uml/04a-expense-lifecycle.svg)](uml/04a-expense-lifecycle.svg) [![04b 报销生命周期](uml/04b-reimbursement-state.svg)](uml/04b-reimbursement-state.svg) [![04i 报销凭证集成](uml/04i-evidence-integration.svg)](uml/04i-evidence-integration.svg)

状态主体分别是消费明细（图 04a）与报销单（图 04b），迁移、守卫与票据绑定时机见图。图外补充：

- 消费的有效/已作废属于消费自身，可写性取决于所属单据状态；消费作废时只解除相关行级配对，凭证仍留本单；单据不可写时的修改作废拒绝见图 04a 自迁移；
- 报销单草稿有三种来源：备用金放款成立后由系统预建首张、后续张由员工新建（均引用申请），直报填报草稿暂存事由、归属与收款资料；直报提交时先成立并绑定申请，再进入待审批，三者同成败（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)、UC-02-03 §5–§6）；
- 驳回回草稿后保留明细、本单已选凭证、行级配对与申请引用；直报可整单修订后按新轮次重提，也可作废终止——作废后全部配对解除、本单已选凭证移出并释放，消费一并作废、明细终止，已成立的直报申请保留，可在其上重建报销单（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)、[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md)）；
- 报销单批准后成立认账事实并登记认账交易、往来变动与预算消耗，跨模块效果由应用编排协调（见 §3.3）；备用金三个结算分支（中间张、平账、补付完成）与直报补付完成均汇入「本张报销已结清」。

### 2.4 待办（task-driven）

报销单的两类员工待办由 `task-driven.edl` 承载，任务壳是运行时的 `TSKTask`，单据状态机不复制待办语义：

| 待办 | 建立 | 结束 | 归属 |
|---|---|---|---|
| 草稿待提交 | 报销单成立（`draftOpened`） | 提交或作废 | 填报本人 |
| 被驳回待修改 | 驳回回草稿（`rejected`） | 再提交或作废 | 填报本人 |

- 驳回可能多轮：每轮驳回各建一条，结束走手工收口而不是 `task-finish on`（后者的扩展查询在第二轮会抛 `NonUniqueResultException`），见 [REV-EXP-53](../../../doc/decisions/2026-12-01-task-driven-task-entity.md)；
- 草稿待提交对系统预建的空白草稿同样生效：放款建单即建待办，员工提交或作废后结束（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）；
- 单据的 `draft/submitted` 只表达业务进度与门禁，待办列表一律读任务表。

## 3. 对外接口

> 接口是用例动作的边界投影，规则以用例为权威；输入列业务事实，签名与参数结构待 EDL 阶段落定。

### 3.1 服务接口

**消费登记**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 登记消费 | 员工本人 | 消费时间（精确到分钟）、金额、场景、费用类型、支付方式 | 登记入本单，成为一行明细 | [UC-02-01 步骤 1–3](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md) |
| 修改消费 | 员工本人 | 消费标识、替换内容 | 身份不变整体替换；所属单据不可写或已作废拒绝 | UC-02-01 V1 |
| 作废消费 | 员工本人 | 消费标识 | 留痕不再参与本单报销；相关凭证配对解除但凭证仍留本单；单据不可写或已作废拒绝 | UC-02-01 V2 |

**报销填报与结算**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 创建备用金报销草稿 | 系统（放款后预建）／员工本人（后续张） | 费用申请标识 | 校验关联资格与活动单唯一，事由归属沿申请定格；首张由放款事件触发 | [UC-01-01 步骤 10](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#5-主事件流)、[UC-02-02 步骤 1](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、V10/V11 |
| 创建直报填报草稿 | 员工本人 | 公务事由、费用归属 | 系统从员工主数据取得收款资料，草稿成立；不成立申请、不开户 | [UC-02-03 步骤 1–2](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、V1 |
| 创建直报补报草稿 | 员工本人 | 已生效直报申请标识 | 绑定该申请，事由、归属与收款账户沿申请只读；校验活动单唯一；不成立申请、不开户 | UC-02-03 V8、[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md) |
| 选入消费凭证 | 员工本人 | 报销标识、凭证身份 `(source, id)` | 来源校验准入与本人归属；本单未占用时加入已选集合，立即建立单级独占；不要求已有配对 | UC-02-02 2.b、V12/V14–V16 |
| 配对消费凭证 | 员工本人 | 报销标识、明细标识、本单凭证身份 | 配对集合增加；凭证不属本单、已配其它明细时拒绝；一行可多次配不同凭证 | UC-02-02 2.c、V12 |
| 解除凭证配对 | 员工本人 | 报销标识、明细标识、本单凭证身份 | 从该行配对集合移除；凭证仍留本单并保持独占 | UC-02-02 §7.1 |
| 移出消费凭证 | 员工本人 | 报销标识、本单凭证身份 | 若已配对则同次解除，再从已选集合移除并释放占用；失败整体不变 | UC-02-02 §7.1 |
| 保存草稿 | 员工本人 | 报销标识、直报的事由与归属、登记消费、明细、逐行报销金额 | 只保存消费和金额等输入；不得由明细并集推导、替换或释放本单已选凭证 | UC-02-02 步骤 2、V1/V9/V12；UC-02-03 步骤 3、V1 |
| 提交 | 员工本人 | 报销标识 | 检查每行至少一张、已选凭证全部且恰好配对及其它门禁；通过后冻结材料。直报申请生效、开户与报销单提交同成败 | UC-02-02 步骤 3–4、V4；UC-02-03 步骤 4–6、V3 |
| 作废草稿 | 员工本人 | 报销标识、作废原因 | 解除全部配对、移出全部已选凭证并释放占用；消费作废、留痕不可再提交；已成立的直报申请保留，可在其上重建报销单 | UC-02-02 V2；UC-02-03 V2/V8；REV-EXP-52、REV-EXP-55 |
| 提交即启动审批 | 报销提交（经编排） | 报销标识、申请人 | 建立报销审批流程实例，按「财务审批」职责解析审批人 | UC-02-02 步骤 5、REV-EXP-47 |
| 登记审批结论 | 报销审批人 | 审批标识、批准/驳回、审批意见 | 批准进入认账；驳回回草稿保留占用并留痕 | UC-02-02 步骤 5–6、V3 |
| 登记认账 | 应用编排 | 报销标识 | 认账事实成立，冲减往来、预算消耗 | UC-02-02 步骤 7 |
| 派生结算方向 | 应用编排 | 报销标识、实际往来余额 | 备用金分流 V5/V6/V7/V13；直报形成补付安排 | UC-02-02 步骤 8–9 |
| 登记补付事实 | 应用编排 | 补付安排及执行确认 | 「已办理」登记，往来归零；匹配事后核对 | UC-02-02 步骤 10–11、V8 |
| 登记本张结清 | 应用编排 | 报销标识、结清依据 | 本张报销已结清 | UC-02-02 V5/V7/V13、步骤 12 |
| 接收结清完成结果 | 费用申请（经编排） | 申请标识、结清结果 | 备用金补付/平账完成后登记本张结清 | [UC-01-03 §4](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md) |

余额与变动历史查询经往来结算服务（[05 §3.1](../05-current-account/05-current-account.md)），不在本模块另建查询接口。

### 3.2 接口语义

- **关联资格与活动单唯一**：备用金仅执行确认后可关联草稿（[REV-EXP-09](../../../doc/decisions/2026-11-14-advance-reference-eligibility.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)），放款成立后首张由系统预建（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）；同一申请至多一张活动报销单，创建与提交均校验，结清或作废后释放；直报草稿不引用申请，提交时同成败成立申请并绑定，作废后可在原申请重建、结清后可补报，补报不新增方案版本（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
- **直报整单提交**：事由、归属、系统取得的收款资料与材料在同一草稿内形成；门禁在申请建立之前执行，任一步失败整体不生效（UC-02-03 §4、§7）。
- **选入条件**：凭证已准入、归属本人，且未被其它未作废报销单占用；选入只建立本单占用，不与明细自动配对。来源资格失败拒绝选入，既有集合不变（UC-02-02 §7.1、V12）。
- **配对条件**：配对凭证必须来自本单已选集合；一张凭证至多配一条明细。解除配对保留本单占用；移出凭证先解除配对再释放占用（REV-EXP-52、UC-02-02 §7.1）。
- **提交覆盖**：草稿允许未配对凭证；提交要求每条明细至少一张、每个配对项属于本单、各行集合两两互斥，且本单已选集合等于各行配对集合的无重复并集。失败后草稿、已选与配对均保留（UC-02-02 §7.1、V4）。
- **提交即冻结、不可撤回**：审批结论前只能等驳回后修改；驳回保留明细、已选凭证与配对，同一报销单新轮次重提（UC-02-02 §7、V3）。
- **认账即消耗预算**：借款冻结转消耗、直报直接计入；差额释放在 UC3 关账（UC-02-02 §4）。
- **补付等待**：未执行确认时不登记补付及本张结清，认账结果与往来余额保持；等待流水匹配不再属于补付等待（V8，[REV-EXP-27](../../../doc/decisions/2026-11-15-payment-waiting.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)）；银行失败/退汇按 [REV-EXP-17](../../../doc/decisions/2026-11-14-bank-return-deferred.md) 延期。
- **生效后只前向**：冲销/更正单挂 TODO（UC-02-02 §7–§8）。

### 3.3 调用方责任（应用编排）

按 [05 设计书 §3.3](../05-current-account/05-current-account.md) 与 [00-architecture §3](../00-architecture/00-architecture.md) 的责任划分：认账交易由本模块创建（方向 `−`，UC-02-02 规则投影），经编排以有符号金额调用账户记账；编排顺序与账户不判断交易类型的契约见 00-architecture §3 依赖方向规则。直报提交由应用编排在同一事务内调用费用申请服务成立申请与开户，再调用报销单提交；任一步失败整体回滚（UC-02-03 V3）。直报补付安排由本模块请求资金执行形成，`FundSourceRef` 绑定由本模块声明（见 §4）；备用金补付/平账的收付与结清归 UC-01-03，完成后经「接收结清完成结果」交回。事务边界与失败恢复归应用编排。

### 3.4 依赖外部的接口

| 外部 | 接口内容 | 用途 |
| --- | --- | --- |
| 费用申请 | 申请引用资格与内容查询、直报申请成立与生效（[01 §3.1](../01-application/01-application.md)） | 创建备用金草稿校验资格，事由归属收款账户沿申请快照；直报提交时成立申请并开立零余额账户 |
| 消费凭证 | 按 `(source, id)` 核验已准入、归属与来源主体；由来源绑定形成金额、币种、开票日期快照（[03 §3.1](../03-evidence/03-evidence.md)、[04i](uml/04i-evidence-integration.svg)） | 选入条件、提交资格与票面金额勾稽 |
| 往来结算 | `postTransaction`、`balanceOf`、`entriesOf`（[05 §3.1](../05-current-account/05-current-account.md)） | 认账记账、结算方向依据与余额查询 |
| 资金执行 | 安排形成请求、执行确认、匹配确认与有效性核对（[06 §3.1](../06-fund-execution/06-fund-execution.md)） | 直报补付「已办理」登记；匹配事后核对 |
| 预算系统（外部权威） | 冻结转消耗、直接消耗 | 认账即消耗；直报消耗编排细节待确认（UC-02-02 §8） |
| 流程职责 | 按职责码取审批参与者（[02 §3.1](../02-organization/02-organization.md)） | 报销审批节点解析「财务审批」责任人，未指定即启动失败 |
| 访问控制 | 受保护动作权限判定 | 填报与结算动作门禁（[00-architecture §3](../00-architecture/00-architecture.md)） |

### 3.5 消息接口

认账生效、本张结清等消息接口后续补充，当前不定义。

## 4. 扩展

1. **认账交易子类**：本模块拥有报销认账交易，继承往来结算抽象交易，见 [05i](../05-current-account/uml/05i-transaction-integration.svg)；新增交易按 [05 §4.2](../05-current-account/05-current-account.md) 步骤办理。
2. **`FundSourceRef` 绑定**：直报补付安排以报销单为业务来源，绑定由本模块声明；契约与集成视图见 [06i](../06-fund-execution/uml/06i-fund-integration.svg)（[REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)）。补付交易的往来上下文仍是费用申请，与安排来源分别回答资金理由与往来归属。
3. **消费与凭证引用**：本期消费仅手工登记，报销明细不另设平行类型；消费凭证经 `ConsumptionEvidenceRef` 引用，只与金额、币种、开票日期三个匹配参考字段跨边界。OCR/外部订单导入移出本期（[REV-EXP-25](../../../doc/decisions/2026-11-15-expense-entry-review.md)、[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md)）。

## 5. 需求追溯

视图级追溯与场景走查见 [uml/README.md](../../uml/README.md)；本节只列本说明关键设计点的直接依据。

| 设计点 | 需求依据 |
| --- | --- |
| 消费在报销单内登记、编辑窗口与随单作废 | [UC-02-01 §4–§7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md)、[REV-EXP-51](../../../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md)、[REV-EXP-25](../../../doc/decisions/2026-11-15-expense-entry-review.md) |
| 凭证单级选入、行级配对、排他与释放时机 | [UC-02-02 §7.1](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md) |
| 消费凭证引用与来源绑定 | [04i](uml/04i-evidence-integration.svg)、[UC-16-01 §4–§7](../../../spec/modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md)、[REV-EXP-29](../../../doc/decisions/2026-11-15-evidence-reception-review.md) |
| 直报整单填报、一次提交同成败 | [UC-02-03 §4–§7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md) |
| 多份草稿并存、作废终态与一票至多一行的配对 | [UC-02-03 V2/§7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、[REV-EXP-46](../../../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)、[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md) |
| 关联资格与直报基数 | [REV-EXP-09](../../../doc/decisions/2026-11-14-advance-reference-eligibility.md)、[REV-EXP-26](../../../doc/decisions/2026-11-15-direct-reimbursement-cardinality.md) |
| 放款后预建首张草稿、活动单唯一、直报作废重建与补报 | [UC-01-01 步骤 10](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#5-主事件流)、[UC-02-02 §7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#7-业务规则)、[UC-02-03 V8](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md) |
| 门禁、冻结与驳回重提 | [UC-02-02 §4–§7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md) |
| 认账交易与往来冲减、两层结清 | [UC-02-02 V5/V7/V13](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、[REV-EXP-36](../../../doc/decisions/2026-11-17-transaction-contexts.md)、[REV-EXP-15A](../../../doc/decisions/2026-11-14-advance-settlement-directions.md) |
| 补付等待与安排来源 | [REV-EXP-27](../../../doc/decisions/2026-11-15-payment-waiting.md)、[REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md) |
| 币种本期 CNY | [币种规则](../../../spec/cross-cutting/currency-policy.md) |

## 6. 待裁决

| 问题 | 现状 | 裁决方向 |
| --- | --- | --- |
| 报销限额来源 | 门禁只引用限额，不建政策配置模型 | module-14 费用标准待建，随 UC-02-02 §8 裁决 |

用例级待评审事项不在此重复：生效后更正、撤回、并发登记、直报预算消耗编排见 [UC-02-02 §8](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)，消费并发与暂存草稿见 [UC-02-01 §8](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md)，提交同成败补偿与驳回后收款资料生效时点见 [UC-02-03 §8](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)。
