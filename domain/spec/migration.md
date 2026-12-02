# 移植清单

本文件维护旧库与新库的对应关系、迁移进度及待核实事项，可以持续更新。现行行为以用例为准，已确认决定见[决策日志](../doc/decisions/README.md)。

本轮按 2026-11-14 仓库中的 8 处移植说明整理，未重新核验兄弟仓库或原始讨论。旧编号只作来源坐标，不表示旧需求已获本工程认可。原文完整保存在[历史快照](../doc/history/2026-11-14-migration.md)。

## 旧新对应关系

| 来源范围 | 当前入口 | 迁移记录与依据 |
|---|---|---|
| 旧 module-01 的申请、审批及 module-05 的付款办理 | [UC-01-01 备用金申请](modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md)；执行确认由 module-13 支持 | 现归备用金申请主流程；直报的填写与提交见 [UC-02-03](modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)；[来源 01–02](../doc/history/2026-11-14-migration.md#source-01)、[UC1-N1](../doc/decisions/2026-11-14-import.md#uc1-n1)。2026-11-15 起申请方案与处理记录按 [REV-EXP-20](../doc/decisions/2026-11-15-expense-application-proposal.md) 迁移，审批流程归备用金形式按 [REV-EXP-23](../doc/decisions/2026-11-15-approval-record-on-advance-form.md) 调整，申请形式多态承接类别行为、申请单只保留共同事实按 [REV-EXP-24](../doc/decisions/2026-11-15-form-polymorphic-behavior.md) 落地；备用金形式成为申请状态唯一权威，借款仅保留资金事实，首次放款与直报开户来源归费用申请单。审批参与者来源按 [REV-ORG-02](../doc/decisions/2026-11-15-approval-actor-resolution.md) 适配；借款时点与直报开户见 [REV-EXP-21](../doc/decisions/2026-11-15-advance-loan-at-disbursement.md)，直报随报销提交成立见 [REV-EXP-45](../doc/decisions/2026-11-21-direct-report-unified-submission.md) |
| 旧 module-02 消费记账；旧 UC-02-02 归属改判与作废重录、UC-02-03 修改 | [UC-02-01 消费登记](modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md) | 消费现按 [REV-EXP-51](../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md) 在报销单草稿内登记，修改/作废见当前 V1/V2；旧扫码/平台编号已失效；[来源 04](../doc/history/2026-11-14-migration.md#source-04)、原 [UC2-T1](../doc/decisions/2026-11-14-import.md#uc2-t1) 已由 REV-EXP-51 取代 |
| 先记后组单（UC2-T1）与「个人消费账」独立容器 | [REV-EXP-51](../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md) | 2026-11-30 起消费在报销单草稿内登记即归属该单；报销明细保留并须与消费同单；消费凭证仍为企业凭证池，后续选入规则由 REV-EXP-52 承接 |
| 消费凭证按报销明细直接绑定并占用的旧口径 | [REV-EXP-52](../doc/decisions/2026-11-30-reimbursement-evidence-selection.md) | 2026-11-30 起凭证先选入报销单并立即独占，再与明细配对；解除行级配对仍留本单，移出或整单作废才释放。默认开发库已按 [OPS-DEVDB-01](../doc/decisions/2026-11-30-devdb-evidence-schema-reset.md) 清理重建，不迁移旧关系；生产及其他环境的存量迁移仍待裁决 |
| 旧 module-04 的整理核销、审批生效、结算移交 | [UC-02-02 报销填报与结算](modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md) | 合为本张报销的端到端办理；[来源 03](../doc/history/2026-11-14-migration.md#source-03)、[来源 05](../doc/history/2026-11-14-migration.md#source-05) |
| 旧 module-05 的 UC-05-03 流水导入、UC-05-04 匹配核对 | [module-13 资金执行](modules/module-13-fund-execution/README.md) | 办理及声明归消费方，导入与匹配归支持用例；[来源 06](../doc/history/2026-11-14-migration.md#source-06)。该历史说明自述 2026-11-11 口径，未取得独立原始确认记录 |
| 旧 module-03 消费凭证 UC-03-01～09 | [UC-16-01 收票与校验准入](modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md) | 按当前范围合并为一个用例及变体；原文逐项对应见[来源 08](../doc/history/2026-11-14-migration.md#source-08)，本期形态依据见 [UC2-T4](../doc/decisions/2026-11-14-import.md#uc2-t4) |
| 本工程曾有的 UC-16-02 作废与红冲 | [收票待评审事项](modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md#8-异常todo) | 文件已移除，作废/红冲本期不支持；移除说明见[来源 07](../doc/history/2026-11-14-migration.md#source-07)，原始删除决定日期未核实 |

组织与访问控制模块原 README 标为“新建模块，无前版直接对应”，原文见[本轮快照](../doc/history/2026-11-14-module-readmes.md)。本次沿用该来源说明，未补造独立历史确认日期。

## 收票需求归属调整

原 module-16 / UC-16-01 → [module-02 / UC-16-01](modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md)，旧路径保留导航。迁移依据：[REV-EXP-44](../doc/decisions/2026-11-21-reimbursement-material-preparation.md)。

## 直报填报归属调整

原 UC-01-02 直报事由登记（module-01）→ [UC-02-03 直报填报与提交](modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)（module-02）：直报不再单独办理事由登记，事由、费用归属与系统取得的收款账户随整单一次提交成立，提交前及驳回后可随整单修改；收款账户只读、员工不可编辑，同一员工可并存多份草稿。原 UC-01-02 路径保留导航，编号不复用。迁移依据：[REV-EXP-45](../doc/decisions/2026-11-21-direct-report-unified-submission.md)、[REV-EXP-46](../doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)。2026-12-01 起「作废后不重建」由 [REV-EXP-55](../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md) 取代：作废后可在原申请上重建，结清后可补报。

## 报销单创建时点调整

2026-12-01 按 [REV-EXP-55](../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)，备用金放款成立后由系统自动预建首张报销草稿，后续张由员工新建；同一费用申请至多一张活动报销单，直报由「一份申请至多一张报销单」（[REV-EXP-26](../doc/decisions/2026-11-15-direct-reimbursement-cardinality.md)）放宽为串行多张。旧库「系统预建报销单草稿」在放款时点部分恢复，区别于旧库在申请流程中预建的做法。存量已放款申请不回溯补建，员工沿用现有新建入口。

## 员工与工作流身份升级

切换 [REV-AC-12](../doc/decisions/2026-12-02-accountability-ref.md) 前，已有数据的环境需单独迁移。新列应按运行库的 JPA 映射和部署环境的命名策略建立。

- 当前直接绑定版本从 `account.employee_id` 读取员工主键。更早的版本从 `Account.user → EmployeeUser.employee` 取得同一主键。
- 账号回填 `accountability_id` 为该主键，`accountability_source` 为 `rmb.domain.organization.Employee`，`accountability_displayName` 为迁移时的员工姓名。原来未绑定的账号保留空列。核对每名员工至多由一个账号代表，再切换应用读取。
- 在办待办从旧负责人记录取员工，改为关联 `TSKParticipantOwner`。新引用用员工持久化主键和来源 `rmb.domain.organization.Employee`。保留任务、扩展、令牌及状态，避免重新指派或补发待办。
- 历史活动应保留原执行人关联或单独归档。只有留存了执行当时的显示名才可据此回填快照。移除旧实体类型前应确认历史读取方式。
- 上述存量迁移需在目标库副本验证。当前仓库构建与本机 Maven 安装不会执行这些操作。

## 迁移待办入口

2026-11-15 module-11 暂退出本期，[旧用例入口](modules/module-11-organization/README.md)保留 UC-11-01/02/04 的追溯；UC-11-03 为 R4 中已移除的注销编号，不复用。各流程现自行提供责任人查询接口，原 UC-11-04 的规则迁入[流程引擎公共衔接说明](cross-cutting/workflow-integration.md)，[流程与责任人索引](cross-cutting/process-responsibilities.md)保留。依据见 [REV-ORG-01D](../doc/decisions/2026-11-15-workflow-owned-assignee-query.md)，原文见[历史快照](../doc/history/2026-11-15-module-11-before-exit.md)。

2026-11-15 原 UC-11-01 的账号开通职责由 [UC-12-02](modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md) 流程 D 承接，停用 / 启用统一归其流程 C；员工入离职触发的账号联动不随职责迁移恢复。依据见 [REV-AC-03](../doc/decisions/2026-11-15-local-account-provisioning.md)：本期管理员独立开通本地账号，账号标识不强制等于工号。此处记录需求归属调整；账号开通、凭证状态与访问控制的模型及验收同步情况见 [AC-03](reviews/organization-access-control.md#ac-03-账号生命周期有两个家)。

员工管理、员工标识通用政策及员工状态与账号联动随 [ORG-03](reviews/organization-access-control.md#org-03-r1r2r4-把单一-hr-政策写成系统规则)、[ORG-04](reviews/organization-access-control.md#org-04-同事务整体回滚与外部员工源不兼容) 延期，不作为本期 RBAC 的前置；历史 R1/R2/R4 保留供追溯。该延期结论已由下方 2026-11-19 段落取代，此处保留原文供追溯。

2026-11-19 恢复本期员工管理：[UC-11-01 员工建档与档案维护](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)、[UC-11-02 员工离职与账号终止](modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md) 解封为现行用例；建档不再自动开通账号，账号开通仍由 [UC-12-02](modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md) 流程 D 承接，绑定归其流程 E。收款账户与费用归属候选改由员工档案提供，费用申请的必填、户名一致与快照规则不变。UC-11-04 责任人与职责查询不恢复，仍按[流程引擎公共衔接说明](cross-cutting/workflow-integration.md)由各流程提供。依据见 [REV-ORG-03](../doc/decisions/2026-11-19-restore-employee-management.md)，旧用例原文仍见[历史快照](../doc/history/2026-11-15-module-11-before-exit.md)。

2026-11-19 员工建档恢复联动开通账号：按 [REV-ORG-04](../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)，[UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md) 建档成功即由系统开通账号标识等于工号、状态待首改的登录账号，一次性临时密码随建档响应返回，开号与建档同次提交成败一致；[UC-12-02](modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md) 新增流程 G 承接建档联动，流程 D 保留为手工渠道（非员工账号与异常补救），流程身份绑定仍在流程 E 由管理员单独执行。上一段 2026-11-19 中「建档不再自动开通账号」的口径由本段取代，原文保留供追溯。

2026-11-19 费用归属改由外部成本中心系统提供：按 [REV-ORG-05](../doc/decisions/2026-11-19-cost-center-external-catalog.md)，[UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md) 不再保存费用归属候选，档案维护只含姓名与收款账户；成本中心目录与员工可选关系统一由外部系统按员工提供，本系统只声明只读契约，外部编码为键、名称随申请方案快照。上两段中「收款账户与费用归属候选改由员工档案提供」的费用归属部分由本段取代，收款账户仍归档案；费用申请的必填、户名一致与快照规则不变。

2026-11-19 建档自动开通即绑定流程身份：按 [REV-ORG-07](../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)，[UC-11-01](modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md) 步骤 3 在开通同工号账号的同一事务内绑定该员工的流程身份，原「另办绑定」步骤与 V8 口径同步修订；[UC-12-02](modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md) 流程 G 增绑定步骤与 V12，流程 E 收窄为手工开通与存量账号。存量账号不回溯补绑，仍按流程 E 处理；上段中「流程身份绑定仍在流程 E 由管理员单独执行」的口径由本段取代，原文保留供追溯。

只维护任务入口，不复制业务待决问题的完整正文。

- [ ] 备用金预算、引用时点及变体：[UC-01-01 §8](modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#8-异常todo)。本人办理要求已确认，见[费用申请公共规则](cross-cutting/expense-application-policy.md#已确认规则)。
- [ ] 消费修改/作废与明细保存的并发处理：[UC-02-01 §8](modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md#8-异常todo)。OCR、二维码识别及外部平台订单导入均移出本期，后续范围评审见 [REV-EXP-25](../doc/decisions/2026-11-15-expense-entry-review.md)。
- [ ] 限额来源、后续报销及更正等：[UC-02-02 §8](modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#8-异常todo)。
- [ ] 资金执行未决事项：[module-13 待评审入口](modules/module-13-fund-execution/README.md#待评审)。
- [ ] 票据扩展形态及校验事项：[UC-16-01 §8](modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md#8-异常todo)；作废/红冲及多主体范围同见该节。本期收票采用 OCR、保留被拒记录供修正重验，见 [REV-EXP-29](../doc/decisions/2026-11-15-evidence-reception-review.md)。
- [ ] 跨模块冲突逐项确认：[费用申请与报销评审台账](reviews/expense-flow.md)。其余移植阶段进度见 [spec 总索引](README.md#八移植状态)。

## 历史证据待核实

- [ ] “双落点查重”只在票据模块原移植说明出现，未找到本工程明确的两处落点及独立确认依据。原文保留在[来源 07](../doc/history/2026-11-14-migration.md#source-07)，不据此新增校验或门禁。
- [ ] 资金模块原说明称旧差异容差、差异处理、认领复核池和收付方向性口径“不再沿用”。保留[来源 06](../doc/history/2026-11-14-migration.md#source-06)；现行行为仍以用例为准，尤其不据这句话提前裁决台账第 11 项的补付恢复范围。
- [ ] 原票据说明中的“2026-11-05 口径”及其他仅见于旧库备注的日期、范围，不作为本工程确认日期；见[来源 08](../doc/history/2026-11-14-migration.md#source-08)。

后续如需把上述历史说法转成确定要求，先核实来源并讨论确认，再追加决策记录和更新用例。
