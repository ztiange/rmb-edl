# 02 · 组织与员工模块设计说明

> 状态：设计说明。模块对应 [module-11 组织与员工](../../../spec/modules/module-11-organization/README.md)，设计视图编号 02（两套编号的对应见 [00 应用架构说明 §2](../00-architecture/00-architecture.md)）。
>
> 图形：[02 组织与员工](uml/02-organization.svg) · [02a 员工生命周期](uml/02a-employee-lifecycle.svg) · [02i 引用集成](uml/02i-applicant-integration.svg)
> 源码：[02-organization.puml](uml/02-organization.puml) · [02a-employee-lifecycle.puml](uml/02a-employee-lifecycle.puml) · [02i-applicant-integration.puml](uml/02i-applicant-integration.puml)

## 1. 模块功能概述

### 1.1 模块定位

组织与员工维护员工档案，为报销业务提供申请人身份与收款账户，建档成功即联动开通登录账号，并登记离职事实。费用归属的目录与员工可选关系由外部成本中心系统提供，本模块只读。流程职责的配置与存储也归本模块：职责码由代码目录声明，管理员为每个职责指定一名员工，各流程按职责码读取唯一责任人（[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)）。恢复范围见 [REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)，建档联动开号见 [REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)，费用归属外部化见 [REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)；离职时由访问控制侧终止其登录账号（含同工号未绑定账号），见 [REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)。

本模块不建设组织树与汇报关系；节点责任人查询入口仍由各业务流程按[流程引擎公共衔接](../../../spec/cross-cutting/workflow-integration.md)提供，本模块只承担职责配置与存储。账号开通、凭证与授权判定归 [07 访问控制](../07-access-control/07-access-control.md)。

### 1.2 核心能力

| 能力 | 说明 | 结果 |
| --- | --- | --- |
| 员工建档 | 登记工号与姓名，工号查重 | 在职档案成立，工号与姓名定格；联动开通标识取工号的账号，一次性临时密码随建档响应返回 |
| 档案维护 | 修改姓名与收款账户 | 档案更新，已生效单据快照不变 |
| 收款账户 | 账号与户名同时保存，户名须等于姓名 | 供费用申请保存时复制为方案快照；允许后补 |
| 费用归属（只读） | 按员工向外部成本中心系统查询可选成本中心 | 供费用申请选择与提交门禁；本系统不维护目录与授权关系 |
| 职责目录（只读） | 职责码随版本由代码声明，当前为「财务审批」与「出纳」 | 界面只读，不开放运行期增删 |
| 职责指定 | 为一个职责指定一名员工，替换该职责既有指定 | 一个职责至多一名员工；同一员工可担任多个职责；即时影响之后的解析 |
| 离职登记 | 在职转离职，联动终止其登录账号 | 离职终态，档案只读，账号（绑定账号与同工号未绑定账号）进入终止终态且不可启用 |

### 1.3 核心语义

- **人员资料的家是档案**：姓名与收款账户由档案承载，不再向外部人员主数据实时查询；费用归属不属于人员资料，其来源见 [REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)。
- **建档即开通，开通即绑定，账号仍归访问控制**：档案成立与账号开通是两条不同事实，但由建档这一个动作联动产生；账号标识固定取工号（工号终身唯一，故一人一账号），开通后待首改，一次性临时密码只随建档响应返回一次，并在同一事务内把账号绑定该员工，无需管理员再执行绑定（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)）。开号动作由访问控制侧监听员工创建完成执行，本模块不依赖访问控制。
- **账号绑定员工后即可参与流程**：员工建档自动开通账号时由访问控制侧同一事务绑定，手工开通的账号由账号管理绑定，绑定不参与授权判定；组织模块声明 `WorkflowParticipantFromEmployee`，把员工投影为 `WorkflowParticipantRef` 供职责解析与任务待办使用（[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)）。
- **职责配置归本模块、查询归各流程**：职责码固定、指定员工可替换；流程负责声明节点需要哪个职责并提供查询接口，本模块不定义节点、顺序或审批级数（[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)）。
- **指定不赋权、不兜底**：被指定为审批人或出纳不自动获得业务动作通行权，授权仍由 RBAC 判定（[REV-ORG-01B](../../../doc/decisions/2026-11-15-role-duty-terminology.md)）；未指定或解析不到人时直接失败，不返回候选或默认责任人（WF-R3）。
- **档案变更不回写历史**：费用申请、收付安排与往来交易中的既有快照保持原值，档案后续修改不追溯。
- **权限点**：建档、维护与离职登记由 `organization:manageEmployee` 保护；职责指定由独立的 `duty:configureDuty` 保护，配置权限不等于任何业务办理权限。资源码取模块包名或职责能力包名，目录由代码声明、首启登记，界面只读（[REV-AC-08](../../../doc/decisions/2026-11-19-permission-catalog-readonly.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)）。

## 2. 领域结构

[![02 组织与员工 — 员工档案、收款账户与外部成本中心](uml/02-organization.svg)](uml/02-organization.svg)

### 2.1 结构关系

- 登录账号通过可选的 `Account.accountability` 引用员工主体：未绑定账号仍可登录，但不能作为流程参与者；每员工至多由一个账号代表，跨模块绑定由账号与员工集成包执行。 [REV-AC-12](../../../doc/decisions/2026-12-02-accountability-ref.md)
- 流程参与者不另建实体：组织模块以 `WorkflowParticipantFromEmployee` 把员工投影为 `WorkflowParticipantRef`，供职责解析与任务待办使用。
- 流程职责与职责指定为一对可选关系：职责码由目录声明，至多一名员工；员工与职责指定为一对多，同一员工可兼任多个职责。
- 职责指定不是授权事实：图内与账号、角色、授权无关联，流程参与者适配（指定员工 → 任务可识别的流程身份）在接口侧完成。
- 收款账户以属性分区表达，不另设值对象节点；允许暂缺。
- 成本中心目录与员工可选关系是外部系统的概念，图内只以契约与值类型出现，不画成内部实体。

### 2.2 结构约束

- 工号全局唯一且创建后不可修改；离职员工的工号不释放。
- 收款账号与收款户名同时存在或同时缺失；户名必须等于员工姓名。
- 成本中心编码是跨系统稳定标识（费用归属、预算占用与统计共用），名称只用于展示，不得作为键。
- 一个职责码至多一份当前指定；重复指定同一员工幂等；指定只影响之后的解析，不改派已在办任务。

## 3. 员工生命周期

[![02a 员工生命周期](uml/02a-employee-lifecycle.svg)](uml/02a-employee-lifecycle.svg)

- 建档只发生在不存在同工号档案且该工号未被既有登录账号占用时；已离职员工的工号不可复用。
- 建档与开号同次提交成败一致：开号失败则档案不成立，不留「有档案无账号」的中间态。
- 维护动作不改变员工状态与工号。
- 离职为终态，不支持复职，不引入注销；离职后档案只读。
- 离职时若存在绑定账号或同工号未绑定账号则终止（终态，不可启用），两者重合只计一次、已终止的跳过，无账号则跳过；账号终止失败与离职登记同成败（[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)）。

## 4. 与用例的映射

| 设计元素 | 用例与规则 |
| --- | --- |
| 员工、工号唯一、姓名必填、档案维护 | [UC-11-01](../../../spec/modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md) 主流程、V1–V4、V6 |
| 建档联动开通账号、同次成败 | UC-11-01 步骤 3、V7、V8；[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md) |
| 收款账户、允许后补 | UC-11-01 步骤 4、V3、V5；[REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md) |
| 外部成本中心契约、编码为键、只读回显 | UC-11-01 步骤 4–5、V5；[REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md) |
| 在职转离职、终止其登录账号、只读 | [UC-11-02](../../../spec/modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md) 主流程、V1–V3；[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md) |
| 账号—员工绑定与流程参与者引用 | UC-12-02 流程 G（建档自动绑定）、流程 E（手工与存量账号）；[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md) |
| 职责码目录、职责指定、唯一性与兼任 | [UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md) 主流程、V1–V3、V5；[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md) |
| 未指定时业务动作失败、不兜底 | UC-11-05 V4；WF-R3、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md) |

## 5. 与其他模块的接口

| 方向 | 对方 | 内容 |
| --- | --- | --- |
| 被依赖 | 费用申请 | 读取收款账户；费用归属经外部成本中心契约按员工查询（[REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)）；申请人引用经 [02i](uml/02i-applicant-integration.svg) 的契约与绑定适配 |
| 被依赖 | 费用申请 | 按「财务审批」职责读取审批人；未指定则提交失败，不保留无待办的待审批（[UC-11-05](../../../spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)、[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)） |
| 被依赖 | 资金执行（经应用编排） | 按「出纳」职责读取办理人标识，供待办理安排展示与后续办理声明（UC-11-05） |
| 被依赖 | 访问控制 | 提供员工创建完成与离职动作供联动开通并绑定该员工、终止其登录账号（绑定账号与同工号未绑定账号），并提供员工档案供手工绑定（UC-12-02 流程 E/G）；联动由访问控制侧承担，本模块不反向依赖访问控制 |
| 不依赖 | 消费与报销、往来结算、资金执行 | 这些模块只引用申请人或归属人的身份快照，不回读档案 |

## 6. 待评审

| 问题 | 现状 | 方向 |
| --- | --- | --- |
| 组织与汇报关系 | 不建设；成本中心不表达组织层级 | 若预算或审批矩阵需要组织维度，另行裁决 |
| 外部成本中心系统接入 | 只读契约，目录与员工可选关系均由外部提供 | 接入时确定调用方式、失败降级与缓存策略；本系统不建镜像 |
| 外部人员主数据接入 | 由本模块档案承载 | 接入时确定镜像或替换、同步冲突与快照衔接 |
| 重复自然人识别 | 仅按工号查重 | 证件号等识别方式未裁决 |
| 总览图覆盖 | 图 00 未含本模块 | 随总览评审确认是否补入 |
| 职责指定的移除与离职处理 | 本期只支持指定替换，未提供显式清除；离职员工能否被指定、既有指定是否随离职解除未裁决（UC-11-05 V6/V7） | 先确认移除入口与离职自动解除口径，再同步 spec、模型与测试 |
| 职责配置审计 | 本期只保存当前指定，不记录配置人与原值 | 审计留痕字段与查询入口待裁决 |
