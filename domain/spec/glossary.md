# 术语表

> 用途：定义报销系统需求文档使用的领域术语，供各用例与旅程引用。词汇的唯一家。
> 权威：以**财务实务 / 业务事实**为锚（见 [README §一](README.md)）；定义只写业务语义，**不含模型元素、命令或落点**。
> 更新规则：新增术语按主题归组；修订标注日期与来源。

---

## A. 核心业务概念

| 术语 | 英文 | 定义 | 备注 |
|------|------|------|------|
| 报销 | Reimbursement | 员工先垫钱或先借公司钱为公司办事，公司确认支出后与员工结算。含**费用确认**与**资金结算**两个独立动作。 | 本质见 learning.md §1 |
| 费用确认（认账） | Expense Recognition | 公司确认某笔支出属于公司、记入费用科目（并确认进项税）的动作；是裁决，发生在报销审核通过时。 | 与资金结算分离 |
| 资金结算 | Fund Settlement | 把钱付给员工（垫付场景）或结清员工欠款（借款场景）的动作。 | 与费用确认分离 |
| 报销单 | Reimbursement Order | 引用一份费用申请单、持有本单的消费明细、已选消费凭证及行级配对关系、用于报销审批和费用确认的单据；备用金材料沿最终批准轮次读取。备用金放款后首张由系统预建，后续张与直报单由员工随填报建立。 | N1 已裁决（2026-11-11）：取代旧"核销单"；创建方式由 [REV-EXP-55](../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)（2026-12-01）部分取代"员工创建"；引用申请与批准轮次见 REV-EXP-58 和 UC1-N1；凭证选入见 REV-EXP-52；收款账户见 REV-EXP-28 |
| 活动报销单 | Active Reimbursement Order | 未结清且未作废的报销单，即草稿、待审批、已认账待结算三态。同一费用申请至多一张；报销单结清或作废后释放，可在同一申请再建；备用金借款经济结清后不得再建。 | REV-EXP-55（2026-12-01）：创建与提交均校验，直报由"至多一张"放宽为串行多张 |
| 核销 | Write-off | 收窄为**借款冲销 / 往来对冲**动作（用报销冲减员工借款），不再指整张单据。 | N1 已裁决（2026-11-11）：与"报销单"解耦 |
| 备用金 | Advance | 员工因公务预借的公司资金，消费后通过报销结算；本系统按 **一次性预支（cash advance）** 建模，"备用金"为业务称呼。 | N3 已裁决（2026-11-11） |
| 费用申请单 | Expense Application | 员工发起的一份费用申请，以稳定身份贯穿草稿、审批、放款、报销与结清。共同部分承载申请身份和提交轮次，`AdvanceApplication` 与 `DirectApplication` 作为具体子类型分别承载两种生命周期。报销单引用该申请及最终批准轮次。 | UC1-N1 已裁决（2026-11-14）；稳定身份、提交轮次与模式子类型见 [REV-EXP-58](../doc/decisions/2026-12-03-simplified-application-proposal.md)；借款保留为资金事实；直报收款账户见 REV-EXP-28 |
| 申请提交轮次 | Application Proposal | 一轮申请材料的冻结边界：保存事由、费用归属、备用金金额、收款账户快照和提交事实。草稿可在同一轮内修改，成功提交后冻结；驳回修订在同一申请下建立下一轮。备用金审批直接绑定该轮，后续报销读取最终批准轮。 | [REV-EXP-58](../doc/decisions/2026-12-03-simplified-application-proposal.md) |
| 报销明细 | Reimbursement Line | 报销单中的一行：引用一笔消费明细、绑定至少一张消费凭证并记录报销金额；报销金额不得超过消费金额，所附票面合计不得低于报销金额。明细与所引用的消费必须同属一张报销单。 | 与「消费明细」是两个概念：前者是报销诉求，后者是消费事实（REV-EXP-51）；逐行金额规则见 UC-02-02 |
| 借款 | Loan | 资金事实：备用金申请放款后，员工欠公司钱（其他应收款）；消费后通过报销冲减。借款记录借款、放款及经济结清时间等资金事实，不承载申请状态。 | 单据统一为费用申请单后，"借款"指资金关系而非单据（UC1-N1）；状态权威归 `AdvanceApplication`，见 REV-EXP-58 |
| 直接报销 | Direct Reimbursement | 员工不预借、自己垫付；在直报填报内填写事由/归属/收款账户并登记消费、收票，一次提交时成立直报费用申请（无放款）与报销单。 | 与"备用金"相对；UC1-N1（2026-11-14）确立费用申请单统一与直报模式；[REV-EXP-45](../doc/decisions/2026-11-21-direct-report-unified-submission.md)（2026-11-21）改为随报销提交成立、不再单独办理事由登记；收款账户见 REV-EXP-28 |
| 多退少补 | Balance Adjustment | 认账后实际消费与借款余额存在差额时，员工退回超额或公司补足不足的处理。 | 差额计算与收付执行分离；冲完才补、结清才退（2026-11-12） |
| 往来余额 | Current Account Balance | 员工与公司资金往来的余额：谁欠谁、欠多少、是否两清；正数＝员工欠公司，负数＝公司欠员工，零＝两清。一笔借款（或直报）对应一份往来，分次报销冲同一份；员工/财务随时可查。 | 业务事实，非会计科目本身；模型侧由费用往来账户承载，存储与派生机制属设计 |
| 消费明细（原消费主张） | Expense Entry | 员工对消费事实的主张：消费时间、金额、场景、费用类型、支付方式；**登记时归属唯一一张报销单**，提交生效随单冻结。报销金额与所选凭证不在此概念上，归报销明细。 | REV-EXP-51（2026-11-30）取代 T1：取消「个人消费账」独立容器 |
| 消费凭证选入（本单已选凭证） | Evidence Selection | 员工把已准入、归属本人的消费凭证加入一张报销单草稿，由该单立即独占。选入只表达本单准备使用该凭证，不表达它对应哪笔消费。 | 选入、保持与释放规则见 UC-02-02 §7.1；依据 REV-EXP-52 |
| 消费凭证配对 | Evidence Pairing | 把本单一张已选消费凭证指定给本单的一条报销明细，说明该凭证支持哪笔消费的报销；解除配对不释放本单占用。 | 一票至多配一条明细、一行可配多票；提交时所有已选凭证须恰好配对。依据 REV-EXP-52 |
| 征召（已取消） | Claim | 原指报销单选用单外消费与凭证并建立排他绑定的动作。消费改为登记即入单后不再征召；凭证现改称「选入」，并先于行级配对成立。 | REV-EXP-51、REV-EXP-52；留此条供旧文档对照 |
| 明细绑定（旧称） | Claim Occupation | 旧时把消费或凭证直接绑定报销明细并同时形成独占的名称。现行消费以登记归属单据，凭证先选入单据再与明细配对；保留旧称供历史文档对照。 | REV-EXP-52；现行规则见 UC-02-02 §7.1 |
| 报销单结清 | Order Settlement | 报销单单据闭环＝认账生效＋冲借款＋差额结算（如产生）；中间张无差额也算结清。 | 结清两层（2026-11-12）：区别于借款经济结清 |

## B. 凭证与证据

| 术语 | 英文 | 定义 | 备注 |
|------|------|------|------|
| 原始凭证 | Source Document | 证明经济业务发生 / 完成的原始书面证据（发票、行程单、收据、银行回单、报销单等）。**范围大于发票**。 | N2 已规范化 |
| 记账凭证 | Accounting Voucher | 会计根据原始凭证编制、含借贷科目与金额、用于登账并推送 ERP 的凭证。与原始凭证严格区分。 | N2 已规范化 |
| 发票 | Invoice | 第三方税务凭证，是消费凭证的**税务形态**；承担增值税抵扣 / 所得税扣除职能。只是原始凭证的一种。 | 非唯一凭证 |
| 消费凭证 | Evidence | 经分形态初步校验合格的消费事实证据；多形态：发票 / 特殊票据 / 收据 / 行程单 / 海外凭证。 | 准入制；归属上传人，选入限归属人（UC2-T10）；准入不等于选入（REV-EXP-52） |
| 校验记录 | Evidence Check | 一次消费凭证校验与查重的留痕，记录验真、主体校验、查重结论及拒绝原因；每次修正重验形成新的校验记录。 | 准入与修正重验规则见 UC-16-01、REV-EXP-29 |
| 公司登记资料 | Company Registration | 本公司用于消费凭证购买方主体校验的登记信息，本期包括公司全称和纳税人识别号，二者属于同一法人主体。 | 本期单法人；主体校验规则见 UC-16-01 §7.1、REV-EXP-12 |
| 收票登记 | Invoice Reception | 外来票据（各形态）的接收与初步校验登记；只有校验通过的才准入凭证池，被拒的留痕于此、不可选入。 | 被拒记录可按实际票面修正重验，见 REV-EXP-29 |
| 凭证池 | Evidence Pool | 本企业全部通过收票校验及查重、具备被选用资格的消费凭证集合；按查重键企业级去重。 | 查重索引企业级全量；选用限归属本人（UC2-T10）；准入语义见 REV-EXP-29 |
| 票据归属（持有人） | Invoice Ownership | 票据的使用权归属；本期默认＝上传人（上传人＝消费人＝垫钱人）。归属定谁能选用，不定查重范围。 | UC2-T10 已裁决（2026-11-12）：归属个人、查重企业 |
| 消费主张 | Expense Entry | 一笔实际消费的主张记录（时间 / 金额 / 场景 / 支付方式 / 来源）；是**主张**，不是会计分录。 | 登记≠入账；不再以“消费明细”作为别名，避免与报销单中的“报销明细”混淆 |
| 消费事由 | Expense Purpose | 申请人陈述的"为什么花这笔钱"；是**主张**不是凭证，需佐证材料 + 审批裁决。 | |
| 银行流水 | Bank Statement | 银行实际收付的第三方证据（资金凭证），证明资金结算事实；导入后用于流水核对。 | |
| 导入批次 | Statement Import Batch | 一次银行流水文件导入的处理单位及结果留痕，记录新增、重复、异常数量及整批结果；任一行异常则整批拒绝，重复流水只计数不新增入库。 | 去重、异常及原子性规则见 UC-13-01、REV-EXP-30 |
| 资金凭证 | Fund Evidence | 证明资金收付事实的证据（银行回单 / 流水 / 工资扣回记录）；与消费凭证（证明支出）是两类。 | |

## C. 会计基础

| 术语 | 英文 | 定义 | 备注 |
|------|------|------|------|
| 会计科目 | Accounting Account | 对会计要素分类核算的项目名称，是设置账户的依据；分资产 / 负债 / 权益 / 成本 / 损益。 | |
| 借 / 贷 | Debit / Credit | 账户的左 / 右方向标签，本身不携带增减；增减由账户类型决定（资产/费用借增贷减，负债/权益/收入贷增借减）。 | |
| 借贷记账法 | Double-entry Bookkeeping | 每笔业务同时在至少两个科目登记借贷、金额相等（有借必有贷，借贷必相等）。 | |
| 会计等式 | Accounting Equation | 资产 + 费用 = 负债 + 所有者权益 + 收入；借贷方向规则由此推导。 | |
| 辅助核算维度 | Auxiliary Dimension | 挂在分录上的归集对象（员工 / 项目 / 部门 / 成本中心），**不设成科目**。 | |
| 科目映射 | Account Mapping | 费用类型 × 场景 × 部门 × 项目 → 会计科目 + 税率 + 可抵扣标志的配置。 | |
| 进项税额 | Input VAT | 采购时垫付、将来可抵扣的增值税；记借方（负债抵减）。 | |
| 权责发生制 | Accrual Basis | 费用在确认时（而非付款时）入账；付钱 ≠ 费用发生。 | |
| 会计期间 / 期间关账 | Accounting Period / Period Close | 月末 / 年末封账（总账侧，归 ERP）。与"单据结清关闭"严格区分；本系统本期不做期间关账。 | C1 已裁决（2026-11-11）：本期排除，归 ERP |
| 经济结清 | Economic Settlement | 一笔借款的往来余额归零，员工与公司就该借款两清，但凭证尚未回写；分次报销由最后一张或结清动作达到。状态行为归 `AdvanceApplication`（平账事件触发），借款只记录结清时间事实，报销单只触发并投影。 | 双终点之一（UC2-T11）；状态与行为归属见 REV-EXP-58 |
| 法律关闭 | Legal Closure | 凭证回写后的终态关闭，法定记账义务履行完毕；与经济结清构成双终点。 | 双终点之一 |
| 不变式 | Invariant | 每笔交易 / 账户须恒成立的约束（借贷平衡、余额=流水累计、平账才关闭、币种一致）；形式平衡 ≠ 业务正确。 | |

## D. 流程与角色

| 术语 | 英文 | 定义 | 备注 |
|------|------|------|------|
| 费用授权 | Expense Authorization | 事前费用申请（差旅 / 招待 / 采购），登记费用申请单；备用金申请关联预算、经审批放款，直报申请随报销提交成立，两者生命周期分离。 | UC1-N1（2026-11-14）：统一费用申请单；模式子类型见 REV-EXP-58；直接报销的提交口径见 REV-EXP-45 |
| 审批 | Approval | 对费用申请或报销作出批准 / 驳回的业务动作。费用申请审批与报销审批均由本系统流程实例承载（报销审批见 REV-EXP-47）。 | 费用申请审批参与者经接口解析（REV-ORG-02）；报销审批边界见 UC-02-02 |
| 财务审核 | Financial Review | 财务对票据合规、标准合规、预算、查重、科目归属的审核。 | 本期整单批准/驳回，不核减；核减在填报期由员工调整（UC2-T2） |
| 记账 | Bookkeeping | 把经济业务翻译成借贷分录、分类平衡地登账；会计职责，非抄流水。 | |
| 出纳 / 资金执行 | Cashier / Fund Execution | 执行收付、登记流水、对账；与审批 / 记账 / 财务审核职责分离。 | |
| 资金安排 | Payment Instruction | 由已成立业务理由装配的唯一一笔收付款安排（来源 / 方向 / 用途 / 金额币种定格）。 | 用途区分放款、补付与退款，形成时定格。 |
| 办理方式 | Handling Arrangement | 资金安排"怎么付 / 收"的承载（网银手工 / 银企直连 / 对方转入 / 工资扣回）。 | |
| 已办理 | Handled | 执行确认后由经办人（出纳 / 借款员工）在所属业务用例中登记的声明事实（声明人、时间）；表示该资金安排已按安排金额办理完成。付款安排据此登记放款或补付，退款安排仍须流水匹配确认到账。 | |
| <a id="pending-match-arrangement"></a>待匹配资金安排 | Payment Instruction Pending Match | 已登记「已办理」声明、尚未建立有效流水匹配关系的资金安排；是既有资金安排所处的业务条件。对付款安排不阻塞放款成立，对退款安排是登记退款的前提。 | 列表进入、移出与重试见 [UC-13-02 §7.1](modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md#71-待匹配资金安排列表)。 |
| 已匹配 | Matched | 流水与资金安排建立有效对应关系的核对结论；流水是证据，不是账本。付款安排用于事后核对，退款安排用于到账确认。 | 匹配约束见 [UC-13-02 §7](modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md#7-业务规则)，方向与净额见 [§7.2](modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md#72-方向与匹配净额)。 |
| 执行确认 | Execution Confirmation | 经办人确认资金安排已按安排金额办理完成并登记「已办理」的动作；付款由出纳执行，退款由借款员工执行。付款类收付据此成立，不等于到账。 | 用例见 [UC-01-01](modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)、[UC-01-03](modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)、[UC-02-02](modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)；裁决见 [REV-EXP-54](../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)。 |
| 流水核对 | Statement Reconciliation | 以已入库流水与资金安排建立匹配关系，核对执行确认或确认到账的支持用例；付款安排的事后核对不改变已成立的放款，退款安排以匹配成立为登记前提。 | [UC-13-02](modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md)；裁决见 [REV-EXP-54](../doc/decisions/2026-12-01-payment-on-execution-confirmation.md)。 |
| 证据闭环 | Evidence Reconciliation | 第三方凭证已到位，是关账门禁；与流水核对分离，不承诺次序。 | |
| 流水匹配 | Statement Match | 银行流水与资金安排之间的分配关系；付款安排用于事后核对，退款安排用于到账确认。 | 规则见 [UC-13-02 §7](modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md#7-业务规则)。 |
| 打款 | Disbursement | 出纳将备用金 / 报销款转入员工指定收款账户。 | |
| 关账（单据结清关闭） | Document Closure | 单据级结清关闭（余额归零 + 证据闭环 + 凭证回写），**非会计期间关闭**。 | C1 已裁决 |
| 归档 | Archiving | 全证据链快照归档，不可篡改，供合规 / 审计调阅。 | |

## E. 控制与配置

| 术语 | 英文 | 定义 | 备注 |
|------|------|------|------|
| 费用类型 | Expense Type | 消费的业务分类（差旅 / 招待 / 办公 / 设备），用于额度校验、预算控制、科目映射。 | |
| 费用标准 | Expense Standard | 某类消费的单日 / 单次金额上限；超标准可配置为禁止提交或审批加签。 | |
| 额度规则 | Quota Rule | 单笔上限 / 未核销笔数上限 / 未核销总金额上限，多维度组合；多规则命中取最小值。 | |
| 预算 | Budget | 按部门、项目、费用类型等维度分配，用于约束费用支出的额度。 | 消耗及关账差额释放的现有约定见 [UC-02-02 §4](modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#4-后置条件)；UC3 具体流程待建。 |
| 预算冻结 | Budget Freeze | 为费用申请预留预算额度，使其暂不可供其他申请使用；冻结尚不等于预算消耗。 | 占用见 [UC-01-01 §5](modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#5-主事件流)，保持与驳回释放见 [§4](modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#4-后置条件)；终止处理见 [§8](modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#8-异常todo)。 |
| 成本中心 | Cost Center | 承担费用的组织单元，用于预算归属与费用核算（辅助核算维度）。 | 目录与员工可选范围由外部成本中心系统提供，本系统只读；外部编码为键、名称仅展示，见 [REV-ORG-05](../doc/decisions/2026-11-19-cost-center-external-catalog.md) |
| 人员级别 | Personnel Level | 员工职级分类，用于额度上限配置与审批矩阵判断。 | |
| 门禁 | Gate | 事实性校验，可自动化（验真 / 查重 / 借贷平衡 / 平账）；与裁决分离。 | |
| 裁决 | Adjudication | 人的权威判断（该不该认、核减多少、事由合理性），不可纯门禁。 | |

## F. 组织与账号

| 术语 | 英文 | 定义 | 备注 |
|------|------|------|------|
| 员工 | Employee | 与公司存在用工关系的自然人；可在报销业务中作为申请人或承担流程节点职责。 | 本期恢复员工档案：建档、档案维护与离职见 [UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)、[UC-11-02](modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md)；依据 [REV-ORG-03](../doc/decisions/2026-11-19-restore-employee-management.md) |
| 员工身份引用 | Employee Reference | 本系统在报销业务中用于识别和引用员工的信息，不等同于完整员工档案；可由内部员工档案或外部系统提供。 | 本期由员工档案提供，含收款账户；费用归属不属于员工身份引用（[REV-ORG-05](../doc/decisions/2026-11-19-cost-center-external-catalog.md)）；员工标识作为跨客户稳定键的政策仍随 [ORG-03](reviews/organization-access-control.md#org-03-r1r2r4-把单一-hr-政策写成系统规则) 延期 |
| 流程职责 | Process Duty | 流程节点需要承担的办理职责，例如主管审批、财务审核、出纳办理；在给定业务上下文中由具体员工承担。 | 与授权角色区分，见 [REV-ORG-01B](../doc/decisions/2026-11-15-role-duty-terminology.md)；职责码与指定员工归 [UC-11-05](modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)（[REV-ORG-08](../doc/decisions/2026-11-20-process-duty-configuration.md)） |
| 流程节点责任人 | Workflow Node Assignee | 在给定业务上下文中承担某个流程节点办理职责的员工。 | 各流程提供查询接口，约定见[流程引擎公共衔接说明](cross-cutting/workflow-integration.md)；具体员工由职责配置指定（[UC-11-05](modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)） |
| 工号 | Employee ID | 客户人员系统标识员工的编号；本期作为员工档案的唯一业务键与历史单据的关联键。 | 工号终身唯一、创建后不可修改（R2，[UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)）；跨客户是否复用等通用政策仍随 [ORG-03](reviews/organization-access-control.md#org-03-r1r2r4-把单一-hr-政策写成系统规则) 延期；账号标识见“登录账号” |
| 登录账号 | User Account | 用户访问系统的身份凭证载体；账号有两个开通入口：员工建档联动自动开通（标识等于工号），管理员手工开通（标识不强制等于工号）。 | 本地账号开通与生命周期见 [UC-12-02](modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)，自动开通用例见 [UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)；凭证规则见 cross-cutting 密码策略；依据 [REV-ORG-04](../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md) |
| 一次性临时密码 | One-Time Temporary Password | 员工建档自动开通账号时生成、仅随建档响应返回一次的临时凭证；明文不落库、不写日志，员工首次登录须改密。 | 手工开通不返回初始密码，由管理员按 UC-12-02 流程 B 重置后交付；见 [REV-ORG-04](../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md) |
| 账号终止 | Account Termination | 员工离职联动的账号终态：不可启用、不可重置、不可绑定，登录与权限判定即时拒绝。 | 与管理员可恢复的「停用」不同；见 [UC-12-02 流程 F](modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md) 与 [REV-AC-09](../doc/decisions/2026-11-19-resigned-account-terminated.md) |
| 授权角色（RBAC 角色） | Authorization Role | 一组应用功能授权的集合载体，可在运行时定义并分配给账号；可停用 / 启用。 | 访问控制中的“角色”指本概念；用例参与者表中的“角色”表示参与者身份，不等于授权配置 |
| 资源 / 动作 | Resource / Action | 资源是被保护的业务对象，动作是资源上的操作；动作码在资源内唯一。 | |
| 授权 | Permission | 角色 × 动作的授予事实；可停用（保留记录）或撤销（删除记录）。 | |

---

## 已裁决记录

本节仅保留追溯索引，历史结论已迁入[只追加决策日志](../doc/decisions/README.md)。原编号和本节锚点保留；现行行为以对应用例为准。

R1/R2/R4 涉及的员工管理政策随 [REV-ORG-01D](../doc/decisions/2026-11-15-workflow-owned-assignee-query.md) 退出本期，原记录不作为当前 RBAC 或本地账号开通的前置。账号开通现行依据为 [REV-AC-03](../doc/decisions/2026-11-15-local-account-provisioning.md)；R3 密码策略继续适用。延期不构成对员工政策的新裁决。

2026-11-19 该延期仅保留为历史记录：[REV-ORG-03](../doc/decisions/2026-11-19-restore-employee-management.md) 恢复员工建档、档案维护与离职联动；R1 按离职终态定为不支持复职，R2 工号终身不可复用，R4 注销不引入，现行行为以 [UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)、[UC-11-02](modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md) 为准。

| 编号 | 议题 | 日志 |
|---|---|---|
| N1 | 单据命名 | [原记录](../doc/decisions/2026-11-14-import.md#n1) |
| N3 | 备用金制度口径 | [原记录](../doc/decisions/2026-11-14-import.md#n3) |
| C1 | 会计期间 / 期间关账 | [原记录](../doc/decisions/2026-11-14-import.md#c1) |
| R1 | 员工复职 | [原记录](../doc/decisions/2026-11-14-import.md#r1) |
| R2 | 工号复用 | [原记录](../doc/decisions/2026-11-14-import.md#r2) |
| R3 | 密码策略 | [原记录](../doc/decisions/2026-11-14-import.md#r3) |
| R4 | 注销概念 | [原记录](../doc/decisions/2026-11-14-import.md#r4) |
| UC2-T1 | 消费与票据入口 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t1)；模块归属及填报衔接由 [REV-EXP-44](../doc/decisions/2026-11-21-reimbursement-material-preparation.md)部分替代 |
| UC2-T2 | 行级核减（C2） | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t2) |
| UC2-T3 | 票面勾稽（C3） | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t3) |
| UC2-T4 | 票据本期范围 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t4) |
| UC2-T5 | 超额处理 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t5) |
| UC2-T6 | 分次报销 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t6) |
| UC2-T7 | 多退少补渠道 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t7) |
| UC2-T8 | 预算消耗 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t8) |
| UC2-T9 | 撤回与更正 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t9) |
| UC2-T10 | 票据归属与查重范围 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t10) |
| UC2-T11 | 平账与借款单关闭归属 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t11) |
| UC2-T12 | 草稿征召即排他占用 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-t12) |
| UC2-N1 | 报销单创建 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-n1) |
| UC2-N2 | 结清两层 | [原记录](../doc/decisions/2026-11-14-import.md#uc2-n2) |
| UC1-N1 | 费用申请统一 | [原记录](../doc/decisions/2026-11-14-import.md#uc1-n1) |
| UC1-S1 | 备用金申请与直报事由登记拆分 | [记录](../doc/decisions/2026-11-14-expense-use-case-split.md) |
| REV-EXP-15 | 备用金独立结清退款 | [记录](../doc/decisions/2026-11-14-independent-advance-settlement.md) |
| REV-EXP-15A | 备用金结清的退款、补付与平账 | [记录](../doc/decisions/2026-11-14-advance-settlement-directions.md) |
