# 原 module-16 票据归集与准入（迁移导航）

<a id="一模块定位"></a>
收票需求已纳入 [module-02 报销](../module-02-reimbursement/README.md)，不再作为独立需求模块维护。本目录只保留历史引用入口；调整依据见 [REV-EXP-44](../../../doc/decisions/2026-11-21-reimbursement-material-preparation.md)。

<a id="三用例清单"></a>
## 用例

| 用例 | 业务目标 |
|---|---|
| [UC-16-01](../module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md) | 收票与校验准入 |

<a id="二与消费方的消费关系"></a>
<a id="四公共业务规则"></a>
## 关联入口

- [准入规则](../module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md#7-业务规则)与[主体校验](../module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md#71-票据主体校验)由收票用例维护。
- [报销选用与占用](../module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#71-单内明细与票据配对)规定票据使用、占用和释放的条件。
- [核算与关账](../../README.md#52-主用例与支持用例)使用票据证据，证据闭环归属待判定。

<a id="五待评审与待判定"></a>
## 待评审

- [收票待评审事项](../module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md#8-异常todo)涵盖验真接口、OCR、票据形态、更正、多主体及查重边界。
