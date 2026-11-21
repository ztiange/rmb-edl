# 费用申请公共规则

适用于 UC-01-01 备用金申请与 [UC-02-03 直报填报与提交](../modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)，其中事由与归属规则供两种报销填报路径引用。由模块 README 迁入，整理依据见 [DOC-20261114-02](../../doc/decisions/2026-11-14-module-readme-navigation.md)。

## 已确认规则

- **本人办理**：本期备用金申请与直报填报均由申请人本人创建、修改和提交，不支持代填或代提交。系统拒绝他人代办：不创建申请、不保存代修改、不使代提交生效，已有申请内容和状态保持不变。该限制针对申请办理，审批、出纳等角色仍按各用例职责执行（[REV-EXP-13](../../doc/decisions/2026-11-14-self-service-application.md)）。
- **必填齐全**：保存时必填字段必须齐全，不支持部分暂存。
- **事由、归属与收款账户**：费用申请单维护事由、费用归属与收款账户，报销单引用、不自带；直报形式在直报填报内由员工填写事由与费用归属，收款账户由系统从人员主数据取得且员工不可编辑，随一次提交由申请单承载并定格（[REV-EXP-45](../../doc/decisions/2026-11-21-direct-report-unified-submission.md)、[REV-EXP-46](../../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)）。事由与消费场景/费用类型的关联由审核人员裁决，系统不做判断。消费场景与费用类型记录在消费主张中。
- **码表共用**：消费登记与费用申请使用同一套消费场景、费用类型码表；消费登记不另建取值定义（[REV-EXP-25](../../doc/decisions/2026-11-15-expense-entry-review.md)）。
- **方案版本**：草稿阶段保存时保持当前方案身份，以本次材料整体替换方案内容及草稿形式对象；提交成功后冻结方案及其形式对象。驳回修订复制业务内容，建立新方案及同类型新形式对象；旧方案、旧形式及旧审批流程不改写（[REV-EXP-20](../../doc/decisions/2026-11-15-expense-application-proposal.md)、[REV-EXP-23](../../doc/decisions/2026-11-15-approval-record-on-advance-form.md)）。
- **状态与行为归属**：备用金与直报的状态及类别行为分别由对应申请形式多态承载；备用金形式是其申请状态的唯一权威。申请单只保存共同业务事实，不提供待审批、待放款等类别状态判断，不运行两套类别的合并状态机。申请方案保存本轮共同内容、提交事实及预算占用引用；申请单通过当前方案唯一的 `form` 访问器委托提交、可编辑性与草稿作废，类别专属操作由具体形式承接。旧形式保留终态，修订使用新形式（[REV-EXP-22](../../doc/decisions/2026-11-15-form-owned-state-machines.md)、[REV-EXP-24](../../doc/decisions/2026-11-15-form-polymorphic-behavior.md)）。
- **处理记录**：每份备用金形式至多对应一个审批流程实例；流程实例按形式和所属申请均可追溯。直报没有处理记录，报销提交直接使直报形式生效（[REV-EXP-23](../../doc/decisions/2026-11-15-approval-record-on-advance-form.md)）。
- **收款账户快照**：备用金与直报方案保存时均从外部人员主数据取得收款账号和户名并复制为快照，两者均必填，户名与申请人一致；员工不可编辑账号或户名，需变更时在人员主数据维护；申请登记生效后定格（直报随报销提交同时生效），后续放款或补付以方案快照为准。生效后的人员资料变更不影响当前申请及其收付安排（[REV-EXP-19](../../doc/decisions/2026-11-15-advance-receiving-account-required.md)、[REV-EXP-20](../../doc/decisions/2026-11-15-expense-application-proposal.md)、[REV-EXP-28](../../doc/decisions/2026-11-15-direct-receiving-account.md)）。
- **直报开户**：费用申请单是直报往来账户的业务来源；直报申请随报销一次提交成立，并由直报形式同时开立余额为零的账户，报销单引用该申请并使用既有账户，不另行开户。申请成立、开户与报销单提交同成败，不留下只有申请生效的状态（[REV-EXP-21](../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)、[REV-EXP-45](../../doc/decisions/2026-11-21-direct-report-unified-submission.md)）。
- **借款时点与事实边界**：备用金批准只使申请生效，并以该费用申请单为来源形成首次放款安排；放款确认后才成立借款、员工欠款及对应费用往来账户。借款只保存借款金额、放款时间与经济结清时间等资金事实，不承载申请状态或第二套生命周期（[REV-EXP-21](../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)、[REV-EXP-24](../../doc/decisions/2026-11-15-form-polymorphic-behavior.md)）。
- **审批参与者**：审批由本系统流程承载；节点参与者经接口解析，接口只决定角色或用户来源，不决定审批级数和策略（[REV-ORG-02](../../doc/decisions/2026-11-15-approval-actor-resolution.md)）。
