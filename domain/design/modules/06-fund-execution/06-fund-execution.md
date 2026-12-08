# 06 · 资金执行模块设计说明

> 状态：设计说明。模块对应 [module-13 资金执行](../../../spec/modules/module-13-fund-execution/README.md)，设计视图编号 06（两套编号的对应见 [00 应用架构说明 §2](../00-architecture/00-architecture.md)）。
>
> 图形：[06 资金执行](uml/06-fund-execution.svg) · [06a 匹配组生命周期](uml/06a-fund-match-lifecycle.svg) · [06b 资金安排生命周期](uml/06b-fund-arrangement-lifecycle.svg) · [06i 资金执行集成](uml/06i-fund-integration.svg)  
> 源码：[06-fund-execution.puml](uml/06-fund-execution.puml) · [06a-fund-match-lifecycle.puml](uml/06a-fund-match-lifecycle.puml) · [06b-fund-arrangement-lifecycle.puml](uml/06b-fund-arrangement-lifecycle.puml) · [06i-fund-integration.puml](uml/06i-fund-integration.puml)

## 1. 模块功能概述

### 1.1 模块定位

资金执行承载资金安排、银行流水导入与流水核对，向来源业务提供安排、流水及匹配事实。安排由来源业务成立时请求形成，本模块拥有安排与匹配事实；执行确认（登记「已办理」）由所属业务用例登记，本模块不承接其业务判断（[UC-13-02 §7](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)）。

模型由五个核心概念构成：

| 概念 | 职责 |
| --- | --- |
| 资金安排 | 一笔应收应付的资金事实预期：方向、用途、金额、对方账号与匹配基准，经 `FundSourceRef` 引用业务来源 |
| 执行确认（已办理） | 经办人确认安排已按安排金额办理完成，组合于安排，至多一份；付款安排据此成立放款或补付，退款安排仍待匹配到账 |
| 银行流水 | 账户级证据，保留银行原始行；导入不改写、不记账 |
| 匹配组 | 一份安排与一组流水的确认关系，含匹配净额与解除历史 |
| 导入批次 | 一次导入的结果留痕（新增 / 重复 / 异常） |

### 1.2 核心能力

| 能力 | 说明 | 结果 |
| --- | --- | --- |
| 批量导入流水 | 解析、预览、去重、整批校验后入库 | 整批入库或整批拒绝，批次留痕 |
| 形成安排 | 来源业务成立时请求形成，定格来源与匹配基准 | 安排待办理 |
| 登记执行确认 | 所属业务用例随业务登记 | 已办理，进入待匹配列表；付款安排同时成立放款或补付 |
| 流水核对 | 从待匹配列表独立发起，自动优先、人工兜底 | 匹配组成立、安排已匹配；或保留重试 |
| 解除匹配 | 退款匹配以是否已用于退款登记为界；付款匹配以是否进入关账/证据闭环为界 | 未冻结则整组解除并恢复；已冻结拒绝 |
| 提供安排与匹配事实 | 供来源业务登记退款时核对门禁、付款时核对证据 | 「已办理」与匹配有效性可查；付款登记不以匹配为条件 |

### 1.3 核心语义

- **流水是证据**：导入与确认均不改写银行原始行、不记账、不改余额、不写业务单据（[UC-13-01 §7](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-01-批量导入流水.md)、UC-13-02 §7）。
- **执行确认与核对分离**：执行确认（登记「已办理」）由所属业务用例完成，付款据此成立放款或补付；流水核对由本模块完成，付款为事后核对，退款为到账确认（UC-13-02 §7、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)）。
- **声明与核对分离**：执行确认由所属业务用例登记，匹配由本模块核对；导入、执行确认均不自动启动核对（[REV-EXP-10](../../../doc/decisions/2026-11-14-independent-matching.md)）。
- **来源经契约识别**：本模块经 `FundSourceRef` 识别业务上下文，不依赖具体来源单据类型（[REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)）。
- **用途在形成时定格**：付款安排区分放款与补付，退款安排固定为退款；补付安排按用途识别，不能以「尚未匹配」判断（[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)）。

## 2. 领域结构

[![06 资金执行 — 安排、声明、证据与匹配](uml/06-fund-execution.svg)](uml/06-fund-execution.svg)

### 2.1 结构关系

概念、属性、组合、关联与多重性见图 06，来源引用契约与绑定见图 06i；UML 语法无法表达的约束见 §2.2。

`FundArrangementCase` 按资金安排的 `Status` 统一派发付款办理、退款办理和流水匹配待办。图 06b 表达资金事实，待办规则由 `integration/fund-arrangement-case.edl` 声明。

视图取舍：

- 待匹配资金安排列表是「已执行确认且未匹配」条件下的集合视图，不建独立实体；进入、移出、重试与解除恢复规则以 [UC-13-02 §7.1](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) 为权威；其待办由 `integration/fund-arrangement-case.edl` 的 `ArrangementMatchingTask` 承载（[TECH-20261203-01](../../../doc/decisions/2026-12-03-case-driven-tasks.md)）；
- 流水金额按正数存储、方向单列，原始行内容完整保留；不以金额正负号表达方向（[REV-EXP-43](../../../doc/decisions/2026-11-20-bank-statement-import-format.md)）；
- 资金安排待办以 `FundArrangement` 为宿主和目标。付款待办 `ArrangementPendingTask` 按出纳职责分派，备用金退款待办 `AdvanceRefundTask` 通过安排来源取得借款员工并投影到结清入口。两种待办各在办理人自己的工作台展示（[UC-01-01 步骤 7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[UC-01-03 §7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md#7-业务规则)）。
- 匹配组不设「已使用」状态：退款匹配是否已用于退款登记是消费方的登记事实，付款匹配的关账冻结由 UC3 提供，本模块不持有使用标记，解除边界以守卫表达（图 06a）；
- 匹配明细不建独立对象：匹配组—流水关联承载全额分配，匹配净额为派生属性；
- 未匹配流水不定性：只入库留档，不设认领池、不判定归属（UC-13-01 §7）。

### 2.2 不变式

仅列 UML 语法无法表达的约束；匹配与解除规则以 [UC-13-02 §7](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) 为权威。

1. **流水业务键与原始行不改写**：去重键＝公司账户＋银行流水号，库内与批内重复均不新增；同号内容冲突按异常处理；任何动作不改写原始金额、方向与原始行内容（UC-13-01 §7、[REV-EXP-30](../../../doc/decisions/2026-11-15-fund-execution-review.md)）。
2. **导入整批原子性**：任一行字段缺失、格式错误、异币（CUR-P3）或特殊交易状态则整批拒绝，不允许只导入正常行；同行借贷两列同时有值或同时为空按异常行处理；重复按重复计数，不触发整批拒绝（UC-13-01 V1/V3/V4/V5、[REV-EXP-43](../../../doc/decisions/2026-11-20-bank-statement-import-format.md)）。
3. **匹配净额勾稽与全额分配**：匹配净额＝同方向流水金额合计－反方向流水金额合计，且必须等于安排金额；每笔流水按原金额全额计入，整组共同成立或共同不成立，不产生部分匹配（[UC-13-02 §7.2](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)、[REV-EXP-11](../../../doc/decisions/2026-11-14-directional-net-matching.md)）。
4. **有效匹配主体唯一**：任一流水、任一安排至多属于一个有效匹配组；图 06 多重性含解除历史，排他性不能由多重性表达（UC-13-02 §7）。
5. **解除边界按用途区分**：退款匹配已用于退款登记时禁止直接解除，登记退款时所依据的匹配须仍然有效；付款匹配不作为收付登记依据，进入关账/证据闭环前可解除，关账后禁止。并发时同样满足（[UC-13-02 §7.3](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)、[REV-EXP-16](../../../doc/decisions/2026-11-14-match-revocation-boundary.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)）。
6. **安排用途在形成时定格**：付款安排区分首次放款与差额补付，退款安排固定为退款；补付识别按用途，不得以「尚未匹配」推断——执行确认后首次放款可能长期待核对（[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)）。

### 2.3 状态机视图

[![06a 匹配组生命周期](uml/06a-fund-match-lifecycle.svg)](uml/06a-fund-match-lifecycle.svg) [![06b 资金安排生命周期](uml/06b-fund-arrangement-lifecycle.svg)](uml/06b-fund-arrangement-lifecycle.svg)

状态主体分别是匹配组（图 06a）与资金安排（图 06b），迁移、守卫、解除留痕与列表/待办恢复见图。图外补充：

- 安排与匹配组是两个独立状态主体，解除时同步迁移（[REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)）；「已办理 / 待匹配」是同一状态的两个读法，不拆成两个状态；
- 解除守卫中，退款匹配的判断对象是消费方的退款登记事实，付款匹配的判断对象是关账/证据闭环（UC-13-02 §7.3）；本模块经编排核对该事实，不自建使用标记。

## 3. 对外接口

> 接口是用例动作的边界投影，规则以用例为权威；输入列业务事实，签名与参数结构待 EDL 阶段落定。

### 3.1 服务接口

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 批量导入流水 | 出纳 | 已解析的流水行（账户、流水号、方向、金额、日期、原始行），文件解析在应用层（[REV-EXP-43](../../../doc/decisions/2026-11-20-bank-statement-import-format.md)） | 整批入库或整批拒绝，批次留痕 | [UC-13-01 步骤 1–4](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-01-批量导入流水.md)、V1/V3/V4/V5 |
| 形成资金安排 | 来源业务（经编排） | `FundSourceRef` 绑定、收付方向、金额、对方账号、匹配基准日期 | 安排成立并定格来源，待办理 | [REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md) |
| 查询待办理安排 | 出纳、应用编排 | — | 尚未登记办理声明的付款安排（含来源与方向） | [UC-01-01 步骤 7–8](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md) |
| 登记执行确认 | 所属业务用例（经编排） | 安排标识、声明人、时间 | 已办理，进入待匹配列表；付款安排同时成立放款或补付 | [UC-13-02 §7.1](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) |
| 发起核对 | 出纳 | 从待匹配列表发起（自动优先） | 匹配组成立、安排已匹配并销办；未成立保留重试 | [UC-13-02 步骤 1–4](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)、V5 |
| 人工匹配 | 出纳 | 安排及选定流水 | 全部匹配规则校验，通过后同自动匹配结果 | UC-13-02 V1 |
| 解除匹配 | 具解除权限的办理人 | 匹配组标识 | 退款匹配未用于退款登记、付款匹配未进入关账时整组解除并恢复列表与待办；否则拒绝 | UC-13-02 V7、§7.3 |
| 查询待匹配安排列表 | 出纳、应用编排 | — | 待匹配安排与匹配待办 | UC-13-02 §7.1 |
| 提供安排与匹配事实 | 费用申请、消费与报销 | 安排标识、匹配标识 | 有效性与事实查询，供退款登记门禁与付款核对 | [00-architecture §3](../00-architecture/00-architecture.md)、REV-EXP-37 |

### 3.2 接口语义

- **独立发起**：列表有数据即可发起匹配，导入与声明的先后顺序不影响发起资格；没有可用流水按未成立保留，待流水补齐后重试，无需重新导入（REV-EXP-10、UC-13-02 §7.1）。
- **匹配粒度**：仅 1 安排↔1..* 流水，组内可含不同方向流水；一笔流水拆分给多笔安排、任意 N:M 拒绝；反向流水不要求另行确认退款关系（UC-13-02 §7、REV-EXP-30）。
- **解除边界**：具有权限也须满足退款匹配未用于退款登记、付款匹配未进入关账/证据闭环；拒绝时原匹配、安排状态、流水占用及既有收付事实、往来余额和结清结果不变（REV-EXP-16、REV-EXP-54）。
- **导入语义**：导入完成不代表匹配、不到账、不记账；特殊状态（办理失败、退汇）整批拒绝，其业务恢复按 [REV-EXP-17](../../../doc/decisions/2026-11-14-bank-return-deferred.md) 延期；字段与方向口径见 [UC-13-01 §7.1](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-01-批量导入流水.md#71-导入文件与字段口径)。
- **本期渠道**：办理方式仅网银手工（[收付办理渠道](../../../spec/cross-cutting/fund-handling-policy.md)）。

### 3.3 调用方责任（应用编排）

按 [00-architecture §3](../00-architecture/00-architecture.md) 的责任划分：收付交易由来源业务模块创建。付款交易在登记「已办理」后创建，不要求匹配，不保留匹配标识；退款交易在匹配成立后创建并保留匹配标识，「已办理＋匹配仍有效」是退款登记门禁。解除守卫所需的退款登记事实经编排核对。执行确认随所属业务用例登记（UC-01-01、UC-01-03、UC-02-02），本模块不承接其业务判断。事务边界与失败恢复归应用编排。

### 3.4 依赖外部的接口

| 外部 | 接口内容 | 用途 |
| --- | --- | --- |
| 访问控制 | 受保护动作权限判定 | 导入、匹配、解除动作门禁；解除权限按应用动作判定（[00-architecture §3](../00-architecture/00-architecture.md)、REV-EXP-30） |
| 流程引擎 | 审批待办与匹配待办建立、销办、责任人查询 | 流程待办与资金执行任务同表承载（[流程引擎公共衔接](../../../spec/cross-cutting/workflow-integration.md)、[TECH-20261203-01](../../../doc/decisions/2026-12-03-case-driven-tasks.md)） |
| 组织与员工（流程职责） | 按「出纳」职责读取唯一员工并适配为待办负责人 | 出纳负责付款待办理，以及付款和退款的流水匹配。生成出纳待办时须已指定出纳职责。退款办理声明归借款员工（[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[TECH-20261203-01](../../../doc/decisions/2026-12-03-case-driven-tasks.md)、[REV-EXP-56](../../../doc/decisions/2026-12-01-advance-refund-task.md)） |
| 公司账户登记（前置配置） | 流水所属公司账户已登记，且与文件抬头账号一致 | 导入前置条件（UC-13-01 §3、[REV-EXP-43](../../../doc/decisions/2026-11-20-bank-statement-import-format.md)） |

### 3.5 消息接口

匹配成立、解除等消息接口后续补充，当前不定义。

## 4. 扩展

1. **`FundSourceRef` 来源绑定**：契约由本模块定义（图 06），绑定由来源模块声明（图 06i）：费用申请单绑定见 [01 §7](../01-application/01-application.md)，报销单绑定见 [04 §4](../04-reimbursement/04-reimbursement.md)。新增来源只增加绑定，本模块与消费方不增加类型分支（REV-EXP-37）。
2. **自动匹配服务**：候选搜索与组合逻辑由自动匹配服务承载，用例只约束净额条件与完整留痕；日期窗等规则细则待裁决（UC-13-02 §8），不预设算法结构。

## 5. 需求追溯

视图级追溯与场景走查见 [uml/README.md](../../uml/README.md)；本节只列本说明关键设计点的直接依据。

| 设计点 | 需求依据 |
| --- | --- |
| 流水证据地位、去重键与整批原子性 | [UC-13-01 §4–§7](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-01-批量导入流水.md)、[REV-EXP-30](../../../doc/decisions/2026-11-15-fund-execution-review.md) |
| 导入文件形态、必填字段、方向与账户口径 | [UC-13-01 §7.1](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-01-批量导入流水.md)、[REV-EXP-43](../../../doc/decisions/2026-11-20-bank-statement-import-format.md) |
| 安排来源、生命周期与引用链 | [REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md) |
| 独立发起、自动优先人工兜底 | [REV-EXP-10](../../../doc/decisions/2026-11-14-independent-matching.md)、[UC-13-02 §5–§7](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) |
| 方向净额、全额分配与整组成立 | [REV-EXP-11](../../../doc/decisions/2026-11-14-directional-net-matching.md)、[UC-13-02 §7.2](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) |
| 解除边界按用途区分 | [REV-EXP-16](../../../doc/decisions/2026-11-14-match-revocation-boundary.md)、[REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)、[UC-13-02 §7.3](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) |
| 安排用途与补付识别 | [REV-EXP-54](../../../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)、[UC-01-03 §6.1](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md#61-v2-认账后差额补付)、[UC-02-02 §6.3](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#5-主事件流) |
| 待匹配列表进入、移出与重试 | [UC-13-02 §7.1](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) |
| 待办理安排＝未声明安排的集合视图 | [UC-01-01 步骤 7](../../../spec/modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md) | [REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md) |
| 币种本期 CNY、异币整批拒绝 | [币种规则](../../../spec/cross-cutting/currency-policy.md) |

## 6. 待裁决

| 问题 | 现状 | 裁决方向 |
| --- | --- | --- |
| 导入文件格式 | 已确认（REV-EXP-43）：单 sheet Excel、字段口径、方向与账户一致性 | 关闭；文件解析失败处置（V2）仍属用例级待评审 |
| 未匹配流水归属 | 只入库留档，不定性、不设认领池 | 处置归账户 / 账务侧，归属待确认（UC-13-01 §7） |

用例级待评审事项不在此重复：持续不成立处置、失败/退汇恢复、执行确认后金额不一致的差异处理、已登记收付后的错配纠正、付款匹配的关账冻结、解除权限角色分配、证据闭环归属见 [UC-13-02 §8](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)。
