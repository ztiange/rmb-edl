# module-02 报销（Reimbursement）

<a id="一模块定位"></a>
承载消费登记、收票准入、报销填报、费用确认与资金结算。填报入口见 [UC-02-02 §5.1](use-cases/UC-02-02-报销填报与结算.md#51-步骤-2填报材料准备与征召)。

<a id="二用例清单"></a>
## 用例

| 用例 | 业务目标 |
|---|---|
| [UC-02-01](use-cases/UC-02-01-消费登记.md) | 消费登记 |
| [UC-02-02](use-cases/UC-02-02-报销填报与结算.md) | 报销填报与结算 |
| [UC-16-01](use-cases/UC-16-01-收票与校验准入.md) | 收票与校验准入 |

<a id="三公共业务规则"></a>
## 关联入口

- [备用金结清](../module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)统一办理退款、认账后差额补付及平账。
- [费用申请](../module-01-expense-authorization/README.md)提供事由及费用归属。
- [材料准备与续办](use-cases/UC-02-02-报销填报与结算.md#64-材料准备与续办两模式适用)、[收票规则](use-cases/UC-16-01-收票与校验准入.md#7-业务规则)。
- [资金执行](../module-13-fund-execution/README.md)提供收付匹配事实，办理渠道见[公共规则](../../cross-cutting/fund-handling-policy.md)。
- [报销规则](use-cases/UC-02-02-报销填报与结算.md#7-业务规则)及[征召占用](use-cases/UC-02-02-报销填报与结算.md#71-征召与占用)由报销用例维护。
- [核算与关账](../../README.md#51-三段论计划--执行--关账)承接后续凭证回写、法律关闭与归档。

<a id="四待裁决清单"></a>
## 待评审

- [消费待评审事项](use-cases/UC-02-01-消费登记.md#8-异常todo)、[收票待评审事项](use-cases/UC-16-01-收票与校验准入.md#8-异常todo)与[报销待评审事项](use-cases/UC-02-02-报销填报与结算.md#8-异常todo)。
- 费用政策、审批与任务管理等待建依赖见[需求总索引](../../README.md#八移植状态)。
