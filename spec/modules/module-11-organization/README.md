# module-11（暂退出本期范围）

<a id="一模块定位"></a>
本期不建设独立的员工管理或人员与职责查询模块；各业务流程自行提供责任人查询接口，规则归[流程引擎公共衔接说明](../../cross-cutting/workflow-integration.md)。

<a id="二用例清单"></a>
## 历史用例入口

| 旧用例 | 当前状态 |
|---|---|
| [UC-11-01 员工入职与账号开通](use-cases/UC-11-01-员工入职与账号开通.md) | 退出本期，仅保留追溯 |
| [UC-11-02 员工离职与账号停用](use-cases/UC-11-02-员工离职与账号停用.md) | 退出本期，仅保留追溯 |
| [UC-11-04 查询流程节点责任人](use-cases/UC-11-04-查询流程节点责任人.md) | 独立用例退出，约定迁入流程引擎公共说明 |

<a id="三公共业务规则"></a>
## 现行入口

- [流程与责任人索引](../../cross-cutting/process-responsibilities.md)：各流程的节点、责任人及上下文线索。
- [访问控制](../module-12-access-control/README.md)：RBAC 及现有账号、凭证和认证支持。

<a id="四待裁决清单"></a>
## 后续范围

员工管理、组织政策和账号联动事项在[评审台账](../../reviews/organization-access-control.md)保留为延期，不作为当前流程查询接口的前提。

<a id="五来源说明"></a>
依据见 [REV-ORG-01D](../../../doc/decisions/2026-11-15-workflow-owned-assignee-query.md)，旧新对应见[移植清单](../../migration.md#旧新对应关系)。
