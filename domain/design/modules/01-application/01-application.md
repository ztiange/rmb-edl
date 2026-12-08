# 01 · 费用申请模块设计说明

> 状态：设计说明。模块对应 [module-01 费用授权](../../../spec/modules/module-01-expense-authorization/README.md)，设计视图编号 01（两套编号的对应见 [00 应用架构说明 §2](../00-architecture/00-architecture.md)）。
>
> 图形：[01 费用申请](uml/01-application.svg) · [01a 备用金申请生命周期](uml/01a-advance-application-lifecycle.svg) · [01b 直报申请生命周期](uml/01b-direct-application-lifecycle.svg)
> 源码：[01-application.puml](uml/01-application.puml) · [01a-advance-application-lifecycle.puml](uml/01a-advance-application-lifecycle.puml) · [01b-direct-application-lifecycle.puml](uml/01b-direct-application-lifecycle.puml)

## 1. 模块职责

费用申请是费用的事前授权模块，承载备用金申请（审批 → 放款 → 员工欠款成立）与备用金放款后的独立结清。直报不再作为可独立办理的登记动作，其申请随直报报销单整单提交成立，填报归 [module-02 UC-02-03](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)。

模型只保留四类核心结构：

| 概念 | 职责 |
| --- | --- |
| 费用申请单 | 两种模式共享的稳定申请身份，保存申请人、全部提交轮次、当前轮次、生效轮次及作废审计事实 |
| 申请提交轮次 | 一轮业务材料的冻结边界，保存事由、费用归属、金额、收款账户快照、提交时间与预算占用引用 |
| 备用金申请 | 继承费用申请单，承载备用金状态机及提交门禁、审批结果、放款与经济结清 |
| 直报申请 | 继承费用申请单，承载与备用金隔离的提交生效与草稿作废状态机 |

备用金审批流程实例绑定 `ApplicationProposal`，不绑定可替换材料。报销单、资金安排和往来账户通过费用申请标识追溯稳定身份。

## 2. 结构

[![01 费用申请 — 稳定申请、提交轮次与模式子类型](uml/01-application.svg)](uml/01-application.svg)

### 2.1 关系与基数

- 一份费用申请至少有一个提交轮次，且始终有一个当前轮次。
- 备用金批准后，生效轮次指向被批准的冻结轮次；申请生效后方可形成放款安排。
- 备用金审批轮次与审批流程实例是一对零或一关系，每轮至多建立一条审批流程。
- `AdvanceApplication` 与 `DirectApplication` 直接继承 `ExpenseApplication`，每个申请实例恰好是其中一种具体类型；不存在分类字段或两个可空模式引用。
- 费用往来账户与报销单、资金安排对费用申请的引用均为入站引用，不在本图展开。

### 2.2 不变式

1. 草稿编辑只更新当前轮次内容，不替换申请或轮次身份。
2. 成功提交后轮次材料冻结；旧轮次不得被后续修订改写。
3. 审批只能作用于所属申请的冻结轮次，且只能批准或驳回当前待审批轮次。
4. 报销读取最终批准轮次；报销单自身保留报销金额、消费明细、凭证、报销审批和结算事实。
5. 一份备用金申请至多形成一笔发放交易，重复批准或重复放款不得增加欠款。
6. 模式行为只能由具体子类型状态机执行，共享基类不按模式分派命令。

### 2.3 材料共享

备用金审批只从绑定轮次读取冻结材料，不另存副本。报销单引用同一费用申请，并按最终生效轮次读取事由、费用归属和收款账户。两次业务审批因此共享同一申请事实和最终批准材料，不复制申请材料对象，也不建立第二套申请模式。

## 3. 生命周期

### 3.1 备用金

[![01a 备用金申请生命周期](uml/01a-advance-application-lifecycle.svg)](uml/01a-advance-application-lifecycle.svg)

状态主体为 `AdvanceApplication`：

`草稿 → 待审批 → 已驳回 / 已生效待放款 → 已放款 → 退款待办理 → 退款已办理 → 经济结清`

草稿可作废。提交守卫校验额度、预算占用和审批责任人，成功提交冻结当前轮次并为该轮建立审批流程。驳回释放本轮预算并保留轮次和流程，修订在同一申请下建立下一轮后回到草稿。批准原样全额并固定生效轮次，随后形成放款安排。执行确认后登记放款、开立往来账户并成立欠款，不等待流水匹配。员工发起退款时进入退款待办理，本人声明已办理后进入退款已办理，退款到账登记使命中余额归零后进入经济结清；零余额也可能由最后一张报销认账直接形成。所有上述输入都在 `AdvanceApplication` 状态机中声明。

### 3.2 直报

[![01b 直报申请生命周期](uml/01b-direct-application-lifecycle.svg)](uml/01b-direct-application-lifecycle.svg)

状态主体为 `DirectApplication`：

`草稿 → 已登记生效`，草稿可作废。

直报报销单整单提交时冻结当前轮次、登记申请生效并开立零余额往来账户，与报销单提交同成败。直报不进入备用金审批、放款或结清状态，本轮只保留与备用金隔离的最小兼容生命周期。

## 4. 待办

备用金申请的草稿、修订和余额待办以 `AdvanceApplication` 为宿主和目标。退款办理待办由对应的资金安排 Case 派发，结清入口沿安排来源定位原申请。报销填报待办以 `ReimbursementOrder` 为目标。

| 待办 | 建立 | 结束 | 归属 |
| --- | --- | --- | --- |
| 草稿待提交 | `AdvanceApplication` 进入草稿 | 提交或作废 | 申请人本人 |
| 被驳回待修改 | `AdvanceApplication` 进入已驳回 | 重新提交或作废 | 申请人本人 |
| 备用金余额待处理 | 已放款、余额大于零、无活动报销单且在途退款 | 新报销单成立、发起退款、余额归零或作废 | 借款员工本人 |
| 备用金退款待办理 | 退款安排成立 | 借款人声明已办理 | 借款员工本人 |

「备用金余额待处理」同时给出继续报销与发起结清两个动作。继续报销后由新报销单的填报任务接管；报销单结清或作废后若仍有余额，再由原申请重新出现该任务。任务不使用可替换的 `ApplicationProposal` 作为宿主，避免修订后产生无主任务。

Case 框架原生按宿主状态机迁移求值；新建同源报销单、其他报销单结清以及报销单作废都会改变原申请的余额任务条件而不改变申请状态。集成层因此在上述跨聚合事实变化后显式请求刷新原申请的 Case，而不引入无业务含义的状态或空转命令。

## 5. 对外接口

> 规则以用例为权威；接口只列业务事实与可见结果。

| 接口 | 输入 | 结果 | 用例锚点 |
| --- | --- | --- | --- |
| 创建备用金申请 | 申请人、事由、费用归属、金额、收款账户快照 | 首轮当前轮次与 `AdvanceApplication` 草稿成立 | UC-01-01 步骤 1–2 |
| 保存草稿 | 申请标识、完整材料 | 当前轮次内容更新，申请与轮次身份不变 | UC-01-01 V1 |
| 提交 | 申请标识 | 门禁通过后冻结当前轮次、占用预算、建立绑定轮次的审批流程 | UC-01-01 步骤 3–4 |
| 驳回 | 流程实例、原因、时间 | 流程结束，本轮预算释放，申请进入已驳回 | UC-01-01 V3 |
| 修订重提 | 申请标识、完整新材料 | 同一申请建立下一轮，重新提交并建立新审批 | UC-01-01 V3 |
| 批准 | 流程实例、时间 | 流程结束，当前轮次成为生效轮次，形成放款安排 | UC-01-01 步骤 5–7 |
| 登记放款 | 申请标识、执行确认 | `AdvanceApplication` 进入已放款，开户并登记欠款 | UC-01-01 步骤 8–9 |
| 创建报销单 | 申请标识 | 引用有效申请和最终批准材料，报销单草稿成立 | UC-02-02 步骤 1 |
| 发起或登记结清 | 申请标识、退款或补付安排 | 按实际余额登记收付，余额归零后经济结清 | UC-01-03 |

## 6. 应用编排

- 应用层按入口选择具体子类型查询：备用金路径使用 `AdvanceApplication`，直报路径使用 `DirectApplication`。
- 共享查询与报销来源引用可解析为 `ExpenseApplication`，只在需要具体模式行为时进行一次明确的类型收窄。
- 审批应用读取 `ExpenseApplicationApproval.proposal`，不通过可空模式引用或模式访问器定位审批。
- 放款、退款与补付安排从生效轮次读取金额和收款账户。
- 报销单保留自身业务事实，但从来源申请读取最终批准材料，不复制 `ApplicationProposal`。
- 直报保留现行应用接口，本轮仅消除对分类字段、可空模式引用和申请模式对象的依赖。

## 7. 依赖方向

- `reimbursement` 可引用费用申请和批准轮次，用于创建报销单。
- `fundexecution` 可引用费用申请，用于形成备用金付款安排。
- `expenseaccount` 只通过 `ExpenseApplicationRef` 保存来源标识与事由快照，不引用费用授权内部结构。
- 费用授权核心（根包）不反向依赖报销、资金执行或往来结算的具体实体；集成包作为粘合剂，可依赖其他模块的契约与实体。

依赖表与方向规则的权威说明见 [00-architecture §3](../00-architecture/00-architecture.md)。

## 8. 需求追溯

| 设计点 | 需求依据 |
| --- | --- |
| 稳定申请、不可变提交轮次、反复修订与审批绑定轮次 | [UC-01-01 §6–§7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[REV-EXP-58](../../../doc/decisions/2026-12-03-simplified-application-proposal.md) |
| 报销引用最终批准材料 | [UC-02-02 §7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、[REV-EXP-58](../../../doc/decisions/2026-12-03-simplified-application-proposal.md) |
| 批准生效、执行确认后放款与欠款成立 | [UC-01-01 §4–§7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[REV-EXP-21](../../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md) |
| 直报随整单提交成立 | [UC-02-03](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md) |
| 收款账户必填、快照与冻结 | [REV-EXP-19](../../../doc/decisions/2026-11-15-advance-receiving-account-required.md)、[REV-EXP-28](../../../doc/decisions/2026-11-15-direct-receiving-account.md) |
| 三类交易归费用授权、不另设申请模式对象 | [05 设计书](../05-current-account/05-current-account.md)、[REV-EXP-58](../../../doc/decisions/2026-12-03-simplified-application-proposal.md) |

## 9. 待裁决

| 问题 | 现状 |
| --- | --- |
| 放款后的再次修订 | 已确认草稿与驳回后可反复修订；放款后是否允许再次修订及其对审批、安排和报销的影响未确认 |
| 终止放款 | 由谁发起、允许时点、安排处理及预算释放见 [UC-01-01 §8](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md) |
| 直报进一步简化 | 本轮只保证直报行为兼容，独立模式文件已拆出，后续另行评审 |
| 账户关闭时点与前置条件 | 仍需由费用申请关闭用例确认，当前状态机不预设关闭迁移 |
