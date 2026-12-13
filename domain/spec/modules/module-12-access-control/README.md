# module-12 访问控制（Access Control）

<a id="一模块定位"></a>
本期保留 RBAC 角色与权限配置、凭证管理和登录认证支持；账号有两个开通入口：员工建档联动自动开通（标识=工号、临时密码一次性返回，并在同一事务内把账号绑定该员工，[REV-ORG-04](../../../doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-ORG-07](../../../doc/decisions/2026-11-19-onboarding-auto-bind-workflow-identity.md)）与管理员手工开通（非员工账号与异常补救，标识不要求等于工号）。登录不依赖员工档案；账号可选绑定员工，流程参与者由组织模块投影为 `WorkflowParticipantRef`（[REV-AC-11](../../../doc/decisions/2026-12-02-workflow-participant-ref.md)），手工开通与存量账号按 UC-12-02 流程 E 绑定。员工建档与离职联动见 [module-11](../module-11-organization/README.md)。

<a id="二用例清单"></a>
## 用例

| 用例 | 业务目标 |
|---|---|
| [UC-12-01](use-cases/UC-12-01-角色与权限配置.md) | 角色与权限配置 |
| [UC-12-02](use-cases/UC-12-02-账号凭证与生命周期.md) | 账号开通（建档自动 / 管理员手工）、凭证与生命周期管理 |
| [UC-12-03](use-cases/UC-12-03-登录与身份认证.md) | 登录与身份认证 |
| [UC-12-04](use-cases/UC-12-04-授权与职责事实查询.md) | 授权与职责事实查询（🚧 草案，待评审；编号与归属以评审为准） |

<a id="三公共业务规则权限判定口径"></a>
## 关联入口

- [权限判定规则](use-cases/UC-12-01-角色与权限配置.md#7-业务规则)维护放行条件、码唯一性及配置生效要求。
- [密码策略](../../cross-cutting/password-policy.md)统一维护凭证要求。
- [流程引擎公共衔接说明](../../cross-cutting/workflow-integration.md)规定各流程的责任人查询接口；RBAC 角色成员可作为查询来源，查询或改派不自动赋权。

<a id="四待裁决清单"></a>
## 待评审

- [权限配置待评审事项](use-cases/UC-12-01-角色与权限配置.md#8-异常todo)、[账号管理待评审事项](use-cases/UC-12-02-账号凭证与生命周期.md#8-异常todo)与[登录待评审事项](use-cases/UC-12-03-登录与身份认证.md#8-异常todo)。
- [授权与职责事实查询](use-cases/UC-12-04-授权与职责事实查询.md)为草案：主流程、变体与异常整体待评审；可见性白名单见[查询可见性矩阵（草案）](../../cross-cutting/query-visibility.md)。

<a id="五来源说明"></a>
来源记录见[移植清单](../../migration.md#旧新对应关系)。
