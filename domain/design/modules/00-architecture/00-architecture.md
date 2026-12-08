# 00 · 应用架构说明

> 状态：应用级总览，不是业务模块设计书，不适用模块四类接口章节模板。模块职责与视图索引见 [uml/README.md](../../uml/README.md)，设计总体考虑见 [设计说明总纲](../../README.md)。
>
> 图形：[00 领域模块总览](uml/00-modules.svg) · 源码：[00-modules.puml](uml/00-modules.puml)
>
> 任务驱动的跨层机制与后续建模检查见 [产品级应用架构 §3.2–3.3](../../../../design/application-architecture.md#32-任务驱动架构2026-12-04-基线)：稳定宿主 → Case／流程 → 统一 Task 清单 → 独立详情与办理 → 任务驱动验收；本文第 3 节继续作为模块依赖权威。

## 1. 应用说明

本应用是员工公务费用报销系统，覆盖从费用授权、消费报销到资金收付的业务闭环，并以访问控制支撑全部受保护动作。业务按三段组织（[spec 总览 §5.1](../../../spec/README.md)）：

| 段 | 业务含义 | 业务结果 |
| --- | --- | --- |
| 计划（事前授权） | 费用申请：备用金走审批→放款→员工欠款成立；直报登记即用 | 备用金借款成立，或形成可引用的直报申请 |
| 执行（确认与结算） | 报销填报（含消费登记、收票或已有凭证选入、行级配对）→ 提交 → 审核 → 公司认账 → 多退少补收付 | 本张报销单结清；备用金经济结清为条件性关联结果 |
| 关账（法定收尾） | 科目映射、分录、ERP、凭证回写、法律关闭与归档 | 本期不展开设计，范围待裁决 |

两点边界（防误读，详见 spec 总览）：费用授权不只是计划，备用金放款在计划阶段已有资金后果；经济结清（执行段）不等于法律关闭（关账段）。

## 2. 模块全景

设计视图编号与 spec 模块编号是两套体系，对应关系如下；模块职责与边界理由的唯一正文在 [uml/README.md 阅读次序与模块职责](../../uml/README.md)：

| 设计视图 | 模块 | spec 对应 | 设计书 |
| --- | --- | --- | --- |
| 01 | 费用申请（费用授权） | [module-01](../../../spec/modules/module-01-expense-authorization/README.md) | [01 费用申请](../01-application/01-application.md) |
| 02 | 组织与员工 | [module-11](../../../spec/modules/module-11-organization/README.md) | [02 组织与员工](../02-organization/02-organization.md) |
| 03 | 消费凭证（票据归集与准入） | [module-02 / UC-16-01](../../../spec/modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md) | [03 消费凭证](../03-evidence/03-evidence.md) |
| 04 | 消费与报销 | [module-02](../../../spec/modules/module-02-reimbursement/README.md) | [04 消费与报销](../04-reimbursement/04-reimbursement.md) |
| 05 | 往来结算 | 无 spec 模块：纯模型能力，spec 仅指针引用（[spec 总览 §5.3](../../../spec/README.md)） | [05 往来结算](../05-current-account/05-current-account.md) |
| 06 | 资金执行 | [module-13](../../../spec/modules/module-13-fund-execution/README.md) | [06 资金执行](../06-fund-execution/06-fund-execution.md) |
| 07 | 访问控制（支持模块） | [module-12](../../../spec/modules/module-12-access-control/README.md) | [07 访问控制](../07-access-control/07-access-control.md) |

组织与员工恢复为业务模块（[REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)）：维护员工档案与收款账户，员工建档成功即联动开通登录账号（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)），登记离职并联动终止其登录账号（含同工号未绑定账号，[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)）；费用归属的目录与员工可选关系归外部成本中心系统，本应用只声明只读契约（[REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)）；不建组织树与汇报关系，责任人查询入口仍由各流程提供接口（[流程引擎公共衔接](../../../spec/cross-cutting/workflow-integration.md)），职责的配置与存储归本模块统一承担（[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)）。审批流程由本系统流程实例承载，参与者经接口解析（[REV-ORG-02](../../../doc/decisions/2026-11-15-approval-actor-resolution.md)），审批人按「财务审批」职责取。预算属外部权威，本应用只保存冻结引用。

## 3. 模块间依赖关系

[![00 领域模块总览 — 职责划分草案](uml/00-modules.svg)](uml/00-modules.svg)

依赖事实如下，均为已确认用例或裁决的投影；出现差异时以用例与裁决为准：

| 依赖方 | 被依赖方 | 依赖内容 | 依据 |
| --- | --- | --- | --- |
| 消费与报销 | 费用申请 | 引用申请资格与归属：备用金执行确认后方可关联报销草稿；直报申请至多关联一张报销单 | [REV-EXP-09](../../../doc/decisions/2026-11-14-advance-reference-eligibility.md)、[REV-EXP-26](../../../doc/decisions/2026-11-15-direct-reimbursement-cardinality.md) |
| 消费与报销 | 消费凭证 | 报销声明 `ConsumptionEvidenceRef`，只取金额、币种与开票日期；凭证先选入报销单并建立单级占用，再与本单明细配对。来源绑定由消费凭证模块适配，准入凭证实体不反向依赖报销 | [UC-02-02](../../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md)、[REV-EXP-52](../../../doc/decisions/2026-11-30-reimbursement-evidence-selection.md)、[04i](../04-reimbursement/uml/04i-evidence-integration.svg) |
| 费用申请 | 往来结算 | 开户与记账：执行确认后开户并登记发放交易，退款、企业补付同经账户服务 | [05 设计书 §3.1](../05-current-account/05-current-account.md)、[REV-EXP-21](../../../doc/decisions/2026-11-15-advance-loan-at-disbursement.md) |
| 消费与报销 | 往来结算 | 公司认账生效后登记认账交易，冲减往来余额 | [REV-EXP-36](../../../doc/decisions/2026-11-17-transaction-contexts.md) |
| 费用申请、消费与报销 | 资金执行 | 退款交易引用有效匹配；付款交易在「已办理」后创建，不以匹配为条件；退款登记门禁为「已办理＋匹配仍有效」 | [REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)、[UC-13-02](../../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-流水核对.md) |
| 费用申请、消费与报销 | 资金执行（引用契约） | 资金执行定义 `FundSourceRef`；备用金安排绑定费用申请单，直报补付安排绑定报销单 | [REV-EXP-37](../../../doc/decisions/2026-11-17-fund-arrangement-source.md)、图 06i |
| 全部业务模块 | 访问控制 | 受保护动作执行前经权限判定：账号正常、角色启用、授权启用 | [UC-12-01](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md)、[REV-AC-01](../../../doc/decisions/2026-11-15-account-state-integrity.md) |
| 费用申请 | 组织与员工 | 保存申请方案时取得收款账户；户名须与申请人一致；费用归属经本模块声明的外部成本中心只读契约按员工查询 | [REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)、[REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)、[REV-EXP-19](../../../doc/decisions/2026-11-15-advance-receiving-account-required.md)、[REV-EXP-28](../../../doc/decisions/2026-11-15-direct-receiving-account.md) |
| 费用申请 | 组织与员工（流程职责） | 提交备用金申请时按「财务审批」职责取审批人；未指定则提交整体失败，不保留无待办的待审批 | [UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)、[REV-ORG-02](../../../doc/decisions/2026-11-15-approval-actor-resolution.md) |
| 访问控制 | 组织与员工 | 员工建档联动开通账号（标识取工号，一次性临时密码随建档响应返回）；集成包将员工绑定到可选账号主体（Account.accountability）；授权判定不读绑定；员工离职联动终止其登录账号（绑定账号与同工号未绑定账号） | [REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)、[REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)、[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md) |

依赖方向规则：

- **跨边界经契约**：引用数据用引用契约（`ExpenseApplicationRef`、`ConsumptionEvidenceRef`、`FundSourceRef`），绑定由来源模块声明；调用能力用服务接口；新增来源只增加绑定，消费方不增加类型分支；
- **核心不反向依赖，集成层是粘合剂**：模块根包（实体、值对象、契约与自身状态机）不反向依赖其他业务模块；`*.integration` 包可依赖其他模块的契约与实体，跨模块绑定与适配归集成层；
- **交易归办理业务的模块**：具体交易由费用申请、报销创建，再以有符号金额调用往来结算记账；往来结算不反向依赖任何业务模块（[REV-EXP-33](../../../doc/decisions/2026-11-15-current-account-transaction-ownership.md)、[REV-EXP-41](../../../doc/decisions/2026-11-17-restore-abstract-transaction.md)）；
- **跨模块编排归应用层**：交易创建、记账与资金事实的一致性由应用编排协调，事务边界与失败恢复归调用方（[05 设计书 §3.3](../05-current-account/05-current-account.md)）；
- **访问控制授权判定独立于员工档案**：账号访问身份与 RBAC 配置不依赖员工档案，流程职责不混入授权角色；账号核心持有可选的 `AccountabilityRef`，员工绑定与建档联动由集成包承担（[REV-AC-12](../../../doc/decisions/2026-12-02-accountability-ref.md)）；建档联动开通与离职联动终止只改变账号成立与状态，不改变授权配置（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)、[REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)）。
- **职责配置与授权分离**：职责码与指定的员工归组织与员工（UC-11-05），业务动作通行仍由 RBAC 判定；流程按职责码取唯一责任人，未配置即失败，不兜底（WF-R3、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)）。
- **员工→账号联动由访问控制侧承担**：访问控制依赖组织与员工，监听员工创建完成与离职动作自动开号、终止；组织模块不反向依赖访问控制，联动失败按调用方事务整体回滚（[07 设计书 §2.2](../07-access-control/07-access-control.md)）。

## 4. 待评审

| 问题 | 现状 | 方向 |
| --- | --- | --- |
| 总览图覆盖不全 | 图 00 已表达五个业务模块及六条依赖（含费用申请、消费与报销引用资金执行，2026-11-18 用户确认）；访问控制及引用契约绑定仍未入图 | 访问控制是否入图及如何表达，随模块设计评审确认；本文第 3 节依赖表先以文字承载 |
| 关账段设计 | UC3 本期范围未确认，无对应模块视图 | 待 spec 裁决后再建模 |
