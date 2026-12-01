# REV-EXP-53 · 任务驱动待办统一建模为 task-entity

- 记录日期、确认日期：2026-12-01。
- 确认依据：用户明确要求「出纳待办理、待匹配/匹配待办、员工草稿、被驳回待改都用 task-entity 构造，放在相关模块，文件名 task-driven.edl」，以便在统一位置管理任务；并裁决三点：出纳待办归属按「出纳」职责指定人、未指定则业务动作失败；员工待办覆盖报销单与备用金申请；页面与助手取数改为以任务表为准。
- 背景：此前待办有两套口径——审批待办是流程任务（`TSKTask` + `ProcessTaskExtension`），其余四类待办只是单据状态的条件列表（`pendingArrangements`、`declaredArrangements`、草稿/驳回筛选）。同一概念两种取数，工作台、助手投影与测试各写一遍。

## 确认结论

1. **统一落任务表**：员工草稿、被驳回待改、出纳待办理、待匹配四类待办均由 `task-entity` 建模，任务壳仍是运行时的 `TSKTask`；相关生成物按模块放在 `domain/src/model/<module>/task-driven.edl`。
2. **待办身份取稳定实体**：报销单待办挂 `ReimbursementOrder`，备用金申请待办挂 `ExpenseApplication`，资金执行待办挂 `FundArrangement`。不挂 `AdvanceApplicationForm`——草稿编辑会整体替换形式对象，挂在形式上会留下无主旧任务。
3. **归属**：员工侧一律是申请人本人（经流程参与者适配为 `TSKUserOwner`，REV-AC-07）；出纳侧是「出纳」职责指定的唯一员工。出纳职责未指定时，形成资金安排与登记办理声明整体失败，不建立无主待办（与 WF-R3 同口径）。
4. **完成口径分两种**：一份业务对象只可能产生一条同型待办的，用 `task-finish on <事件>`；可能多轮的（每轮驳回一条、每次解除匹配重开一条）用 `task-finish <方法>()` 手工收口，由事件监听器按目标与任务状态筛选后调用。原因：`task-finish on` 生成的查询只筛 `active = 1`、以 `uniqueResult` 取扩展，第二轮会抛 `NonUniqueResultException`；而重复 `finish()` 会抛 `InvalidStateException`，收口必须先判 `processing`。
5. **取数改为任务表**：页面工作台与助手 `/api/agent/work` 统一经任务表读「本人在办什么」；单据的 `pending/declared`、草稿/驳回状态只表达业务进度与业务门禁，不再充当待办列表。
6. **两条相反结论作废**：本裁决取代[评审 14](../../spec/reviews/expense-flow.md#14-资金执行职责与实现约束混写)对 `task-entity` 的移除（该评审针对的是「实现措辞混入需求」，不是禁止建模待办），并使 [agent-driven plan §6](../../../design/agent-driven/plan.md#6-必须先回-spec-的缺口)「待办是投影、不是概念」的说法失效；plan 与 spec 侧同步改写，不再保留两种口径。

## 未确认事项

- 任务到期提醒与逾期扫描：本轮只建任务、不设截止时间（`task-due-date` 返回 `null`），到期提醒链未启用。
- 任务改派：运行时的 `TSKTask.forward` 未在页面或助手中开放；改派职责仍只影响新流程（WF-R6）。
- 历史任务清理：已结束任务保留在任务表作审计，不提供批量清理入口。

## 影响范围

- 模型：`fundexecution/task-driven.edl`、`reimbursement/task-driven.edl`、`authorder/task-driven.edl`；`FundArrangement` 增待办事件，`ReimbursementOrder` 增 `draftOpened/rejected/abandoned`，`ExpenseApplication` 增申请级待办事件（其状态机在申请形式上，故事件由申请单发布）。
- 应用：`DomainTaskQuery` 成为页面与助手共用的待办取数；出纳待办理/待匹配列表、员工草稿/驳回工作台改读任务表。
- 需求与设计：UC-01-01、UC-02-02、UC-13-02 §7.1、[流程引擎公共衔接](../../spec/cross-cutting/workflow-integration.md) §1 同步「待办以任务表为准」；06 资金执行的依赖说明改为经「出纳」职责取待办归属。
- 测试：领域验收与单元测试补待办生命周期断言；出纳职责未指定时形成安排失败的用例。
