# Assert → requires 迁移计划（审计结果与保留清单）

> 状态：**批次 A/B/C 已实施**（A/B 迁 35 处；C 迁 26 处、删 3 处；`domain/build.sh` 156 项全绿，2026-12-05）；
> Q8 基类 ExpenseApplication 挂起为待办；Q9 已采纳并落地（`addLine` 合并为单 input）。
> 范围：`domain/src/model/**/*.edl` 中全部 336 处 `Assert`。

## 1. 判定口径

语言侧现状（`language/37-invariants.md` §1/§5）：

- `requires` 只存在于 `input` 与 `start`，是入口前置条件；`start.requires` 在实例注册前判定。
- 表达式必须只读：禁赋值、`ref-*`、`find/findby/#[...]`、实体 `op`、服务/DAO/适配器调用
  （后者需 `requires using` 声明，且整块降级为仅后端）、ref 契约成员、属性写方法。
- 宿主注入属性不能直接访问；外部事实必须通过 `requires using` 声明的名字。
- 字段级创建门禁优先写 `start.requires`；唯一性、跨对象存在性等查询类检查仍留 DAO / 调用方。
- `on <state>` 已负责入口适用状态，`requires` 不重复状态守卫。

据此把 336 处分为：**可迁 61 处**（A/B 35 处 + 批次 C 26 处）、**删除 3 处**（状态机入口已覆盖的冗余守卫）、
**保留 272 处**（含批次 C 中因 ref 契约成员/端口而留在 input body 的 5 条）。

## 2. 结论总览

| 批次 | 位置 | 条数 | 处置 |
|---|---|---|---|
| A. 创建字段门禁 | `entity-dao ^create`（宿主有状态机） | 9 | 迁 `start.requires` |
| B. 输入纯门禁 | `input` 体首部纯表达式 | 26 | 迁 `input requires` |
| C. input 内但不可迁 | ref-resolve / 端口 / DAO 查询 | 9 | 保留（如 advance `submit` 的额度、绑定唯一性） |
| D. 无 requires 宿主 | service / process / listener | 147（含 F/G/H 交叉项） | 保留 |
| E. 普通 `op`（非 input） | 实体 op、DAO 查询/解析 op、service 查询 op | 100 | 41 条状态变更已随批次 C 收进状态机（迁 26 / 删 3 / body 留 5），其余只读保留 |
| F. 唯一性 / 跨对象存在性 / 路径特定创建门禁 | DAO 唯一性、审批在办、仅某条创建路径要求的字段 | 15 | 保留（文档口径；共享 `start` 无法按路径区分） |
| G. 无状态机实体 | DutyAssignment、CompanyRegistration、Transaction、fixtures | 38（含 F 交叉项） | 保留 |
| H. 创建前已使用参数 | service 在 create 前的解析依赖（D 的子集） | （交叉） | 保留 |

可迁合计 9 + 26 + 26 = 61；删除 3；保留合计 336 − 61 − 3 = 272。D/E/F/G 之间的条数按主因归类，
F、G、H 与 D/E 存在少量交叉，不能相加求总数；逐条以 §5 清单为准。

> 注：§4.5 的批次 C 已实施（2026-12-05）。C2 的 41 个状态变更 op 全部收进状态机；
> 原断言迁 `requires` 26 条、删除 3 条、保留为 body 断言 5 条（ref 契约身份成员 2、端口门禁 2、
> 行级跨对象互斥 1）。§5 的逐条行号仍指批次 C 前的工作树，仅供追溯。

## 3. 批次 A：迁 `start.requires`（9 条）

| # | 文件:行 | 宿主 | 现状断言 | 迁入规则 |
|---|---|---|---|---|
| A1 | `reimbursement/reimbursement.edl:652-657` | `ExpenseEntryDAO.^create` | 归属单非空；消费时间；金额正；场景；费用类型；支付方式 | `ExpenseEntry.start.requires` 6 条 |
| A2 | `accessctl/accctk.edl:404` | `AccountDAO.^create` | accountId 非空 | `Account.start.requires` |
| A3 | `accessctl/accctk.edl:435` | `RoleDAO.^create` | code 非空 | `Role.start.requires` |
| A4 | `accessctl/accctk.edl:448` | `ResourceDAO.^create` | code 非空 | `Resource.start.requires` |

示例（ExpenseEntry）：

```edl
start() {
    requires {
        orderBound on reimbursementOrder
            condition reimbursementOrder !== null
            '所属报销单不能为空'
        occurredAtSet on occurredAt
            condition occurredAt !== null
            '消费时间不能为空'
        amountPositive on amount
            condition amount !== null && amount.amount.signum() > 0
            '消费金额必须为正'
        sceneFilled on scene
            condition scene !== null && scene.trim.length > 0
            '消费场景不能为空'
        expenseTypeFilled on expenseType
            condition expenseType !== null && expenseType.trim.length > 0
            '费用类型不能为空'
        paymentMethodFilled on paymentMethod
            condition paymentMethod !== null && paymentMethod.trim.length > 0
            '支付方式不能为空'
    }
    next state registered
}
```

说明：

- ExpenseEntry 已有全局 invariant `details`、Account 已有 invariant `identity` 覆盖同字段；
  按 Employee 先例，`start.requires` 保留为“注册前门禁”，invariant 保留为常驻契约（见开放问题 Q5）。
- 对应 DAO 中仅删字段级断言；唯一性断言（`findByAccountId` / `findByCode`）保留。

## 4. 批次 B：迁 `input requires`（26 条）

| # | 文件:行 | input | 可迁断言 | 备注 |
|---|---|---|---|---|
| B1 | `fundexecution/fund-execution.edl:152-153` | `FundArrangement.markMatched` | 匹配组非空；匹配组有效 | `matchGroup.isActive` 为状态谓词 |
| B2 | `authorder/advance-application.edl:95` | `editDraft` | 当前轮次非空且为草稿 | `isDraft` 是 op，改写为 `currentProposal.submittedAt === null` |
| B3 | `authorder/advance-application.edl:109-115` | `submit` | 轮次非空/草稿；金额正；收款账户非空；账号/户名非空 | 同上改写；其余 8 条留 Assert |
| B4 | `authorder/advance-application.edl:157-158` | `approve` | 轮次已提交；仅限当前轮次 | `isFrozen` 是 op，改写为 `proposal.submittedAt !== null`；`proposal.id == currentProposal.id` 为纯属性 |
| B5 | `authorder/advance-application.edl:171-174` | `reject` | 轮次已提交；仅限当前轮次；预算占用存在 | 同上改写 |
| B6 | `authorder/direct-application.edl:42` | `editDraft` | 轮次非空且为草稿 | 同 B2 |
| B7 | `authorder/direct-application.edl:55-57` | `submit` | 轮次非空/草稿；收款账号非空 | 同 B2 |
| B8 | `reimbursement/reimbursement.edl:123` | `ExpenseEntry.replaceDetail` | 所属单非空且为草稿 | `ReimbursementOrder.isDraft` 为状态谓词 |
| B9 | `reimbursement/reimbursement.edl:142` | `ExpenseEntry.invalidate` | 所属单非空且为草稿 | 同 B8；该检查不是冗余（单据提交不迁移明细状态） |
| B10 | `reimbursement/reimbursement.edl:554` | `ReimbursementOrder.submit` | sourceApplication 非空 | 其余门禁经 `assertSubmittable` op，保持 |
| B11 | `accessctl/accctk.edl:132-133` | `Account.changeOwnPassword` | 旧密码匹配；新密码强度 | `PasswordPolicy` 静态纯函数 |
| B12 | `accessctl/accctk.edl:140` | `resetToTemporaryPassword` | 密码强度 | 同上 |
| B13 | `accessctl/accctk.edl:162` | `enableAccount` | resumeState 非空 | 宿主字段 |
| B14 | `accessctl/accctk.edl:182` | `bindAccountability` | accountability 为空 | 同 input 的 DAO 唯一性一条保留 |
| B15 | `accessctl/accctk.edl:325-326` | `Resource.createAction` | code 非空；资源内 code 不重复 | 集合谓词 `actions.exists[...]` |

### 编译待验证点（实施第一步）

以下写法当前模型没有先例，先用最小用例过一遍 `edl-compiler.jar`，通过后再全量迁移：

1. 状态谓词进契约：`matchGroup.isActive`、`reimbursementOrder.isDraft`；
2. 静态工具类调用：`PasswordPolicy.matches/isStrong`；
3. 属性主键：`proposal.id == currentProposal.id`；
4. 集合谓词：`actions.exists[it.code == code]`；
5. ref 身份成员：`application.getId()/getSource()` 是否被判定为 ref 契约成员（§4.5.1）。

任一项被校验拒绝时，该条回退为 Assert，并在本文件更新结论。

## 4.5 C2 复核：状态变更 op 收敛到状态机（新增批次 C）

判定：op 体内直接写字段/集合/关联，或调用其他实体的变更入口，都属于状态变更，
应改为 `command` + 对应状态的 `input`；只读断言、查询、纯计算继续留在 `op`。
调用点已逐一核对（集成 service 调命令语法不变，主要影响 `app/core` 与测试）。

C2 100 条 = **41 条状态变更 + 2 条创建初始化 + 57 条只读**。

### 4.5.1 已有状态机：ReimbursementOrder（draft / submitted / effective / settled / abandoned）——已实施

| 现有 op（行号） | 直接 Assert | 变更内容 | 目标 |
|---|---|---|---|
| `refreshDirectFiling` 208-225 | 5 | 直报事由/归属/收款资料 | `draft` input；`costCenterCatalog` 调用留 body |
| `addLine` 245-247 / 250-263 | 7 | 建报销行 | `draft.addLine(entry, reimburseAmount)`，合并两个重载 |
| `selectEvidence` 266-277 | 2 | 已选凭证集合 | `draft` input；`claimPort` 两条门禁留 Assert |
| `pairEvidence` 280-293 | 2 | 行级配对集合 | `draft` input |
| `unpairEvidence` 296-302 | 1 | 行级配对集合 | `draft` input |
| `removeEvidence` 305-312 | 0 | 行配对 + 已选集合 | `draft` input |
| `removeLine` 315-320 | 1 | 行集合 + 配对 | `draft` input |
| `voidEntry` 325-336 | 1 | 行集合 + 作废消费 | `draft` input；调用 `entry.invalidate` |
| `abandonBy` 341-360 | 0 | 清理行/凭证/消费 + 作废留痕 | 并入既有 `draft.abandon` 的 body，删除本 op |
| `bindSourceApplication` 388-395 | 3 | `sourceApplication` | `draft` input |
| `voidEmptyDraftBySystem` 239-242 | 1 | 作废留痕 | 删除；service 直接调 `abandon('系统', now, reason)` |
| `replaceLines` 510/542 | — | 空 input（未使用） | 删除 |

移动后，纯字段/集合表达式（`refreshDirectFiling`、`addLine`、`removeLine`、`voidEntry`、
`unpairEvidence` 的字段判定）可在新 input 里改写成 `requires`；端口门禁（`selectEvidence` 的
`claimPort`）用 `requires using` 或保留 Assert；`bindSourceApplication` 依赖 ref 契约身份成员
（`getId/getSource`），先做探针，被拒则保留 Assert。

**实施结论（2026-12-05）**：41 个状态变更 op 已全部收进 `draft` 状态；`abandonBody` 并入既有
`abandon`；`voidEmptyDraftBySystem`、`abandonBy`、`replaceLines` 已删除。迁 `requires` 17 条；
`selectEvidence` 的 2 条端口门禁、`pairEvidence` 的跨行互斥、`bindSourceApplication` 的 2 条
ref 身份断言保留在 body。探针确认 **ref 契约成员（`getId/getSource`）不能出现在 `requires`**
（`契约表达式不能访问 ref 契约成员`），端口门禁也因实参含 ref 成员而无法进入 `requires using`。
`addLine` 按 Q9 合并为 `input addLine(entry, reimburseAmount)`，调用方补金额。

### 4.5.2 已有状态机：ExpenseEntry（registered / voided）——已实施

`revise`、`voidBy` 两个零断言纯委托 op 已删除；`app/core/ExpenseEntryCommands.revise` 改调
`entry.replaceDetail(...)`，内部 `voidEntry`/`abandon` 已改调 `entry.invalidate(...)`。

### 4.5.3 无状态机：ApplicationProposal（提交轮次）→ 新增状态机——已实施

现状只有 `submittedAt` 与手写 `isDraft/isFrozen` op，`replaceDraftContent`（4 条）、
`markSubmitted`（2 条）直接改字段，属于无状态机旁路。

- 新增 `domain-behavior`：`state draft`、`state submitted`；`command replaceDraftContent`、
  `command markSubmitted`；`start()` → `draft`，`start.requires` 校验 `sequenceNo > 0` /
  `purpose` / `costCenter`；`submitted` 状态不变量校验 `submittedAt !== null`。
- 删除手写 `isDraft` / `isFrozen`（与生成的 `isDraft` / `isSubmitted` 冲突）；
  父类 `AdvanceApplication` / `DirectApplication` 及 §4-B2/B4/B5 改用生成谓词。

**实施结论**：`domain-behavior Round`（draft / submitted）已落地；4 条纯断言迁 `requires`、
2 条状态守卫随 op 删除；手写 `isDraft/isFrozen` 已删，模型与测试中的 `isFrozen` 统一改为
生成的 `isSubmitted`，`initializeProposal` 中与 `start.requires` 重复的轮次断言已去重。

### 4.5.4 无状态机：DutyAssignment（职责指定）→ 新增最小状态机——已实施

`reassign`（2 条）直接改 `assignee/assignedAt`。

- 新增 `domain-behavior`：`state assigned`；`command reassign` → `input`；`start()` → `assigned`，
  `start.requires` 校验 `assignee` / `assignedAt`。
- DAO `assign` 仍是「解析 + 委托」入口（3 条 Assert 保留）；`^create` 的字段断言可同时升为
  `start.requires`，唯一性断言留在 DAO。

**实施结论**：`domain-behavior Assignment`（assigned）已落地；`reassign` 2 条与 `^create` 字段 3 条
迁入 `requires`。`^create` 的初始化从链式 `=>[ ... ]` 改为方括号 `[ ... ]`，确保 `assignedAt`
在 `start.requires` 判定前可见；唯一性断言保留在 DAO。

### 4.5.5 基类 ExpenseApplication（自身无状态机，两个子类各有）——待裁决 Q8

`openRevision`（1）、`markEffective`（4）、`replaceCurrentProposal`（3）、`recordAbandoned`（2）
修改基类轮次/生效/作废字段，但调用点只有子类 input（已核对，无 service/web 直调）；
`initializeProposal`（2）属创建初始化例外。

- 基类字段的生命周期由子类 `Lifecycle` 承担，再给基类加第二个状态机与子类状态冲突，
  **建议不引入基类状态机**，保留为「仅由子类 input / 创建服务调用」的协作 op；
- 若要求零旁路，则把四段 body 下沉到两个子类 input（约 10 行/子类重复），二选一。

### 4.5.6 只读保留（57 条）

| 位置 | 条数 | 性质 |
|---|---|---|
| `assertDraft` / `assertAdvanceDraft` | 2 | 私有只读判定 |
| `assertSubmittable` 398-453 | 22 | 提交门禁收集器（含端口，只读） |
| `ReimbursementOrderDAO.requireReceivingAccount` | 5 | 查询 |
| `assertEvidenceSnapshot` / `selectedEvidence` | 5 | 私有快照校验 |
| `receivingAccountSnapshot` | 5 | 外部主数据计算 |
| `DutyAssignmentDAO.assign` | 3 | 解析 + 委托 |
| `EmployeeDAO.updateReceivingAccount/resign` | 2 | 解析 + 委托 |
| `Account.checkAccountability` | 1 | 私有 ref 校验 |
| `MatchGroupDAO.requireActiveById/candidatesFor` | 3 | 查询 |
| `external-stub` 端口桩（预算/额度） | 9 | 外部系统模拟，非领域实体 |

### 4.5.7 批次 C 的连带影响

- 这些断言不再计入 §2 的「保留 301」：随入口迁移后，纯表达式并入 `requires`，
  端口调用用 `requires using`；最终可迁总数待批次 C 完成后重算。
- 命令与 input 同名生成方法名不变，集成 service 调用点基本不动；
  `app/core` 需改 `abandonBy→abandon`、`revise→replaceDetail`、`voidBy→invalidate`、
  `addLine` 单参调用补金额。
- 状态机入口会抛 `InvalidStateException`（原 Assert 为 `ValidationException`）；
  测试若断言异常类型/消息需同步调整。

## 5. 保留清单（供 review）

以下为全部“不迁”条目，按主因归类。行号为当前工作树。C3/F 的唯一性条目若在
C5/G 表里再次出现，以 C3 为准；C4/C6 是 C1 的交叉标签，不参与总数。

### C1 无 requires 宿主：service / process / listener（147 条）

| 文件 | 位置与宿主 | 条数 | 说明 |
|---|---|---|---|
| `organization/duty.edl` | 70-72 `ProcessDutyCatalog.requireAssigneeOf` | 2 | service 查询 |
| `fundexecution/fund-execution.edl` | 560-588 `FundConfirmationService.confirm` | 14 | 跨对象 + 笔笔端口查询 |
| `fundexecution/fund-execution.edl` | 611-614 `FundMatchReleaseService.release` | 3 | 权限 + 端口 |
| `fundexecution/integration/fund-integration.edl` | 26-28 `borrowerOf`；46-51 `arrangeRefund`；58-61 `arrangeSupplement`；80-86 `arrangeAdvancePayment` | 13 | 见 Q4 重复断言说明 |
| `evidence/evidence.edl` | 244-246 `InvoiceAdmissionService.check` | 3 | service |
| `authorder/integration/loan-integration.edl` | 69-72 / 83-85 / 96-107 / 134-140 / 151-158 / 183-190 / 202 / 208-218 | 35 | 创建编排、状态与端口 |
| `authorder/integration/loan-integration.edl` | 250-252 `on submittedForApproval` | 2 | 事件监听器 |
| `authorder/approval-process.edl` | 47-53 process `resolveApprover`；100-107 service `startApproval` | 11 | process 不接受 requires |
| `reimbursement/integration/reimbursement-integration.edl` | 69-70 / 86-87 / 98 / 108/115 / 125-126 / 132-134 / 140-142 / 147-148 / 164-169 / 182 / 191-193 / 199-208 / 217 / 229 / 241-246/267 / 280-281 / 296-304 / 324-339/348/351 | 55 | 服务编排与跨对象 |
| `reimbursement/integration/reimbursement-integration.edl` | 411 / 419-420 / 449 监听器 | 4 | 事件监听器 |
| `reimbursement/approval-process.edl` | 43-44 process；98-100 service | 5 | 同上 |

### C2 普通 `op`（非 input，100 条；复核见 §4.5）

标 **§4.5** 的行为状态变更 op，将随批次 C 改为 `command + input`，不再属于最终保留清单。

| 文件 | 宿主 | 条数 | 说明 |
|---|---|---|---|
| `organization/duty.edl` | 24-25 `reassign`；55-58 `assign` | 2 + 3 | `reassign` → §4.5.4 新增状态机；`assign` 解析+委托保留 |
| `organization/organization.edl` | 144/151 `EmployeeDAO` 的 op（更新收款账户、离职） | 2 | 业务键解析后判空，委托实体命令 |
| `authorder/expense-application.edl` | `replaceDraftContent` 35-38；`markSubmitted` 48-49 | 6 | §4.5.3 为 ApplicationProposal 新增状态机 |
| `authorder/expense-application.edl` | `initializeProposal` 82-83；`openRevision` 95；`markEffective` 105-110；`replaceCurrentProposal` 116-119 | 2 + 10 | 基类协作 op，见 Q8；初始化属创建例外 |
| `authorder/expense-application.edl` | 126-131 `receivingAccountSnapshot`；149-150 `recordAbandoned` | 5 + 2 | 快照计算保留；留痕见 Q8 |
| `accessctl/accctk.edl` | 69 `checkAccountability` | 1 | 私有 ref 校验，保留 |
| `reimbursement/reimbursement.edl` | 202 `assertDraft`；230 `assertAdvanceDraft`；240 `voidEmptyDraftBySystem` | 2 + 1 | 前两条只读保留；系统作废 → §4.5.1 |
| `reimbursement/reimbursement.edl` | 211-216 `refreshDirectFiling` | 5 | §4.5.1 转 `draft` input |
| `reimbursement/reimbursement.edl` | 252-260 `addLine`；269/272 `selectEvidence`；283/287 `pairEvidence`；299 `unpairEvidence`；317 `removeLine`；327 `voidEntry` | 14 | §4.5.1 全部转 `draft` input |
| `reimbursement/reimbursement.edl` | 373-377 `assertEvidenceSnapshot`；383 `selectedEvidence`；389-392 `bindSourceApplication` | 5 + 3 | 私有快照校验保留；绑定 → §4.5.1 |
| `reimbursement/reimbursement.edl` | 399-451 `assertSubmittable` | 22 | 提交门禁收集器（含端口，只读），保留 |
| `reimbursement/reimbursement.edl` | 725-730 `requireReceivingAccount` | 5 | 查询 op，保留 |
| `fundexecution/fund-execution.edl` | 376-382 `requireActiveById`；548 `candidatesFor` | 3 | 查询 op，保留 |
| `external/external-stub.edl` | 232/244-246/258-262/270-271 | 9 | 外部系统端口桩，非领域实体，保留 |

### C3 唯一性 / 跨对象存在性 / 路径特定创建门禁（15 条）

| 文件:行 | 断言 | 说明 |
|---|---|---|
| `organization/duty.edl:39` | 职责已有指定员工 | `findByCode` |
| `organization/organization.edl:130` | 工号已存在 | `findByEmployeeId` |
| `expenseaccount/expense-account.edl:147` | 同一申请至多一个往来账户 | `findByApplication` |
| `external/external-stub.edl:131` | 成本中心编码已存在 | `findByCode` |
| `external/external-stub.edl:246/271` | 占用/消耗凭证号已存在 | DAO 查询 |
| `accessctl/accctk.edl:183` | 主体已绑定其他账号 | `findByAccountability` |
| `accessctl/accctk.edl:405/436/449` | 账号/角色/资源编码已存在 | DAO 唯一性 |
| `authorder/approval-process.edl:107` | 该轮次已有审批流程 | `approvalOf` |
| `reimbursement/approval-process.edl:100` | 该单已有待审批流程 | `pendingApprovalOf` |
| `reimbursement/integration/reimbursement-integration.edl:246` | 同申请存在其他活动报销单 | `activeOtherThan` |
| `reimbursement/reimbursement.edl:714/776` | 费用申请非空 | 仅该创建路径要求；共享 `start` 会把直报草稿一并卡住 |

### C4 ref-resolve / 端口组合（14 条；advance `submit` 8 条属 §2-C，loan 6 条属 C1）

| 文件:行 | 断言 | 说明 |
|---|---|---|
| `authorder/advance-application.edl:118-134` | 员工档案、工号、可选归属、额度、单笔/未核销笔数与金额、审批职责 | 需 `ref-resolve` 后再查端口；契约禁止 ref-resolve/ref 成员 |
| `authorder/integration/loan-integration.edl` 多处 | 放款状态、方案冻结、活动账户/交易唯一 | 服务编排的跨对象状态 |

### C5 无状态机实体（38 条，其中 dao 编号/占用唯一性归 C3）

| 文件:行 | 宿主 | 说明 |
|---|---|---|
| `organization/duty.edl:36-39` | `DutyAssignmentDAO.^create` | DutyAssignment 无 behavior；39 唯一性归 C3 |
| `fundexecution/fund-execution.edl:332-335` | `BankStatementBatchDAO.^create` | 无 behavior |
| `evidence/evidence.edl:195-196` | `CompanyRegistrationDAO.^create` | 无 behavior |
| `authorder/expense-application.edl:179-180/191-193/204-205` | 三类 Transaction DAO | 无 behavior |
| `external/external-stub.edl:77-81/92-94/105-106/117-118/129-131/145-146/167-168` | 各 Fixture DAO / op | 测试数据构造器 |
| `reimbursement/reimbursement.edl:813-814` | `RecognitionTransactionDAO.^create` | 无 behavior |

### C6 创建前已使用参数（4 条，C1 子集）

| 文件:行 | 断言 | 说明 |
|---|---|---|
| `authorder/integration/loan-integration.edl:69/83` | `employee` 非空 | create 前先 `ref-build` 与取快照 |
| `reimbursement/integration/reimbursement-integration.edl:164-165` | `employee` / `application` 非空 | create 前先取生效方案与活动单查询 |

## 6. 可删的纯重复断言（非迁移，需确认）

| 文件:行 | 断言 | 已由谁覆盖 |
|---|---|---|
| `fundexecution/integration/fund-integration.edl:49/61/86` | 金额为正 | `FundArrangement.start.requires.amountPositive` |
| `fundexecution/integration/fund-integration.edl:51` | 退款对方账号非空 | `FundArrangement.start.requires.counterpartyFilled` |
| `reimbursement/integration/reimbursement-integration.edl:297/304` | 补付金额正、收款账号非空 | 同上 |
| `reimbursement/reimbursement.edl:652-657` | 5 条字段非空/金额正 | ExpenseEntry 全局 invariant `details`（批次 A 再叠加 start 门禁） |
| `accessctl/accctk.edl:404` | accountId 非空 | Account 全局 invariant `identity` |

建议：A 批次实施时删除对应 DAO 断言；C1 中的服务层重复断言默认保留（提前失败、信息更贴近场景），如要求“一处规则一处定义”再删。

## 7. 开放问题（review 重点）

- ~~**Q1（C2）**~~：变更型 op 已统一收敛为 `command + input`（§4.5），批次 C 已实施。
- **Q2（C3）**：`bindAccountability` 的主体唯一性、审批在办唯一性是否改用 `requires using <DAO>`？代价是整块变为仅后端规则；建议保留 Assert。
- **Q3（C4）**：advance `submit` 的额度/未核销门禁是否计划新增一个端口方法（接收 ref 契约而非员工实体），使其可进入 `requires using`？当前无此接口，建议保留。
- **Q4（C1/§6）**：服务层与 `start.requires` 重复的断言是否删除？建议保留。
- **Q5（A）**：ExpenseEntry / Account 的 `start.requires` 与既有全局 invariant 重复，是否接受“双保险”？建议接受（注册前拦截）。
- **Q6（C5）**：external-stub fixtures 是否允许无状态机、继续用 Assert？建议保持。
- **Q7（B）**：§4 末尾四项编译待验证点若失败，回退为 Assert。
- **Q8（§4.5.5）**：基类 ExpenseApplication 不引入状态机、保留四个协作 op（仅由子类 input 调用），
  还是把 body 下沉到两个子类 input（重复约 10 行/子类）？建议前者。
- ~~**Q9（§4.5.1）**~~：已采纳并落地——`addLine` 合并为 `input addLine(entry, reimburseAmount)`，
  测试与调用方补金额（`entry.amount`）。

## 8. 实施步骤与验证

1. ~~**语法探针**~~：已由批次 A/B 实编译验证——状态谓词、静态工具、`getId`、集合谓词、
   `this` 引用与 `on` 输入参数均通过 `edl-compiler.jar`（156 项测试全绿）。
2. ~~**批次 C（状态机补齐，§4.5）**~~：已完成——ReimbursementOrder 11 个变更 op、ExpenseEntry
   两个委托包装、ApplicationProposal / DutyAssignment 两个新状态机；`addLine` 按 Q9 合并。
   探针结果：ref 契约身份成员不能进 `requires`，`bindSourceApplication` 2 条身份断言保留 body。
   `domain/build.sh` 156 项全绿；`app/web` 受影响控制器测试 8 项全绿。
3. ~~**批次 A**~~：已完成——ExpenseEntry 6 条 + Account/Role/Resource 各 1 条进 `start.requires`，DAO 字段断言已删。
4. ~~**批次 B1–B7**~~（fundexecution / authorder）：已完成。
5. ~~**批次 B8–B10**~~（reimbursement）：已完成。
6. ~~**批次 B11–B15**~~（accessctl）：已完成。
7. **回归**：`domain/build.sh` 全绿（2026-12-05 基线 156 项）。
8. 不改 spec/design 文档；C2 中除 §4.5 外的只读 op 不动。

## 9. 风险

- `requires` 抛 `ValidationException` 与 `Assert` 的异常类型/消息一致；状态机入口的非草稿操作
  改抛 `InvalidStateException`。现有测试未断言这几处的异常类型，156 项全绿。
- 批次 C 后 `abandon` 统一承担清理与作废留痕；测试与 `app/core` 的 `abandonBy` 调用已改为
  `abandon(name, new Date(), reason)`。
- 带 `requires` 的 input 在 body 之前判定，原 Assert 在 `val` 声明之后；若规则引用局部 `val`，需改写为属性路径（本计划已按属性路径给出）。
- `matchGroup.isActive` 当前与 `BaseModelObject.isActive()`（逻辑删除标志）同名覆盖，属既有语义冲突；本次只把它放进契约条件，不改变其生成行为。
