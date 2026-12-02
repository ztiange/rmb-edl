# 01 · 费用申请模块设计说明

> 状态：设计说明。模块对应 [module-01 费用授权](../../../spec/modules/module-01-expense-authorization/README.md)，设计视图编号 01（两套编号的对应见 [00 应用架构说明 §2](../00-architecture/00-architecture.md)）。
>
> 图形：[01 费用申请](uml/01-application.svg) · [01a 备用金形式生命周期](uml/01a-advance-form-lifecycle.svg) · [01b 直报形式生命周期](uml/01b-direct-form-lifecycle.svg)  
> 源码：[01-application.puml](uml/01-application.puml) · [01a-advance-form-lifecycle.puml](uml/01a-advance-form-lifecycle.puml) · [01b-direct-form-lifecycle.puml](uml/01b-direct-form-lifecycle.puml)

## 1. 模块功能概述

### 1.1 模块定位

费用申请是费用的事前授权模块，承载备用金申请（审批 → 放款 → 员工欠款成立）与备用金放款后的独立结清（退款、差额补付、零余额平账）。直报不再作为可独立办理的登记动作：直报形式费用申请随直报报销单整单提交同成败成立，填报归 [module-02 UC-02-03](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)（[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。

模型由五个核心概念构成：

| 概念 | 职责 |
| --- | --- |
| 费用申请单 | 两类申请共同的单据事实：申请标识、申请人、分类及生效、作废审计事实 |
| 申请方案 | 一轮具体业务内容：事由、费用归属（外部编码 + 提交时名称快照）、收款账户快照、起草与提交事实、预算占用引用 |
| 申请形式 | 类别行为与状态的承载者；备用金形式含申请金额，直报形式无类别专属字段，收款账户归方案 |
| 备用金审批流程实例 | 记录批准或驳回及审批人 |
| 预算冻结引用 | 申请方案保存外部预算冻结的追溯身份，不建预算生命周期 |

图 01 只保留对费用往来账户的出站灰色引用（账户归往来结算拥有）；报销单与资金安排对申请单的入站引用不在本图表达，分别见图 04 的报销单—费用申请单关系与 [06i](../06-fund-execution/uml/06i-fund-integration.svg) 的安排来源绑定。「借款」保留为资金事实的业务称呼（[术语表](../../../spec/glossary.md)），模型不另设借款对象：员工欠款由发放交易与账户余额表达，经济结清由备用金形式状态表达；三类具体交易在 [05i 往来交易集成](../05-current-account/uml/05i-transaction-integration.svg) 表达，不并入申请结构（[REV-EXP-35](../../../doc/decisions/2026-11-17-expense-authorization-transactions.md)、[REV-EXP-36](../../../doc/decisions/2026-11-17-transaction-contexts.md)）。

### 1.2 核心能力

| 能力 | 说明 | 结果 |
| --- | --- | --- |
| 草稿保存与修改 | 本人填写事由、归属及类别材料，必填齐全才保存 | 当前方案身份不变，草稿形式对象整体替换 |
| 备用金提交 | 额度与预算门禁通过后冻结材料、建立审批流程（审批人按「财务审批」职责解析） | 方案冻结，进入待审批；占用或审批人解析失败则阻断提交 |
| 直报申请成立 | 直报报销单整单提交时与开户、报销单提交同成败成立；不独立办理 | 直报形式生效，开立余额为零的往来账户 |
| 审批结果登记 | 登记批准或驳回（原样全额，见图 01a） | 批准备用金生效并形成放款安排；驳回退回可修改并释放本轮预算 |
| 放款登记 | 执行确认（「已办理」）后登记放款事实 | 开立账户、登记发放交易与正向往来变动，员工欠款成立 |
| 备用金结清 | 按实际往来余额办理退款、差额补付或零余额平账 | 余额归零，备用金经济结清 |
| 草稿作废 | 提交前放弃备用金申请 | 留痕不可再提交，另起新申请 |
| 供报销引用 | 提供申请资格与事由、归属、收款账户快照 | 备用金创建报销即引用；直报提交时成立并绑定唯一报销单 |

### 1.3 核心语义

- **分类先定且不变**：创建申请单时确定备用金或直报分类，此后不变；形式类型服从分类。
- **直报申请不独立办理**：直报不设独立草稿、独立提交或独立作废；其申请只在直报报销单整单提交中成立，与开户、报销单提交同成败（[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
- **形式多态承接类别行为**：申请单只保存共同事实，提交、可编辑性与作废经当前方案的唯一形式访问器多态委托，不按分类分支；备用金形式是其申请状态的唯一权威。
- **余额方向**：正数表示员工欠公司，负数表示公司欠员工，零表示两清；语义权威在 [05 设计书 §1.3](../05-current-account/05-current-account.md)，本节只作投影。

## 2. 领域结构

[![01 费用申请 — 申请方案、形式与审批流程](uml/01-application.svg)](uml/01-application.svg)

### 2.1 结构关系

概念、组合关系、多重性与派生关联见图 01；UML 语法无法表达的约束见 §2.2。

入站引用不在本图表达：报销单引用申请单（引用资格见 §3.2，类别基数见图 04）；资金安排以申请单为业务来源（来源绑定见图 06i），申请单不持有安排集合。

### 2.2 不变式

仅列 UML 语法无法表达的约束；结构关系见图 01，申请办理规则见[费用申请公共规则](../../../spec/cross-cutting/expense-application-policy.md)。

1. **一申请一分类**：分类创建后不变；形式类型与分类一致覆盖全部方案（含历史方案），不允许更换形式对象改变类别。
2. **至多一笔发放交易**：一份备用金申请至多一笔发放交易，重复批准不产生第二笔。
3. **冻结引用的保留语义**：驳回释放冻结但保留追溯引用；放款完成后占用继续保留。

### 2.3 状态机视图

[![01a 备用金形式生命周期](uml/01a-advance-form-lifecycle.svg)](uml/01a-advance-form-lifecycle.svg) [![01b 直报形式生命周期](uml/01b-direct-form-lifecycle.svg)](uml/01b-direct-form-lifecycle.svg)

状态主体是具体形式子类，不是申请单：

- **备用金形式**：草稿 → 待审批 → 已驳回 / 已生效待放款 → 已放款 → 经济结清，草稿可作废。关键迁移：提交守卫「门禁通过、预算占用成功且审批流程建立成功」；驳回释放本轮预算；批准原样全额并形成放款安排；放款登记守卫「已办理」执行确认，迁移同时开立费用往来账户、登记备用金发放交易及往来变动，不等待流水匹配；经济结清守卫「对应往来余额归零」。放款成立后由报销侧据此预建首张空白报销草稿（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）。
- **直报形式**：无独立草稿、提交与作废状态；报销单整单提交时随申请登记生效并开立零余额账户，不进入审批与放款状态（UC-02-03 步骤 6、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。

账户关闭不进入形式状态机；关闭时点、前置条件与直报本期暂不关闭的选择见 §6 与 [05 设计书 §2.4](../05-current-account/05-current-account.md)。

### 2.4 待办（task-driven）

备用金申请的三类员工待办由 `task-driven.edl` 承载，任务挂在申请单而不是申请形式——草稿编辑会整体替换形式对象，挂在形式上会留下无主旧任务：

| 待办 | 建立 | 结束 | 归属 |
|---|---|---|---|
| 草稿待提交 | 建档完成（`applicationDrafted`） | 提交或作废 | 申请人本人 |
| 被驳回待修改 | 审批驳回（`applicationRejected`，由形式上报） | 重启提交或作废 | 申请人本人 |
| 备用金退款待办理 | 退款安排成立（`advanceRefundRequested`，由结清服务在安排形成后上报，UC-01-03 步骤 3） | 借款人声明已办理（`advanceRefundDeclared`，步骤 5） | 借款员工本人 |

出纳待办理与待匹配待办归资金执行模块，本模块只发布申请单级事实（[REV-EXP-53](../../../doc/decisions/2026-12-01-task-driven-task-entity.md)）。退款待办与出纳待办分开建模：退款只能由借款员工本人办理，发起人可能是财务；代发起同样为本人建立待办（[REV-EXP-56](../../../doc/decisions/2026-12-01-advance-refund-task.md)）。

## 3. 对外接口

> 接口是用例动作的边界投影，规则以用例为权威；输入列业务事实，签名与参数结构待 EDL 阶段落定。

### 3.1 服务接口

**申请办理**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 创建申请 | 员工本人 | 分类、事由、费用归属、收款账户；备用金另含申请金额 | 申请单与首份当前方案成立，形式为草稿 | [UC-01-01 步骤 1–2](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md) |
| 保存草稿 | 员工本人 | 申请标识、本轮完整材料 | 当前方案身份不变，草稿形式对象整体替换 | UC-01-01 V1 |
| 提交 | 员工本人 | 申请标识 | 备用金：过门禁并占用预算、冻结材料、建立审批流程并确定审批人 | UC-01-01 步骤 3–4 |
| 作废草稿 | 员工本人 | 申请标识、作废原因 | 留痕不可再提交，记录作废人与作废时间 | UC-01-01 V2 |
| 成立直报申请 | 报销（经编排） | 申请人、事由、费用归属 | 与报销单提交同一事务内登记生效并开立零余额账户；同成败、不独立办理 | [UC-02-03 步骤 6、V3](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md) |
| 修订直报申请 | 报销（经编排） | 申请标识、本轮事由与费用归属 | 驳回后同一申请新增方案版本并重新生效，不重复开户 | UC-02-03 V5 |
| 登记审批结果 | 审批流程（经编排） | 流程实例标识、结论（批准/驳回）、审批人、处理时间、意见或驳回原因 | 批准：形式生效、确定生效方案、形成放款安排；驳回：退回可修改、释放本轮预算，旧流程保留 | UC-01-01 步骤 5–6、V3 |
| 登记放款 | 应用编排 | 申请标识、放款安排及执行确认 | 形式转入已放款；开户、登记发放交易与正向往来变动，员工欠款成立；报销侧据此预建首张空白报销草稿（[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)） | UC-01-01 步骤 9–10 |
| 发起结清 | 借款员工或财务 | 申请标识 | 核验已放款且正余额，按余额形成退款安排，并为借款员工建立退款待办 | [UC-01-03 步骤 1–3](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md) |
| 声明退款已办理 | 借款员工本人 | 申请标识、声明人、声明时间 | 退款安排转入待匹配，借款人退款待办结束 | [UC-01-03 步骤 4–5](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md) |
| 登记结清收付 | 应用编排 | 结清安排（退款/补付）及有效匹配 | 登记退款或补付交易与往来变动，冲减对应欠款 | UC-01-03 步骤 6–7、V2 |
| 登记经济结清 | 应用编排 | 申请标识 | 守卫对应往来余额归零：形式转入经济结清；平账路径无收付 | UC-01-03 步骤 8、V3 |
| 交回结清完成结果 | 应用编排 → 报销 | 申请标识、结清结果 | 报销用例登记本张报销单结清 | UC-01-03 §4、V2/V3 |

**查询与协作**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 查询申请引用资格与内容 | 报销 | 申请标识 | 备用金的分类、事由、费用归属、收款账户快照及引用资格；不满足资格时拒绝关联。直报不查询预建资格，随整单提交成立；放款后首张报销草稿由报销侧按放款事件预建 | [UC-02-02 §7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、[REV-EXP-55](../../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md) |

余额与变动历史查询经往来结算服务（见 §3.4），不在本模块另建查询接口；员工维度余额汇总属查询投影。

### 3.2 接口语义

**创建申请与保存草稿**

- 本人办理、必填齐全、不支持部分暂存；规则与代办拒绝语义见[费用申请公共规则](../../../spec/cross-cutting/expense-application-policy.md)。
- 收款账户归申请方案，不在形式子类重复设置（[REV-EXP-28](../../../doc/decisions/2026-11-15-direct-receiving-account.md)）；快照复制、户名一致与定格规则见[费用申请公共规则](../../../spec/cross-cutting/expense-application-policy.md)，缺失或不符时不保存、不提交（UC-01-01 V7）；直报填报的收款资料由系统按员工主数据取得，员工不可编辑，随整单提交定格（UC-02-03 V1/V4）；放款与补付安排沿生效方案快照读取。

**提交**

- 备用金提交经形式访问器多态委托，不按分类分支（见 §1.3，[REV-EXP-24](../../../doc/decisions/2026-11-15-form-polymorphic-behavior.md)）；直报不进入本模块的独立提交动作。
- 备用金门禁为额度校验与预算占用：占用成功才冻结材料并进入审批；占用失败阻断提交，材料不冻结、无需释放（UC-01-01 V5）。
- 直报无审批、无预算占用：由报销整单提交在同一事务内调用成立申请并开户，与报销单提交同成败（UC-02-03 步骤 6、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
- 审批流程与提交同成败：提交受理成功的同时建立流程实例并指派审批人（按「财务审批」职责解析）；审批人未配置则提交失败，预算占用回滚、材料不冻结，不保留「已提交但无待办」（UC-01-01 §7、UC-11-05 V4、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)）。

**登记审批结果**

- 批准只原样全额（图 01a）；每份形式至多一个流程实例，驳回修订后旧流程不覆盖（[REV-EXP-23](../../../doc/decisions/2026-11-15-approval-record-on-advance-form.md)）。
- 批准只使申请生效并形成放款安排，不成立借款、欠款或账户（[REV-EXP-21](../../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)）。

**放款登记**

- 门禁为「已办理」执行确认，放款不等待流水匹配；匹配事实由资金执行事后核对提供，本模块不判定到账；付款匹配不作为放款登记依据（[UC-13-02 §7.3](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)）。
- 放款未完成时保留既有事实前向恢复，已生效申请不回退、不重新审批（[UC-01-01 §4](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)）。

**发起结清、收付登记与经济结清**

- 发起结清是退款入口：核验已放款且余额大于零，安排金额＝余额；补付与平账不由该接口发起，由报销认账后经编排转入：负余额形成补付安排（收款账号沿原申请快照），零余额直接登记经济结清。方向与金额以实际往来余额为依据（[UC-01-03 §7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)）。
- 退款可独立于报销发起，允许零报销；补付与平账完成后经「交回结清完成结果」登记本张报销单结清。
- 发起结清同时为借款员工建立退款待办，借款人声明已办理时结束；两者由结清服务在同一次入口内完成（[REV-EXP-56](../../../doc/decisions/2026-12-01-advance-refund-task.md)）。
- 登记经济结清守卫余额归零；零余额平账不新增收付交易、往来变动或零金额安排。

**申请引用资格与内容查询**

- 备用金仅执行确认后可被报销草稿关联（[REV-EXP-09](../../../doc/decisions/2026-11-14-advance-reference-eligibility.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)）；直报由一次整单提交成立一份申请并绑定唯一报销单，作废后申请保留但不再具有引用资格（[REV-EXP-26](../../../doc/decisions/2026-11-15-direct-reimbursement-cardinality.md)、[REV-EXP-46](../../../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)）。
- 事由、费用归属与收款账户沿申请快照，报销单不自带；生效后人员资料变更不影响当前申请。费用归属保存外部成本中心编码与名称，名称只用于展示，不随外部改名回写（[REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)）。

**账户关闭（本模块作为调用方）**

- 账户只被动接收关闭（[05 设计书 §3.2](../05-current-account/05-current-account.md)）；本模块的关闭时点与前置条件见 §6。

### 3.3 调用方责任（应用编排）

按 [05 设计书 §3.3](../05-current-account/05-current-account.md) 的责任划分，交易创建、安排核对、事务边界与失败恢复由本模块与应用编排承担；编排顺序（先创建交易再记账、账户不判断交易类型）见 [00-architecture §3 依赖方向规则](../00-architecture/00-architecture.md)。直报整单提交由应用编排在同一事务内依次成立申请、开立账户并提交报销单，任一步失败整体回滚（UC-02-03 V3）。本模块只补充三类交易的余额方向（UC-01-01、UC-01-03 规则投影）：发放 `+`、退款 `−`、补付 `+`，应用编排按用例规则给出有符号金额，账户只校验非零与币种。账户关闭时点与前置条件见 §6。

### 3.4 依赖外部的接口

| 外部 | 接口内容 | 用途 |
| --- | --- | --- |
| 往来结算 | `openAccount`、`postTransaction`、`closeAccount`、`findByApplication`、`balanceOf`、`entriesOf`（[05 §3.1](../05-current-account/05-current-account.md)） | 两类开户、放款与结清记账、关闭、余额与变动历史查询 |
| 资金执行 | 安排形成请求、执行确认、匹配确认与有效性核对 | 放款以「已办理」成立；退款登记以匹配有效为前提 |
| 预算系统（外部权威） | 预算占用、释放 | 备用金提交门禁、驳回释放；本应用只保存冻结引用 |
| 审批流程引擎 | 流程实例建立与结论登记、节点责任人解析接口 | 备用金事前审批；参与者解析约定见[流程引擎公共衔接](../../../spec/cross-cutting/workflow-integration.md) |
| 组织与员工（流程职责） | 按职责码读取唯一责任人 | 提交时确定备用金审批人（「财务审批」）；未指定则提交失败（[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)） |
| 外部人员主数据 | 收款账号、户名 | 方案保存时复制为收款账户快照 |

### 3.5 消息接口

申请生效、执行确认、经济结清等消息接口后续补充，当前不定义。

## 4. 扩展

1. **`ExpenseApplicationRef` 绑定**：契约由往来结算定义（来源标识、来源类型、事由快照），本模块声明绑定：来源标识为申请标识，来源类型区分备用金与直报，事由快照为开户时事由的定格副本。不得把其他业务来源塞进该契约（[05 §4.1](../05-current-account/05-current-account.md)）。
2. **`FundSourceRef` 绑定**：备用金首次放款、退款与差额补付安排以费用申请单为来源，绑定由本模块声明；直报补付安排以报销单为来源，绑定归报销。契约与集成视图见 [06i](../06-fund-execution/uml/06i-fund-integration.svg)（[REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)）。
3. **具体交易子类**：本模块拥有备用金发放、员工退款、企业补付三类交易，继承关系见 [05i](../05-current-account/uml/05i-transaction-integration.svg)；新增交易子类按 [05 §4.2](../05-current-account/05-current-account.md) 的步骤办理，不在往来结算包内定义具体交易。
4. **申请形式子类**：本期只有备用金与直报两种已确认形式；新增形式须先经用例评审确认业务模式，不预设第三种形式或平行继承体系。

## 5. 需求追溯

视图级追溯与场景走查见 [uml/README.md](../../uml/README.md)；本节只列本说明关键设计点的直接依据。

| 设计点 | 需求依据 |
| --- | --- |
| 申请单、方案与形式多态结构，方案版本与形式替换 | [UC-01-01 §7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[REV-EXP-20](../../../doc/decisions/2026-11-15-expense-application-proposal.md)、[REV-EXP-22](../../../doc/decisions/2026-11-15-form-owned-state-machines.md)、[REV-EXP-24](../../../doc/decisions/2026-11-15-form-polymorphic-behavior.md) |
| 直报申请随整单提交同成败成立，不独立办理 | [UC-02-03 步骤 5–6、V3/V5](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)、[REV-EXP-46](../../../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md) |
| 审批流程归备用金形式、直报无处理记录 | [REV-EXP-23](../../../doc/decisions/2026-11-15-approval-record-on-advance-form.md)、[UC-01-01 §2](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md) |
| 备用金执行确认后开户、直报随整单提交开零余额账户 | [UC-01-01 步骤 9](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[UC-02-03 步骤 6](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)、[REV-EXP-21](../../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)、[REV-EXP-45](../../../doc/decisions/2026-11-21-direct-report-unified-submission.md)、[05 设计书 §5](../05-current-account/05-current-account.md) |
| 放款以执行确认成立；退款匹配登记后禁止直接解除，付款匹配以关账为界 | [UC-01-01 §7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[UC-01-03 §7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)、[UC-13-02 §7.3](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md) |
| 结清入口、方向与金额，补付平账交回报销 | [UC-01-03 §6–§7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)、[REV-EXP-15](../../../doc/decisions/2026-11-14-independent-advance-settlement.md)、[REV-EXP-15A](../../../doc/decisions/2026-11-14-advance-settlement-directions.md) |
| 三类具体交易归费用授权、不另设借款对象 | [REV-EXP-35](../../../doc/decisions/2026-11-17-expense-authorization-transactions.md)、[REV-EXP-36](../../../doc/decisions/2026-11-17-transaction-contexts.md)、[05 设计书 §4.2](../05-current-account/05-current-account.md) |
| 资金安排来源与引用链、申请单不持有安排集合 | [REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)、图 06i |
| 收款账户必填、户名一致与快照定格 | [REV-EXP-19](../../../doc/decisions/2026-11-15-advance-receiving-account-required.md)、[REV-EXP-28](../../../doc/decisions/2026-11-15-direct-receiving-account.md)、[费用申请公共规则](../../../spec/cross-cutting/expense-application-policy.md) |
| 报销引用资格与直报基数 | [REV-EXP-09](../../../doc/decisions/2026-11-14-advance-reference-eligibility.md)、[REV-EXP-26](../../../doc/decisions/2026-11-15-direct-reimbursement-cardinality.md)、[REV-EXP-46](../../../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)、[UC-02-02 §7](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md) |
| 账户关闭时点与前置条件归本模块用例 | [05 设计书 §2.4](../05-current-account/05-current-account.md)、2026-11-18 用户裁决、[REV-EXP-42](../../../doc/decisions/2026-11-18-repeat-close-rejected.md) |
| 币种本期 CNY | [币种规则](../../../spec/cross-cutting/currency-policy.md) |
| 提交即建立审批流程、审批人按职责解析 | [UC-01-01 §7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md) |

## 6. 待裁决

| 问题 | 现状 | 裁决方向 |
| --- | --- | --- |
| 账户关闭时点与前置条件 | [05 设计书 §2.4](../05-current-account/05-current-account.md) 要求关闭时点与前置条件归费用申请侧用例，尚待同步补入；账户被动接收关闭、不可重开，直报本期暂不关闭；形式状态机不预设关闭迁移 | 随费用申请关闭用例（经济结清后的法律关闭归 UC3）补入：何时调用 `closeAccount`、是否须平账，确认后同步 spec、状态机与验收测试 |
| 经济结清时间的宿主 | [REV-EXP-36](../../../doc/decisions/2026-11-17-transaction-contexts.md) 删除借款对象后，原经济结清时间字段失去宿主 | 不静默迁入申请、账户或交易；待裁决保存位置 |
| 借款资金事实的 spec 口径 | [术语表「借款」](../../../spec/glossary.md)与[费用申请公共规则](../../../spec/cross-cutting/expense-application-policy.md)仍描述借款记录保存资金事实，设计已按 REV-EXP-36 不设借款对象 | 回到业务实务核对后同步修订 spec 措辞，不以既有文字推翻已落定裁决 |

用例级待评审事项不在此重复：终止放款与预算系统不可用见 [UC-01-01 §8](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)，结清期间余额变化、重复发起与关账衔接见 [UC-01-03 §8](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)。