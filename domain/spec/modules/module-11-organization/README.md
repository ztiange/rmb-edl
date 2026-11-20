# module-11 组织与员工

## 一、模块定位

维护员工档案，为报销业务提供申请人身份与收款账户；建档时联动自动开通登录账号（标识=工号、临时密码一次性返回）并在同事务内绑定该员工的流程身份（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)），登记离职并联动终止绑定账号（[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)）。费用归属的目录与员工可选关系由外部成本中心系统提供，本模块只读（[REV-ORG-05](../../../doc/decisions/2026-11-19-cost-center-external-catalog.md)）。本期不建设组织树与汇报关系，责任人查询仍由各业务流程提供，规则归[流程引擎公共衔接说明](../../cross-cutting/workflow-integration.md)；流程职责的配置与存储由本模块统一承担（[UC-11-05](use-cases/UC-11-05-流程职责配置.md)，[REV-ORG-08](../../../doc/decisions/2026-11-20-process-duty-configuration.md)），各流程按职责码读取唯一责任人。

凭证、登录与手工开通（管理员非员工账号、异常补救）归 [module-12 访问控制](../module-12-access-control/README.md)；建档自动开通的账号在建档事务内即完成流程身份绑定，仅手工开通与存量账号仍按 UC-12-02 流程 E 由管理员绑定。恢复范围与冲突处理见 [REV-ORG-03](../../../doc/decisions/2026-11-19-restore-employee-management.md)。

## 二、用例清单

| 用例 | 内容 | 状态 |
|---|---|---|
| [UC-11-01 员工入职与账号开通](use-cases/UC-11-01-员工入职与账号开通.md) | 建档、维护姓名/收款账户；建档联动自动开通账号并返回一次性临时密码；费用归属只读外部目录 | 现行（2026-11-19 恢复，REV-ORG-04、REV-ORG-05） |
| [UC-11-02 员工离职与账号终止](use-cases/UC-11-02-员工离职与账号停用.md) | 离职终态、终止绑定账号（不可启用）、档案只读 | 现行（2026-11-19 恢复） |
| [UC-11-04 查询流程节点责任人](use-cases/UC-11-04-查询流程节点责任人.md) | 责任人查询 | 不恢复，规则迁入流程引擎公共说明 |
| [UC-11-05 流程职责配置](use-cases/UC-11-05-流程职责配置.md) | 职责码目录只读；为职责指定唯一员工，供各流程解析节点责任人；指定不赋权 | 现行（2026-11-20 新建，REV-ORG-08） |

<a id="三公共业务规则"></a>
## 三、关联入口

员工生命周期与档案行为规则归 [UC-11-01](use-cases/UC-11-01-员工入职与账号开通.md) 与 [UC-11-02](use-cases/UC-11-02-员工离职与账号停用.md)，账号凭证、终止与不可重置口径归 [UC-12-02](../module-12-access-control/use-cases/UC-12-02-账号凭证与生命周期.md)，流程职责的指定规则归 [UC-11-05](use-cases/UC-11-05-流程职责配置.md)。

- [流程与责任人索引](../../cross-cutting/process-responsibilities.md)：各流程节点、责任人与上下文线索。
- [访问控制](../module-12-access-control/README.md)：RBAC、账号与凭证。
- [移植清单](../../migration.md)：旧新对应与恢复记录。
