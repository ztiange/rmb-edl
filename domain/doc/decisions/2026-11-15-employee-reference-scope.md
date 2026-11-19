# REV-ORG-01 · 员工主数据按客户适配

- 记录日期、确认日期为 2026-11-15。
- 背景为 module-11 现有 UC-11-01/02 把员工建档、入职、离职及登录账号开通/停用写成本系统流程；这与不同客户的组织与人员系统需要适配的事实冲突。
- 确认依据为用户明确“organization 部分的内容应该是对于不同的客户，需要适配，因此，只需要能够提供一个员工的概念即可”。

## 确认结论

1. 组织与人员主数据的权威在客户侧；本公司不把客户侧的员工建档、入职、离职、组织单元、汇报关系等流程作为本系统的现行业务用例。
2. 本系统只提供报销业务所需的“员工”概念与员工身份引用，用于标识申请人、消费归属人、票据归属人、收款人等业务参与者。员工身份引用的最小内容与来源由评审 [ORG-02](../../spec/reviews/organization-access-control.md#org-02-所属组织失去提供者)继续确认。
3. 员工数据由客户人员系统适配进入本系统；适配方式、失败重试与补偿由评审 [ORG-04](../../spec/reviews/organization-access-control.md#org-04-同事务整体回滚与外部员工源不兼容)继续确认。本系统不得假设可以与客户系统同事务回滚。
4. 登录账号与凭证不属于员工主数据。若本期仍保留本地账号，账号生命周期归 module-12；员工状态事件只触发账号停用或启用，具体规则由 [AC-02](../../spec/reviews/organization-access-control.md#ac-02-停用后启用绕过首改且可恢复离职员工访问) 与 [AC-03](../../spec/reviews/organization-access-control.md#ac-03-账号生命周期有两个家)继续确认。
5. [R1](2026-11-14-import.md#r1)、[R2](2026-11-14-import.md#r2)、[R4](2026-11-14-import.md#r4) 关于复职、工号复用与注销的结论，不再直接适用于客户员工主数据；本系统是否需要本地引用唯一性规则，由评审 [ORG-03](../../spec/reviews/organization-access-control.md#org-03-r1r2r4-把单一-hr-政策写成系统规则)继续确认。

## 文档影响

- module-11 缩减为员工概念与客户适配边界；[UC-11-01](../../spec/modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md) 与 [UC-11-02](../../spec/modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md) 退出本模块现行范围，仅保留历史追溯。
- spec 总索引的支持用例表、密码策略的账号开通投影、主用例的“员工身份与所属组织”前置条件需要同步调整；其中组织归属来源与账号入口分别由 ORG-02、AC-03 裁决。
- 术语表的“员工”“工号”“登录账号”定义需要按 ORG-03 的结论调整。

## 与既有决定的关系

- 不直接替代 R1/R2/R4，先缩小其适用范围；ORG-03 裁决后再新增替代或勘误记录。
- 与 [DOC-20261114-02](2026-11-14-module-readme-navigation.md) 的 README 导航原则一致：module-11 README 只保留综述、概念和待办入口。
- 本轮只调整需求与导航，不同步模型或测试；`src/model/organization.edl`、`src/model/integration.edl`、`EmployeeReactorTest` 的后续同步列入评审台账。
