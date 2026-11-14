# module-01 费用授权（Expense Authorization）

<a id="一模块定位"></a>
承载备用金申请与放款后的独立结清，以及直报事由登记。

<a id="二用例清单"></a>
## 用例

| 用例 | 业务目标 |
|---|---|
| [UC-01-01](use-cases/UC-01-01-备用金申请.md) | 备用金申请 |
| [UC-01-02](use-cases/UC-01-02-直报事由登记.md) | 直报事由登记 |
| [UC-01-03](use-cases/UC-01-03-备用金结清.md) | 备用金结清 |

<a id="三公共业务规则"></a>
## 关联入口

- [费用申请公共规则](../../cross-cutting/expense-application-policy.md)统一维护本人办理、保存条件与事由归属。
- [资金执行](../module-13-fund-execution/README.md)支持放款及结清收付确认，[报销](../module-02-reimbursement/README.md)承接消费登记与结算。
- [收付办理渠道](../../cross-cutting/fund-handling-policy.md)规定本期渠道范围。

<a id="四待裁决清单"></a>
## 待评审

- [备用金待评审事项](use-cases/UC-01-01-备用金申请.md#8-异常todo)涵盖终止放款、预算系统不可用及资料补齐。
- [备用金结清待评审事项](use-cases/UC-01-03-备用金结清.md#8-异常todo)涵盖在途报销、重复发起及后续关账衔接。
