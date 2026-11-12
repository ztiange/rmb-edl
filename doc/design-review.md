# 前版设计 × 财务业务对照审查

> 审查对象：兄弟工程 `rmb` 的 .ddd 设计（下列路径相对 `~/Projects`）。
> 审查视角：真实报销与财务会计业务，覆盖命名、概念、关联。
> 日期：2026-11-10。结论供 rmb-edl 建模取舍；每项标注严重度（高/中/低）与建议。

## 审查范围

- `rmb/model/expense-tracking.ddd`（消费记账）
- `rmb/model/evidence.ddd`（企业消费凭证账）
- `rmb/model/settlement.ddd`（核销）
- `rmb/model/expense-authorization.ddd`（费用授权）
- `rmb/model/expense-account.ddd`（费用账户：头部与 close 语义）
- `rmb/model/shared.ddd`、`rmb/model/integration/from-evidence.ddd`（共享内核与绑定）

## 设计做对了的（先确认）

1. **消费主张与费用认账分离**：expense-tracking 只登记主张，settlement effective 才公司认账——符合会计「确认」原则；
2. **分次核销**：`findOrdersByAuthorization` 返回多张核销单——符合一次申请多次报销；
3. **票据企业级共享池 + 征召占用 + 作废释放查重键**——符合发票池管理；
4. **预算占用→消耗→释放时机**（申请占用、认账消耗、关账释放差额）——符合预算控制惯例。

## 一、命名冲突

### N1 「核销 / Settlement」术语过载（中）

- 设计：`settlement.ddd:1`「核销上下文：公司认账的法律单据」，SettlementOrder 覆盖提交→批准→生效全过程。
- 实务：该单据就是**报销单**（费用确认单）；「核销」特指坏账核销、往来核销（应收应付对冲）、借款冲销；英文 Settlement 在财务里是资金结算。真正的核销只是 `markApproved` 驱动的动作（`settlement.ddd:199`「驱动账户核销交易与多退少补」）。
- 建议：单据命名报销单（ReimbursementOrder / ExpenseReport），「核销」留给借款冲销动作。

### N2 「凭证」双义 + 契约名误导（低）

- 设计：evidence 侧注释「企业消费凭证账」（原始凭证/票据）；authorization 侧 `voucherNo` 是记账凭证号；`settlement.ddd:47` 契约名 `PayEvidenceLedger` 经 `integration/from-evidence.ddd:5` 绑定到消费票据池 EvidenceLedger。
- 实务：会计语境「凭证」默认指记账凭证；支付凭证（银行回单）与消费凭证（发票）是两种原始凭证。
- 建议：中文注释统一「票据/原始凭证」vs「记账凭证」；契约名与票据池对齐（去掉 Pay）。

### N3 「备用金」与「借款」混用（低）

- 设计：CashAdvanceApplication（备用金申请）→ CashAdvanceOrder（借款单）。
- 实务：备用金 = 定额周转金（imprest fund）；借款 = 一次性预支（cash advance），两种制度。口语常混用。
- 建议：制度文件与财务对接时对齐口径；模型命名择一。

## 二、概念冲突与缺口

### C1 「关账」≠ 会计期间关闭（高）

- 设计：关账 = **单据级结清关闭**——余额归零 + 证据闭环 + voucherNo（`expense-account.ddd:176`；CashAdvanceOrder.close / DirectExpenseOrder.close）。
- 实务：会计「关账」= **期间关闭**（月末/年末封账）。设计中没有期间概念，跨期报销、期末预提无落点。
- 建议：引入会计期间概念或明确排除；文档与沟通中区分「结清关闭」与「期间关账」。
- 更正：learning.md §7.2 原映射「关账 ≈ 会计期间关闭」错误，已改。

### C2 行级核减缺失（高）

- 设计：`settlement.ddd:104` `itemsMatchExpenseAmount` 要求每行核销金额 = 消费金额全额；审核只能整单驳回（markRejected → draft）。
- 实务：财务审核核心动作之一是**核减**（餐费 500、标准 300、报 300）；overage 只处理「消费 > 借款余额」，不处理「消费 > 费用标准」；ExpenseEligibility 只查借款额度，费用标准合规无落点。
- 建议：行级核减金额 + 费用标准门禁；或明确由装配层承担并留痕。

### C3 票面金额与核销金额无勾稽（高）

- 设计：`settlement.ddd:95` `itemsHaveEvidence` 只校验每行凭证数 > 0；不校验凭证金额 ≥ 核销金额、抬头与报销主体一致。
- 实务：发票金额 < 报销金额是硬伤；抬头/税号不符不能税前扣除。验真可推迟（设计已注明），金额勾稽属于认账金额合法性，不是验真问题。
- 建议：至少预留金额勾稽与抬头一致性的门禁位置。

### C4 「企业 / 纳税主体」合一（中）

- 设计：`evidence.ddd:62` 键注释「企业/纳税主体」；票面有 buyerName 无 buyerTaxNo。
- 实务：集团客户多法人，进项抵扣与发票抬头校验按纳税主体。
- 建议：单法人客户无冲突；集团场景需纳税主体维度与税号字段。

### C5 「导入即入账」用词（低）

- 设计：`expense-tracking.ddd:6`。
- 实务：消费主张登记 ≠ 入账；入账发生在账户交易 + 记账凭证。
- 建议：注释改「导入即登记」。

## 三、关联

征召关系（消费明细/凭证被核销单占用、作废前查占用、草稿不占用）逻辑自洽，未发现断链。`PayEvidenceLedger` 绑定存在（from-evidence.ddd），问题仅在命名（N2）。

## 处理优先级

1. **C1 / C2 / C3**：两个业务门禁缺口 + 一个概念缺口，优先裁决；
2. **N1 / C4**：影响财务沟通与集团场景；
3. **N2 / N3 / C5**：用词与注释级，随下次模型修订顺手改。

## 对 learning.md 的更正记录

- §3.4、§7.2：资金来源坐标 = 资金执行轨迹（instructionId + confirmationId），**不是**科目维度；科目/维度归集对应 CostAttribution（成本中心+项目号）+ ExpenseCategory。
- §7.2：关账映射更正为「单据结清关闭」，会计期间关闭概念缺失（C1）。