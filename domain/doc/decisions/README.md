# 决策日志

记录已经确认的决定及其依据。现行业务要求仍由 `spec/` 用例维护；日志保留当时的结论，不随需求正文改写。

## 维护规则

1. 已落定的记录文件只读；新增决定、替代或勘误均新增文件，不覆盖或删除旧文件。索引文件 `README.md` 可以更新。
2. 每条记录包含稳定编号、记录日期、原裁决日期（未知则明确未知）、问题背景、确认依据、结论、影响范围及已知替代关系。没有依据的信息不补造。
3. 变更政策时，在新记录中链接被取代的记录，并明确取代范围；旧记录的正文和状态不回写。勘误同样以新记录指向错误位置。
4. 现行用例引用适用的决策编号；日志中的用例链接只是追溯入口，不是对该文件未来内容的不可变证明。需要固定证据时另存带来源的原文快照。
5. 历史导入须区分原裁决日期与整理日期，保留来源和原有不确定性；移植备注不自动升级为已确认决定。初次导入采用原编号，后续实质修订使用新编号。
6. 新记录命名为 `YYYY-MM-DD-主题.md`；同日多条使用不同主题或序号。发布前可校对，完成本轮整理后按只追加规则维护。

这是仓库协作约定，不是操作系统写保护或防篡改存储。Git 保留已提交版本；提交仍须用户明确要求。`doc/history/` 中已封存的快照同样不改写。

## 记录索引

| 记录 | 来源与范围 |
|---|---|
| [既有裁决导入](2026-11-14-import.md) | 原术语表的 22 条记录，保留 N1/N3/C1/R1–R4、UC2-T1–T12、UC2-N1/N2、UC1-N1；原记录见[快照](../history/2026-11-14-migration.md#glossary) |
| [DOC-20261114-01：需求与历史分离](2026-11-14-document-history.md) | 本轮确认的文档分工和只追加维护规则 |
| [REV-EXP-07：消费登记与放款声明术语](2026-11-14-expense-terminology.md) | 统一两个用例的登记、声明与确认结果措辞，保留既有业务要求 |
| [CUR-20261114-01：全局币种政策](2026-11-14-currency-policy.md) | 集中既有币种约束，确认异币流水不得导入；混合文件的批次处理由 [REV-EXP-30](2026-11-15-fund-execution-review.md) 关闭 |
| [UC1-S1：拆分费用申请用例](2026-11-14-expense-use-case-split.md) | UC-01-01 备用金申请、UC-01-02 直报事由登记；统一单据概念及未决事项保留 |
| [REV-EXP-08A：等待及重试保留预算](2026-11-14-budget-waiting.md) | 放款等待与失败后重试保留占用；终止处理及术语表调整仍待讨论 |
| [REV-EXP-08B：预算术语精简](2026-11-14-budget-definitions.md) | 预算与冻结只定义概念，生命周期改为用例引用；终止处理仍待评审 |
| [REV-EXP-09：备用金报销关联资格](2026-11-14-advance-reference-eligibility.md) | 放款确认后方可创建关联报销草稿，创建时校验 |
| [REV-EXP-10：独立发起匹配](2026-11-14-independent-matching.md) | 从已办理待确认列表发起，取消导入完成自动触发；未成立可重试 |
| [REV-EXP-10A：待匹配资金安排](2026-11-14-pending-match-arrangement.md) | 明确列表对象，放款、补付与退款声明步骤引用统一列表规则 |
| [REV-EXP-11：双方向净额匹配](2026-11-14-directional-net-matching.md) | 按净额匹配原安排，支持补付与退款后的放款恢复；反向流水人工确认及自动仅同方向的部分由 [REV-EXP-30](2026-11-15-fund-execution-review.md) 替代 |
| [REV-EXP-12：票据主体校验](2026-11-14-invoice-buyer-validation.md) | 名称与税号分别比对公司登记资料；收票统一规则，报销提交引用 |
| [REV-EXP-13：费用申请仅本人办理](2026-11-14-self-service-application.md) | 备用金申请与直报事由登记均不支持代填、代提交；统一拒绝结果 |
| [DOC-20261114-02：模块 README 综述与导航](2026-11-14-module-readme-navigation.md) | 六个模块入口精简，独有规则与待决事项迁入正文，评审 14 收尾 |
| [REV-EXP-15：备用金独立结清退款](2026-11-14-independent-advance-settlement.md) | 尚未提交任何报销单也可结清，退款独立关联原备用金申请 |
| [REV-EXP-15A：备用金结清方向](2026-11-14-advance-settlement-directions.md) | 统一退款、认账后差额补付与平账，保留各自触发时机 |
| [REV-EXP-15B：备用金结清文件更名](2026-11-14-advance-settlement-filename.md) | 文件名与用例名称统一，提供旧裁决引用的现行路径 |
| [REV-EXP-15C：备用金用例名称统一](2026-11-14-advance-use-case-names.md) | 备用金申请与备用金结清的名称、文件路径及现行引用统一 |
| [REV-EXP-16：解除匹配边界](2026-11-14-match-revocation-boundary.md) | 收付事实登记前可按权限解除，登记后禁止直接解除 |
| [REV-EXP-17：银行失败与退汇延期](2026-11-14-bank-return-deferred.md) | 特殊记录的导入、匹配与恢复处理本期暂不考虑，保留后续待办 |
| [REV-EXP-18：终止放款待定分支](2026-11-14-loan-termination-pending.md) | UC-01-01 新增 V11 待定分支，终止职责、条件与预算释放仍待裁决 |
| [REV-EXP-19：备用金收款账户必填](2026-11-15-advance-receiving-account-required.md) | 收款账号和户名为备用金申请必填；缺失时不保存、不提交 |
| [REV-ORG-01：员工主数据按客户适配](2026-11-15-employee-reference-scope.md) | 原 module-11 能力归属已由 [REV-ORG-01D](2026-11-15-workflow-owned-assignee-query.md) 替代；员工管理及 R1/R2/R4 适用范围随 ORG-03 延期，不作为本期 RBAC 前置 |
| [REV-ORG-01A：按申请人上下文查询流程节点责任人](2026-11-15-workflow-responsibility-query.md) | 唯一责任人、配置异常与任务系统改派边界保留；上下文由 REV-ORG-01C 扩展，能力归属由 [REV-ORG-01D](2026-11-15-workflow-owned-assignee-query.md) 调整为各流程提供接口 |
| [REV-ORG-01B：授权角色、流程职责与节点责任人](2026-11-15-role-duty-terminology.md) | 区分功能授权、节点职责和具体办理人员，统一人员与职责查询的术语 |
| [REV-ORG-01C：聚焦流程、节点与上下文查询](2026-11-15-process-responsibility-scope.md) | 建立流程与责任人索引，ORG-02 移出本轮范围，上下文不限于申请人 |
| [REV-ORG-01D：module-11 退出本期，查询归各流程](2026-11-15-workflow-owned-assignee-query.md) | 保留 RBAC，各流程查询责任人，规则迁入流程引擎公共衔接说明；员工与账号联动延期；当时待决的账号开通已由 [REV-AC-03](2026-11-15-local-account-provisioning.md) 确认 |
| [REV-AC-01：账号状态与权限判定一致性](2026-11-15-account-state-integrity.md) | 待首改只能改密、启用恢复停用前状态继续适用；其中员工可用性及离职启用限制已按 [REV-ORG-01D](2026-11-15-workflow-owned-assignee-query.md) 延期，不作为本期启用前提 |
| [REV-AC-03：管理员独立开通本地账号](2026-11-15-local-account-provisioning.md) | 账号标识不强制等于工号；开通归 UC-12-02，沿用凭证与授权规则，外部身份接入延期 |
| [REV-AC-05：删除动作延期](2026-11-15-delete-action-scope.md) | 本期不删除动作；保留停用授权、撤销授权和移除角色分配，后续再确认删除入口与审计留痕 |
| [REV-AC-06：动作名称可改、动作码不可变](2026-11-15-action-name-and-code.md) | 允许修改名称；动作码创建后不可变，确需新码时新建动作并显式迁移授权 |
| [REV-EXP-20：费用申请单、方案与流程处理记录](2026-11-15-expense-application-proposal.md) | 统一申请单与多方案；提交后冻结，驳回修订保留旧方案；每方案至多一个流程实例 |
| [REV-EXP-21：借款时点与直报开户](2026-11-15-advance-loan-at-disbursement.md) | 放款确认后成立借款；直报生效时开户，报销单引用直报申请 |
| [REV-EXP-22：申请形式子类承载类别状态机](2026-11-15-form-owned-state-machines.md) | 备用金与直报状态机分别落在两个具体形式子类；申请单与方案不再运行并集状态机 |
| [REV-EXP-23：审批流程归备用金形式](2026-11-15-approval-record-on-advance-form.md) | 每份备用金形式至多一个审批流程；直报无处理记录；方案通过单一逻辑 `form()` 读取形式 |
| [REV-EXP-24：申请形式多态承接类别行为](2026-11-15-form-polymorphic-behavior.md) | 申请单只保存共同事实；共同形式行为经 `ApplicationForm` 多态承接，类别专属事实与操作归具体形式；备用金形式为申请状态唯一权威，借款只留资金事实，首次放款与直报开户来源归申请单；收紧 REV-EXP-22 第 4、6 点；经济结清时间字段由 REV-EXP-31 收敛 |
| [REV-EXP-25：消费登记修改、作废与本期录入范围](2026-11-15-expense-entry-review.md) | 修改保留消费身份，作废留痕且不可再征召；占用时拒绝修改或作废；本期仅手工录入，OCR、二维码识别及外部平台订单导入移出本期；共用码表归公共规则 |
| [REV-EXP-26：直报申请与报销单一一对应](2026-11-15-direct-reimbursement-cardinality.md) | 一份直报申请至多关联一张报销单，多笔消费走同单多明细；报销使用申请生效时已开账户，不另开户；草稿作废后的重建资格待裁决 |
| [REV-EXP-27：补付未完成属于正常等待](2026-11-15-payment-waiting.md) | 提交门禁失败与补付等待分开；等待期间保留认账与欠款，不登记补付或结清；银行失败与退汇继续延期 |
| [REV-EXP-28：直报收款账户归费用申请](2026-11-15-direct-receiving-account.md) | 直报与备用金申请均保存收款账户快照，生效后定格；直报补付沿申请账户，不在报销单另建；替代 REV-EXP-19 排除直报账户的旧口径 |
| [REV-EXP-29：收票 OCR、修正重验与准入边界](2026-11-15-evidence-reception-review.md) | 本期采用 OCR；被拒记录留痕可修正重验但不入池；准入不等于认账；查重拒绝与命中留痕明确；仅准入 CNY 票据 |
| [REV-EXP-30：资金导入整批拒绝、不同方向匹配与解除权限](2026-11-15-fund-execution-review.md) | 一安排对多流水且可含不同方向，取消反向人工确认；导入按账户加流水号去重、异常整批拒绝；解除按应用动作权限 |
| [REV-EXP-31：往来结算账户与借款事实归属](2026-11-15-settlement-account-model.md) | 账户按借款或直报申请开立，余额由变动累计；借款保存经济结清时间，备用金形式只保留状态投影；结算不拥有报销单、安排或匹配事实 |
| [REV-EXP-32：分开表达往来变动与交易](2026-11-15-current-account-transaction.md) | 账户包含往来变动；变动记录金额，交易说明变动的业务依据 |
| [REV-EXP-33：具体交易归办理业务的模块](2026-11-15-current-account-transaction-ownership.md) | 往来结算通过自有的交易引用追溯具体交易，不引用其他业务模块的类型 |
| [REV-EXP-34：往来交易为独立抽象类](2026-11-15-abstract-current-account-transaction.md) | 往来变动关联抽象交易，具体交易由业务模块继承实现；往来结算视图移除借款类 |
| [REV-EXP-35：借款事实与费用授权交易落位](2026-11-17-expense-authorization-transactions.md) | 借款归费用授权并在往来交易视图展开；放款、退款、差额补付交易继承往来交易；01 保持申请结构 |
| [REV-EXP-36：四类往来交易及业务上下文](2026-11-17-transaction-contexts.md) | 发放、退款、企业补付归费用授权并关联申请；报销认账归报销并关联报销单；删除独立借款对象，结清时间落点待定；并入图 05；替代 REV-EXP-35 相应设计 |
| [REV-EXP-37：资金安排的业务来源与引用链](2026-11-17-fund-arrangement-source.md) | 资金安排归资金执行；备用金安排以申请为来源，直报补付以报销单为来源；交易同时引用安排与匹配；新增资金安排生命周期与跨模块引用集成视图 |
| [REV-EXP-37A：资金来源引用集成视图随资金执行组织](2026-11-17-fund-integration-view.md) | 以图 07c 表达资金来源引用契约及绑定，替代 REV-EXP-37 中的全局图 10 落位；业务结论不变 |
| [REV-EXP-38：交易引用契约取代抽象交易继承](2026-11-17-transaction-reference.md) | 往来结算以 `TransactionRef` 和四类绑定承接交易；替代 REV-EXP-34 及 REV-EXP-36 第 3 点的抽象继承设计 |
| [REV-EXP-39：UML 视图按模块组织静态结构与动态状态](2026-11-17-uml-view-organization.md) | 每模块一张静态概念图，动态状态机使用字母后缀；删除重复协作图；静态集成图合并安排已由 REV-EXP-40 替代 |
| [REV-EXP-40：引用集成视图使用独立 i 后缀](2026-11-17-uml-integration-view-suffix.md) | `ref-binding` 独立归入 `NNi` integration 视图；静态概念图与动态状态机不承载来源绑定 |
| [REV-EXP-41：恢复抽象往来交易与实体关联](2026-11-17-restore-abstract-transaction.md) | 往来变动直接关联抽象交易，四类具体交易恢复继承；删除交易引用契约及绑定，替代 REV-EXP-38 |
| [REV-EXP-42：重复关闭拒绝](2026-11-18-repeat-close-rejected.md) | 已关闭账户再次发起关闭拒绝、不幂等；关闭不可逆与被动关闭维持，关闭时点与前置条件仍归费用申请侧 |
| [REV-ORG-02：审批参与者经接口解析](2026-11-15-approval-actor-resolution.md) | 流程承载审批；参与者来源由接口决定，不决定审批级数或策略 |
| [REV-ORG-03：恢复本期员工管理](2026-11-19-restore-employee-management.md) | 恢复员工建档、档案维护与离职；收款账户与费用归属归档案；建档与账号开通分离；离职停用绑定账号且不因在途阻塞；部分替代 REV-ORG-01D。其中「离职停用绑定账号」已由 [REV-AC-09](2026-11-19-resigned-account-terminated.md) 改为「终止」。其中「建档与账号开通分离」已由 [REV-ORG-04](2026-11-19-auto-provision-account-on-onboarding.md) 收窄为「手工开通与建档分离」 |
| [REV-AC-08：权限点目录代码声明、界面只读](2026-11-19-permission-catalog-readonly.md) | 资源与动作随版本发布并由首启初始化登记，管理员只建角色、授权、分配；收窄 REV-AC-06 的运行期改名入口 |
| [REV-AC-09：离职员工账号终止为终态](2026-11-19-resigned-account-terminated.md) | 账号增「终止」终态，只能由员工离职联动进入，不可启用、不可重置、不可绑定；停用仍可启用；部分替代 REV-ORG-03 的离职联动口径 |
| [REV-ORG-04：员工建档自动开通账号](2026-11-19-auto-provision-account-on-onboarding.md) | 建档即由系统开通账号（标识=工号、状态待首改），临时密码一次性返回；流程身份仍手动绑定；开号失败与建档同成败；手工开通保留；部分替代 REV-ORG-03 第 2、6 点、收窄 REV-AC-03 |
| [REV-ORG-05：成本中心与员工可选归属由外部系统提供](2026-11-19-cost-center-external-catalog.md) | 目录与员工可选关系统一由外部成本中心系统提供，本系统只读；编码为键、名称作展示并随申请方案快照；部分替代 REV-ORG-03 的「费用归属候选归档案」 |
| [REV-ORG-06：离职终止未绑定的自动开通账号](2026-11-19-resign-terminates-auto-provisioned-account.md) | 离职除终止绑定账号外，同时终止「标识等于工号且未绑定其他员工」的账号；绑定优先、幂等、终态不变；补充 REV-ORG-04 结论 6 的离职联动口径 |
| [REV-ORG-07：建档自动开通即绑定流程身份](2026-11-19-onboarding-auto-bind-workflow-identity.md) | 自动开通的同工号账号在同一事务内绑定该员工的流程身份；该员工已由其他账号代表时跳过绑定、建档照常；手工渠道与存量不自动绑定；修订 REV-ORG-04 的「流程身份仍手动绑定」 |
| [REV-ORG-08：流程职责配置归统一能力](2026-11-20-process-duty-configuration.md) | 职责码由代码声明，一个职责至多指定一名员工且允许兼任；配置权限独立 `duty:configureDuty`；指定不赋权、解析失败不兜底；新增 UC-11-05，取代 REV-ORG-01D 中「各流程自建职责配置」的实现方式 |
| [REV-EXP-43：银行流水导入格式与字段口径](2026-11-20-bank-statement-import-format.md) | 单 sheet Excel（抬头区＋表头＋数据行）；必填交易日期、流水号、借/贷金额之一、对方户名、记录状态；借＝企业付款、贷＝企业收款；抬头账号须与已登记公司账户一致，否 则拒绝文件不入库 |
| [REV-EXP-44：收票归入报销与填报材料准备衔接](2026-11-21-reimbursement-material-preparation.md) | 部分替代 UC2-T1 的需求组织与入口安排 |
| [REV-EXP-45：直报整单填报与一次提交](2026-11-21-direct-report-unified-submission.md) | 直报不再单独办理事由登记，新建 UC-02-03 承载整单填写与一次提交；申请生效、开户与报销单提交同成败；提交前及驳回后可随整单修改事由、归属与收款资料 |
| [REV-EXP-46：直报填报草稿的并存、作废与录入边界](2026-11-21-direct-draft-concurrency-and-entry-scope.md) | 允许同一员工并存多份直报草稿；作废后不在原申请上重建；不暂存未保存输入；收款账户只读；权限点归 `reimbursement:fileDirect`；本期一票一行、单张收票 |
| [REV-EXP-47：报销审批由本系统流程承载](2026-11-21-reimbursement-approval-internal.md) | 报销单提交即启动单节点审批流程，按「财务审批」职责解析审批人；整单批准/驳回、意见必填；办理需 `reimbursement:approveFiling`；替代外置审批口径 |
| [REV-EXP-48：流水导入的币种与解析失败口径](2026-11-23-statement-import-currency-and-parse-failure.md) | 保持仅人民币与整批拒绝；文件不带币种列、按 CNY 解析，模型拒绝非 CNY 行；解析失败按前置条件拒绝、不建批次；补充 CUR-20261114-01、关闭 REV-EXP-43 的 V2 待评审 |
| [REV-EXP-49：外部预算与报销限额接口口径](2026-11-23-external-budget-and-limit-interface.md) | 报销限额来自外部费控系统、与预算桩同接口形态；预算桩消耗只登记事实不扣余额；本期不实现失败注入；限额数据口径与超标处置仍待确认 |
| [REV-EXP-50：解除资金匹配默认由出纳角色持有](2026-11-23-release-match-default-role.md) | `fundexecution:releaseMatch` 默认授给「出纳」角色，角色分配仍归访问控制可调整；补充 REV-EXP-30 第 6 点 |
| [REV-EXP-51：消费登记归属报销单](2026-11-30-expense-entry-belongs-to-order.md) | 取代 UC2-T1「先记后组单」；消费随登记归属报销单，报销明细保留并与消费同单，票据仍为企业凭证池 |
| [REV-EXP-52：消费凭证先选入报销单再配对](2026-11-30-reimbursement-evidence-selection.md) | 凭证选入即由本单独占，解除配对仍留本单，移出或整单作废才释放；提交要求已选凭证全部、恰好配对；部分替代 REV-EXP-51 的独占建立时点与行级关系 |
| [OPS-DEVDB-01：开发库按新凭证关系重建](2026-11-30-devdb-evidence-schema-reset.md) | 仅授权清理并重建默认开发库；不迁移旧 `LINEINVOICE`，不改变生产或其他环境的迁移要求 |
| [REV-EXP-53：任务驱动待办统一建模为 task-entity](2026-12-01-task-driven-task-entity.md) | 四类待办统一落 `TSKTask`；出纳侧按「出纳」职责归属、未指定即失败；取代评审 14 的移除与 plan「待办只是投影」的说法 |
| [REV-EXP-54：放款以执行确认成立，流水匹配降为核对](2026-12-01-payment-on-execution-confirmation.md) | 付款类收付（放款、补付）在登记「已办理」后成立，不再等「已匹配」；收款（退款）仍以到账匹配确认；UC-13-02 更名「流水核对」；解除边界按用途区分 |
| [REV-EXP-55：放款后自动预建报销草稿与活动报销单唯一](2026-12-01-auto-reimbursement-draft-and-single-active-order.md) | 备用金放款后系统预建首张报销草稿，后续张员工新建；同一申请至多一张活动报销单，结清或作废后可再建；直报放宽为串行多张（作废可重建、结清可补报）；结清时自动作废空白草稿；部分替代 UC2-N1、REV-EXP-26、REV-EXP-46 |
| [REV-EXP-56：备用金退款待办归借款员工本人](2026-12-01-advance-refund-task.md) | 余额大于零的退款安排成立即建 `AdvanceRefundTask`（挂申请单），归借款员工本人、声明「已办理」即结束；待办理待办只覆盖付款方向；补充 REV-EXP-53 四类待办为五类 |
| [TECH-20261204-01：资金安排统一派发办理待办](2026-12-04-fund-arrangement-refund-task.md) | 付款和退款办理待办统一由资金安排派发，替代 REV-EXP-56 的退款待办宿主设计 |
| [REV-EXP-57：流水导入以文件为输入，原件随批次留存](2026-12-03-statement-import-file-upload-and-archive.md) | 页面与助手两条通道都以文件为输入，助手只上传原件、服务端解析并回显；产生批次的导入按批次留存原件（文件名、哈希、抬头、导入人、时间），留存失败不阻断入库；补充 REV-EXP-43、保留 REV-EXP-48 |
| [REV-EXP-58：稳定申请、不可变提交轮次与模式对象](2026-12-03-simplified-application-proposal.md) | 同一申请可反复修订；每次成功提交冻结一轮材料，审批绑定该轮，报销引用最终批准轮次；删除申请形式抽象及轮次复制；备用金与直报生命周期分别归独立模式对象；部分替代 REV-EXP-20、22、23、24 的结构性设计 |
| [REV-AC-10：管理员是管理侧全权账号，生产同样首启引导](2026-12-02-admin-management-only-bootstrap.md) | 管理员持管理侧全部 5 个权限点、不持业务权限、不绑员工流程身份；账号与角色绑定改由 `AdminBootstrap` 在开发与生产同一段幂等引导，生产缺初始密码则拒绝启动 |
| [REV-AC-11：账号直接绑定员工，流程参与者统一为引用](2026-12-02-workflow-participant-ref.md) | `Account.employee` 直接绑定员工；组织模块把员工投影为 `WorkflowParticipantRef`，待办落 `TSKParticipantOwner`；替代 REV-AC-07 的技术形态，业务绑定约束不变 |
| [REV-AC-12：账号以可选引用绑定责任主体](2026-12-02-accountability-ref.md) | 账号保存 `AccountabilityRef`；员工是当前绑定来源，首启管理员可以无主体 |
| [TECH-20261203-01：待办改由状态迁移驱动的 Case 生成](2026-12-03-case-driven-tasks.md) | 待办仍统一落 `TSKTask`，项目实现由 `task-entity` 改为 Case；替代 REV-EXP-53 的实现形态，保留其业务结论 |
| [REV-EXP-59：收票批量导入（原子整批）](2026-12-09-invoice-batch-intake.md) | 工作区清单文件 → 试算 → 一次确认 → 整批原子入库／整批拒绝，批次留痕；重复行跳过不算失败；沿用现有发票记录列；经办本人执行；替代 REV-EXP-46 的批量延后部分 |
| [TECH-20261211-01：会话只读与确定性界面写边界](2026-12-11-agent-ui-write-boundary.md) | 会话默认零写工具、测试开关才注册；写只由员工在确定性界面完成；导航与预填不等于确认；后端写入门禁保留；2026-12-12 补录 |
| [REV-QUERY-01：助手查询的授权组合与本人角色可见性](2026-12-13-agent-query-authorization.md) | 跨员工查询 = management.read ∩ 对应 RBAC（多概念取交集）；员工凭 read 可查本人角色分配 |
| [REV-QUERY-02：「有哪些角色」默认披露全部已分配角色并标注状态](2026-12-13-role-assignment-disclosure.md) | 角色分配含停用并标注状态；有效角色、有效权限、流程职责、能否办理分别回答 |
| [TECH-20261213-01：助手泛化查询读侧采用 GraphQL（有条件）](2026-12-13-graphql-read-protocol.md) | 只读 GraphQL 查询层，spike 验证后生效，失败回退受控 JSON 协议；部分取代 plan.md D2 / plan-v2 D7，其余决策继续适用 |
| [REV-QUERY-03：泛化查询 P0 评审确认](2026-12-13-query-review-confirmation.md) | 矩阵与 UC-12-04 定稿；Q08 按员工去重、只计在职、停用角色单列；深度 ≤ 2；本人查询仅角色清单 |

原表存在已演进的口径。例如 [UC1-N1](2026-11-14-import.md#uc1-n1) 更新了 [UC2-N1](2026-11-14-import.md#uc2-n1) 的直报入口；UC2-T2、UC2-T12 明确取代了没有独立编号的早期口径。后续发现或确认的替代关系通过新增记录表达。

## 其他入口

- [术语与编号索引](../../spec/glossary.md#已裁决记录)
- [可更新的移植清单](../../spec/migration.md)
- [费用申请与报销评审台账](../../spec/reviews/expense-flow.md)：评审进度仍可更新；其中已有处理记录未全部转为独立决策日志，不能视为不可变证据。
- [组织与访问控制评审台账](../../spec/reviews/organization-access-control.md)：逐项记录员工引用、账号状态与权限判定的处理进度。
