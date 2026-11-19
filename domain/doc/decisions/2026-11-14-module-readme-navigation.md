# DOC-20261114-02 · 模块 README 作为综述与导航

- 记录日期、确认日期为 2026-11-14。
- 确认依据为用户在讨论 README 职责后提出“按照你说的方式精简所有模块下的 README.md 文件”。
- 背景为评审 14 的资金执行技术措辞，以及各模块 README 同时承载规则正文、摘要和待决清单的职责混用。

## 确认结论

模块 README 保留简要综述、用例索引、关联入口和待评审导航。具体行为与可归属的待决问题归用例，共享规则归公共规则文件。README 对已有正文采用链接加一句话说明。

现行要求按下表迁移，待确认事项保留原确认状态。整理前六份原文保存于[历史快照](../history/2026-11-14-module-readmes.md)。旧标题锚点保留为导航入口，后续读者通过该入口定位规则正文。

## 独有内容与承接位置

| 来源 | 承接位置 |
|---|---|
| 费用授权的本人办理、必填保存及事由归属 | [费用申请公共规则](../../spec/cross-cutting/expense-application-policy.md)，两个申请用例及报销用例直接引用 |
| 报销的往来查询与票据模块的无代报销、无公票池范围 | [UC-02-02 §7](../../spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#7-业务规则)，其他已确认规则和待决事项沿用原用例及既有裁决 |
| 组织模块的离职与停用同成败 | [UC-11-02 §7](../../spec/modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md#7-业务规则) |
| 组织归属、汇报关系及姓名修正待决问题 | [UC-11-01 §8](../../spec/modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md#8-异常todo)，作为员工主数据的相关待建事项保留 |
| 权限判定四条件与码唯一性，以及权限接入、管理员职责分离待决问题 | [UC-12-01 §7–§8](../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md#7-业务规则)，认证与密码要求沿用 UC-12-02/03 及密码策略 |
| 资金执行 README 的办理渠道范围 | [收付办理渠道](../../spec/cross-cutting/fund-handling-policy.md)，原范围原样迁入 |
| 匹配证据闭环与关账门禁归属待判定 | [UC-13-02 §8](../../spec/modules/module-13-fund-execution/use-cases/UC-13-02-执行确认.md#8-异常todo) |
| 票据红冲/作废、多主体及 OCR 服务接入待决问题 | [UC-16-01 §8](../../spec/modules/module-16-evidence-management/use-cases/UC-16-01-收票与校验准入.md#8-异常todo)，其余准入要求和待决事项由原用例承接 |
| 组织与访问控制的旧新来源说明 | [移植清单](../../spec/migration.md#旧新对应关系)与整理前快照 |

## 影响与替代关系

本记录细化 [DOC-20261114-01](2026-11-14-document-history.md) 的单一事实归属原则，更新 spec 总索引及仓库约定中的 README 分工。它将 [REV-EXP-13](2026-11-14-self-service-application.md) 指定的本人办理规则正文从模块 README 迁到公共规则文件，原决定保留为历史记录。

[评审 14](../../spec/reviews/expense-flow.md#14-资金执行职责与实现约束混写)随本轮整理关闭。“不触发业务事件”和 `task-entity` 从资金执行需求入口移除，匹配、放款及结清行为按各用例表达。

本轮按 G-04、G-07、G-08 核对正文归属、README 实现措辞及引用，对迁移条目执行 G-05 一致性核对。范围为六个模块 README、迁移目标及其直接引用。
