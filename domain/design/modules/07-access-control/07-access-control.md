# 07 · 访问控制模块设计说明

> 状态：设计说明。模块对应 [module-12 访问控制](../../../spec/modules/module-12-access-control/README.md)，设计视图编号 07（两套编号的对应见 [00 应用架构说明 §2](../00-architecture/00-architecture.md)）。
>
> 图形：[07 访问控制](uml/07-access-control.svg) · [07a 登录账号生命周期](uml/07a-account-lifecycle.svg) · [07b 授权角色与授权生命周期](uml/07b-role-authorization-lifecycle.svg)  
> 源码：[07-access-control.puml](uml/07-access-control.puml) · [07a-account-lifecycle.puml](uml/07a-account-lifecycle.puml) · [07b-role-authorization-lifecycle.puml](uml/07b-role-authorization-lifecycle.puml)

## 1. 模块功能概述

### 1.1 模块定位

访问控制是支持模块，承载本地账号开通与凭证管理、RBAC 授权配置、登录认证与访问权限判定，为全部业务模块的受保护动作提供门禁。账号有两个开通入口：员工建档联动自动开通（标识取工号，一次性临时密码随建档响应返回，[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)）与管理员手工开通（[REV-AC-03](../../../doc/decisions/2026-11-15-local-account-provisioning.md)）。授权配置独立于员工主数据（[00-architecture §3](../00-architecture/00-architecture.md)）。

模型由四个核心概念构成：

| 概念 | 职责 |
| --- | --- |
| 登录账号 | 访问身份与凭证的宿主，状态为待首改 / 正常 / 停用 / 终止 |
| 授权角色 | 运行时定义的功能权限组合，启用 / 停用 |
| 资源与动作 | 被保护的应用功能，以（资源码＋动作码）定位 |
| 授权与角色分配 | 动作授予角色、角色分配账号的关系，授权可停用 / 撤销 |

### 1.2 核心能力

| 能力 | 说明 | 结果 |
| --- | --- | --- |
| 开通本地账号 | 员工建档联动自动开通（标识取工号），或管理员手工开通（非员工账号与异常补救） | 待首改、随机初始凭证，不自动分配角色；自动开通的一次性临时密码随建档响应返回一次 |
| 凭证管理 | 首改、自助改密（验旧）、管理员重置（不验旧） | 凭证按密码策略更新，重置回待首改 |
| 账号停用 / 启用 | 停用即时失效，启用恢复停用前状态 | 权限判定与登录即时生效 |
| 账号终止 | 仅由员工离职联动进入（绑定账号与同工号未绑定账号），终态不可恢复 | 终止后启用、重置、绑定一律拒绝（REV-AC-09、REV-ORG-06） |
| 授权配置 | 登记资源动作、建角色、授权、分配角色 | 配置即时生效于权限判定 |
| 登录认证 | 只验账号＋密码，按状态放行 | 正常放行；待首改入改密门禁；停用与终止拒绝 |
| 访问权限判定 | 四条件同时成立才放行 | 供全部业务模块动作门禁调用 |

### 1.3 核心语义

- **授权角色≠流程职责**：本模块角色是管理员运行时定义的功能权限组合；流程节点责任人由各流程及其公共查询约定表达，查询或改派不自动赋权（[UC-12-01 §1](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md)、[流程引擎公共衔接](../../../spec/cross-cutting/workflow-integration.md)）。
- **认证与授权分离**：登录只验「账号＋密码」事实；业务动作通行权由权限判定按配置裁决，待首改账号即使拥有角色或授权也只能改密（[UC-12-03 §7](../../../spec/modules/module-12-access-control/use-cases/UC-12-03-登录与身份认证.md)）。
- **密码策略横切**：凭证要求 P1–P7 的唯一家在 [密码策略](../../../spec/cross-cutting/password-policy.md)，本模块只投影执行。

## 2. 领域结构

[![07 访问控制 — 账号、角色、资源与授权](uml/07-access-control.svg)](uml/07-access-control.svg)

### 2.1 结构关系

概念、属性、唯一性约束、关联与多重性见图 07；UML 语法无法表达的约束见 §2.2。

视图取舍：

- 凭证是账号的值对象分区（密码校验材料），不建独立凭证实体；哈希算法与参数属实现层安全基线，不在需求层固定（密码策略 §2）；
- 访问权限判定是协作职责而非生命周期实体，依赖账号、角色、授权与动作四类事实；
- 会话 / 令牌归装配层，本模块不建模（UC-12-03 §7）；
- 员工档案不建主数据视图：本模块只在两处引用员工事实——监听员工创建完成自动开号、按离职动作终止其登录账号（绑定账号与同工号未绑定账号）（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)、[REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)）；账号持有可选的 `AccountabilityRef`，集成包可将员工绑定为账号主体，每员工至多一个代表账号（[REV-AC-12](../../../doc/decisions/2026-12-02-accountability-ref.md)），流程参与者由组织模块的 `WorkflowParticipantFromEmployee` 投影为 `WorkflowParticipantRef`（[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)）；员工建档自动开号的同一事务内完成绑定，手工开通与存量账号仍由账号管理显式绑定（[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)）。

### 2.2 不变式

仅列 UML 语法无法表达的约束；码唯一、停用不释放标识、动作码不可变、启用恢复停用前状态已由图 07 属性约束与图 07a 守卫表达，不在此转写。判定与配置规则以 [UC-12-01 §7](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md) 为权威。

1. **判定四条件与待首改门禁**：账号正常 ∧ 角色启用 ∧ 授权启用 ∧（资源码＋动作码）匹配，同时成立才放行；待首改账号只允许改密，任一停用即时拒绝（UC-12-01 §7、[REV-AC-01](../../../doc/decisions/2026-11-15-account-state-integrity.md)）。
2. **授权与分配幂等**：同一（角色，动作）授权、同一（账号，角色）分配重复操作不产生第二条记录；图 07 多重性不表达成对唯一（UC-12-01 §7）。
3. **配置即时生效**：权限判定使用最新配置，不保存判定快照；停用角色使其全部授权即时失效，启用后恢复（UC-12-01 §7、V3）。
4. **账号—员工绑定成对唯一，建档自动绑定**：同一员工至多由一个账号代表，账号至多绑定一名员工；绑定与否不影响开通、登录与授权判定。员工建档自动开通的账号在同事务内完成绑定；该员工已由其他账号代表时跳过绑定，建档与开号照常成立（UC-12-02 流程 E/G、V8/V9/V12，[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)）。
5. **自动开通与建档同成败**：员工建档联动开通失败（含工号已被既有账号占用）时，账号与员工档案都不成立，不存在「有档案无账号」或「有账号无档案」的中间态（UC-11-01 V7、UC-12-02 V11，REV-ORG-04）。该约束跨组织与访问控制两个视图，图 07a 表达不了，故列于此。
6. **离职终止覆盖自动开通账号**：离职除了终止绑定该员工的账号，还要终止标识等于其工号且未绑定其他员工的账号；同工号账号已绑定其他员工时不终止（归属以绑定为准），已终止的幂等跳过，两者重合只计一次（UC-11-02 步骤 2、V2，REV-ORG-06）。该判定同时用到账号标识与绑定关系，图 07a 的单账号视图表达不了，故列于此。

### 2.3 状态机视图

[![07a 登录账号生命周期](uml/07a-account-lifecycle.svg)](uml/07a-account-lifecycle.svg) [![07b 授权角色与授权生命周期](uml/07b-role-authorization-lifecycle.svg)](uml/07b-role-authorization-lifecycle.svg)

状态主体分别是登录账号（图 07a）与授权角色、授权（图 07b），迁移、守卫、验旧口径与留痕 / 删除结果见图。图外补充：

- 停用即时失效（P7）同时作用于登录与权限判定，不等会话过期；会话本身归装配层；
- 停用可逆、终止不可逆：停用由管理员发起、启用恢复停用前状态；终止只能由员工离职联动进入，是终态，不设管理入口（[REV-AC-09](../../../doc/decisions/2026-11-19-resigned-account-terminated.md)）；
- 角色与授权是两个独立状态主体：停用角色保留授权记录、判定拒绝，与停用授权（保留记录）、撤销授权（删除记录）是不同动作，结果不可互相替代。

## 3. 对外接口

> 接口是用例动作的边界投影，规则以用例为权威；输入列业务事实，签名与参数结构待 EDL 阶段落定。

### 3.1 服务接口

**授权配置（权限管理员）**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 登记资源与动作 | 权限管理员 | 资源码＋名称；动作码＋名称 | 码查重通过则登记；重复拒绝，不产生部分配置 | [UC-12-01 步骤 1–2](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md) |
| 创建角色 | 权限管理员 | 角色码＋名称 | 角色启用 | UC-12-01 步骤 3 |
| 授予 / 停用 / 撤销授权 | 权限管理员 | 角色、动作 | 授予幂等；停用保留记录判定拒绝；撤销删除记录 | UC-12-01 步骤 4、V1/V2 |
| 分配 / 移除角色 | 权限管理员 | 账号、角色 | 分配幂等；移除删除记录 | UC-12-01 步骤 5、V2 |
| 停用 / 启用角色 | 权限管理员 | 角色 | 全部授权即时失效 / 恢复 | UC-12-01 V3 |
| 修改动作名称 | 权限管理员 | 动作、新名称 | 即时生效，动作码与既有授权不变 | UC-12-01 V5 |

**账号与凭证（账号管理员 / 员工）**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 自动开通账号 | 系统（员工建档联动） | 员工工号 | 待首改、随机初始凭证；标识取工号，一次性临时密码随建档响应返回；工号已被账号占用则拒绝并回滚建档 | [UC-12-02 流程 G](../../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)、V11；[UC-11-01 步骤 3](../../../spec/modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)、V7 |
| 手工开通账号 | 账号管理员 | 账号标识 | 待首改、随机初始凭证，不返回初始密码；同标识（含停用）拒绝 | [UC-12-02 流程 D](../../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)、V7 |
| 重置临时密码 | 账号管理员 | 账号 | 不验旧，更新凭证回待首改；停用账号须先启用 | UC-12-02 流程 B、V3 |
| 首改 / 自助改密 | 员工本人 | 旧密码、新密码 | 验旧＋强度通过则更新；首改转正常 | UC-12-02 流程 A、V1/V2/V5 |
| 停用 / 启用账号 | 账号管理员 | 账号 | 即时失效 / 恢复停用前状态；终止账号拒绝启用 | UC-12-02 流程 C、V4、V10 |
| 终止账号 | 系统（员工离职联动） | 员工、其登录账号 | 绑定账号与同工号未绑定账号进入终态（已绑定其他员工的同工号账号不在此列），登录与权限判定即时拒绝，不可启用 | [UC-11-02 主流程](../../../spec/modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md)、[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)、UC-12-02 流程 F、V6 |
| 绑定员工 | 账号管理员（手工与存量账号） | 账号、员工 | 建立账号—员工绑定；员工已由其他账号代表或账号已绑定则拒绝；建档自动开通的账号已在流程 G 绑定，不走本动作 | [UC-12-02 流程 E](../../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)、V8/V9、[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md) |

**认证与判定**

| 接口 | 调用方 | 输入（业务事实） | 结果 | 用例锚点 |
| --- | --- | --- | --- | --- |
| 登录认证 | 员工 | 账号标识＋密码 | 正常放行；待首改入改密门禁；停用、终止或凭证不符拒绝 | [UC-12-03 步骤 1–3](../../../spec/modules/module-12-access-control/use-cases/UC-12-03-登录与身份认证.md)、V1–V3 |
| 访问权限判定 | 全部业务模块 | 账号、资源码＋动作码 | 四条件同时成立才放行 | [UC-12-01 步骤 6、§7](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md) |

### 3.2 接口语义

- **密码策略投影**：不明文存储（P1）、强度 8–64 位字母＋数字（P2）、初始随机（P3）、不直接交付（P4）、首改强制（P5）、自助验旧（P6）、停用即时失效（P7），正文见 [密码策略](../../../spec/cross-cutting/password-policy.md)。
- **两个开通入口**：建档联动开通的标识固定取工号，一次性临时密码只在建档响应中出现一次、明文不落库不写日志；手工开通的标识不强制等于工号且不返回初始密码（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、REV-AC-03）。两条路径拒绝时都不覆盖或复用既有账号（UC-12-02 V7/V11）。
- **动作维护边界**：本期不提供删除动作（[REV-AC-05](../../../doc/decisions/2026-11-15-delete-action-scope.md)）；不允许改动作码，确需新码时新建动作并显式迁移授权（[REV-AC-06](../../../doc/decisions/2026-11-15-action-name-and-code.md)）。
- **离职终止范围**：离职联动终止的不只是绑定账号——按工号自动开通、尚未绑定其他员工的账号同样终止，避免自动开通后弃用绑定环节时留下可登录的孤儿账号；已绑定其他员工的同工号账号归属以绑定为准，不随本次离职终止（[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)）。
- **开通不自动赋权**：角色分配另按 UC-12-01 办理，开通、重置、首改均不改变授权配置。

### 3.3 调用方责任

各业务模块在受保护动作执行前调用权限判定，门禁点清单待评审（UC-12-01 §8）；流程责任人查询可使用 RBAC 角色成员或额外配置，查询与改派不自动改变授权配置（[流程引擎公共衔接](../../../spec/cross-cutting/workflow-integration.md)）。会话 / 令牌管理与临时密码线下分发渠道归装配层（密码策略 §2、UC-12-03 §7）。

### 3.4 依赖外部的接口

授权判定独立于员工主数据：账号与授权配置不依赖员工档案；本模块对组织模块的依赖只有三处——建档联动开通、离职联动终止（绑定账号与同工号未绑定账号）与可选的账号—员工绑定（REV-ORG-04、REV-ORG-06、REV-ORG-03、REV-AC-11），均不构成授权前提。外部身份接入（IdP / SSO）为后续范围，本期不依赖（UC-12-02 §8）。

### 3.5 消息接口

账号停用、授权变更等消息接口后续补充，当前不定义。

## 4. 扩展

1. **新受保护动作**：登记资源＋动作并授予角色即可接入判定，判定逻辑不随动作增加而修改；动作码更换须新建动作并显式迁移授权，不自动迁移（REV-AC-06）。
2. **外部身份接入**：IdP / SSO 及其与本地账号的衔接留待后续评审，本期不预设接入分支（UC-12-02 §8）。

## 5. 需求追溯

视图级追溯与场景走查见 [uml/README.md](../../uml/README.md)；本节只列本说明关键设计点的直接依据。

| 设计点 | 需求依据 |
| --- | --- |
| 判定四条件、码唯一与配置即时生效 | [UC-12-01 §7](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md)、[REV-AC-01](../../../doc/decisions/2026-11-15-account-state-integrity.md) |
| 两个开通入口、标识查重与状态迁移 | [UC-12-02 §4–§7](../../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)、[REV-AC-03](../../../doc/decisions/2026-11-15-local-account-provisioning.md) |
| 建档联动开通、一次性临时密码与同成败 | [UC-11-01 §5–§7](../../../spec/modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md)、[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md) |
| 离职终止覆盖绑定账号与同工号未绑定账号 | [UC-11-02 步骤 2、§7](../../../spec/modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md)、[REV-ORG-06](../../../doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md) |
| 凭证要求 P1–P7 | [密码策略](../../../spec/cross-cutting/password-policy.md) |
| 认证口径、待首改门禁与停用 / 终止即时失效 | [UC-12-03 §7](../../../spec/modules/module-12-access-control/use-cases/UC-12-03-登录与身份认证.md) |
| 动作维护边界（删除延期、改名不改码） | [REV-AC-05](../../../doc/decisions/2026-11-15-delete-action-scope.md)、[REV-AC-06](../../../doc/decisions/2026-11-15-action-name-and-code.md) |
| 授权角色与流程职责分离 | [UC-12-01 §1](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md)、[REV-ORG-01D](../../../doc/decisions/2026-11-15-workflow-owned-assignee-query.md) |
| 账号—员工绑定（Account.accountability、绑定查重、建档自动绑定） | [UC-12-02 流程 E/G、V8/V9/V12](../../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)、[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md) |

## 6. 待裁决

本模块无独立的设计级待裁决事项。用例与策略级待评审事项不在此重复：连续失败锁定（UC-12-03 V4）、密码有效期、历史密码与更高强度见 [密码策略 §4](../../../spec/cross-cutting/password-policy.md)；删除角色 / 资源前置检查、授权迁移步骤、门禁点清单与管理员职责分离见 [UC-12-01 §8](../../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md)；外部身份接入与员工联动见 [UC-12-02 §8](../../../spec/modules/module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)。
