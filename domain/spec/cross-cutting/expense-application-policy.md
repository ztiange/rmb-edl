# 费用申请公共规则

适用于 UC-01-01 备用金申请与 [UC-02-03 直报填报与提交](../modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)，其中事由与归属规则供两种报销填报路径引用。由模块 README 迁入，整理依据见 [DOC-20261114-02](../../doc/decisions/2026-11-14-module-readme-navigation.md)。

## 已确认规则

- **本人办理**：本期备用金申请与直报填报均由申请人本人创建、修改和提交，不支持代填或代提交。系统拒绝他人代办：不创建申请、不保存代修改、不使代提交生效，已有申请内容和状态保持不变。该限制针对申请办理，审批、出纳等角色仍按各用例职责执行（[REV-EXP-13](../../doc/decisions/2026-11-14-self-service-application.md)）。
- **必填齐全**：保存时必填字段必须齐全，不支持部分暂存。
- **事由、归属与收款账户**：备用金与直报申请均以稳定申请单承载身份，以提交轮次承载事由、费用归属与收款账户快照；报销单引用申请及最终批准轮次，不另建模式对象。直报在填报内由员工填写事由与费用归属，收款账户由系统从人员主数据取得且员工不可编辑，随整单提交形成一轮申请材料（[REV-EXP-45](../../doc/decisions/2026-11-21-direct-report-unified-submission.md)、[REV-EXP-46](../../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)、[REV-EXP-58](../../doc/decisions/2026-12-03-simplified-application-proposal.md)）。事由与消费场景/费用类型的关联由审核人员裁决，系统不做判断。消费场景与费用类型记录在消费主张中。
- **码表共用**：消费登记与费用申请使用同一套消费场景、费用类型码表；消费登记不另建取值定义（[REV-EXP-25](../../doc/decisions/2026-11-15-expense-entry-review.md)）。
- **方案版本**：草稿阶段保存时保持当前申请与当前提交轮次身份，只替换该轮内容；提交成功后冻结这一轮。驳回修订在同一申请下建立下一轮，旧轮次及其审批记录不改写；同一申请可反复修订（[REV-EXP-20](../../doc/decisions/2026-11-15-expense-application-proposal.md)、[REV-EXP-58](../../doc/decisions/2026-12-03-simplified-application-proposal.md)）。
- **状态与行为归属**：`ExpenseApplication` 只保存稳定身份、全部提交轮次、当前轮次、生效轮次和共同审计事实。备用金状态与行为归继承它的 `AdvanceApplication`，直报状态与行为归继承它的 `DirectApplication`；不存在分类字段、两个可空模式引用或基类按模式分派命令。草稿编辑和驳回修订均不替换申请（[REV-EXP-22](../../doc/decisions/2026-11-15-form-owned-state-machines.md)、[REV-EXP-24](../../doc/decisions/2026-11-15-form-polymorphic-behavior.md)、[REV-EXP-58](../../doc/decisions/2026-12-03-simplified-application-proposal.md)）。
- **处理记录与材料共享**：备用金审批流程实例直接绑定被提交的申请轮次，每轮至多一个流程实例；申请审批、报销审批与后续结算共享同一申请事实和最终批准轮次，不复制申请材料或申请模式。直报没有申请审批流程，报销提交直接使直报申请生效（[REV-EXP-23](../../doc/decisions/2026-11-15-approval-record-on-advance-form.md)、[REV-EXP-58](../../doc/decisions/2026-12-03-simplified-application-proposal.md)）。
- **收款账户快照**：每轮申请材料保存时从外部人员主数据取得收款账号和户名并复制为快照，两者均必填，户名与申请人一致；员工不可编辑账号或户名，需变更时在人员主数据维护。成功提交后该轮快照冻结，后续放款或补付读取对应批准轮次；生效后的人员资料变更不影响该轮材料（[REV-EXP-19](../../doc/decisions/2026-11-15-advance-receiving-account-required.md)、[REV-EXP-20](../../doc/decisions/2026-11-15-expense-application-proposal.md)、[REV-EXP-28](../../doc/decisions/2026-11-15-direct-receiving-account.md)）。
- **直报开户**：费用申请单是直报往来账户的业务来源；直报申请随报销一次提交成立，同时开立余额为零的账户，报销单引用该申请并使用既有账户，不另行开户。申请成立、开户与报销单提交同成败，不留下只有申请生效的状态（[REV-EXP-21](../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)、[REV-EXP-45](../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
- **借款时点与事实边界**：备用金批准只使申请生效，并以该费用申请单为来源形成首次放款安排；放款确认后才成立借款、员工欠款及对应费用往来账户。借款只保存借款金额、放款时间与经济结清时间等资金事实，不承载申请状态或第二套生命周期（[REV-EXP-21](../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)、[REV-EXP-58](../../doc/decisions/2026-12-03-simplified-application-proposal.md)）。
- **审批参与者**：审批由本系统流程承载；节点参与者经接口解析，接口只决定角色或用户来源，不决定审批级数和策略（[REV-ORG-02](../../doc/decisions/2026-11-15-approval-actor-resolution.md)）。
