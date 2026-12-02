# 测试轮次问题台账（2026-12-01 起）

> 本轮为手工测试，问题先记录、最后统一修改。本台账是**工作清单**，不是需求正文：每条问题定稿后，需求变更回写对应用例，裁决按 [decisions](../../doc/decisions/README.md) 另行编号。
> 权威链：业务事实 → doc → spec → model。**未裁决的内容不进入建模与实现**，台账中以「待裁决」标记并阻塞对应修改。
> 记录格式：现象 → 证据（现状核对）→ 裁决 → 影响面 → 修改计划。

## 处理约定

1. 用户口述的问题按 `#N` 编号追加，编号不复用、不重排。
2. 每条先做只读核对，把「现象是 UI 缺失还是需求缺口」先判清楚，再谈改法。
3. 涉及业务口径的判断先挂裁决，用户答复后回填「裁决」小节。
4. 全部条目录入并裁决完毕后，按文末「修改计划」的批次顺序统一实施。

---

## #1 申请单缺少出差计划时间段，消费与发票无法校验

### 现象

申请时没有要求填写出差计划的时间段；该区间是消费记录与发票合规校验的依据。

### 证据（只读核对）

| 环节 | 现状 | 结论 |
|---|---|---|
| 备用金申请表单 | 只有「公务事由 / 申请金额 / 费用归属 / 收款账户」四项（[AdvanceApplicationsPage.tsx:314](../../../app/web/ui/src/pages/AdvanceApplicationsPage.tsx#L314)） | 无时间段字段 |
| 需求 UC-01-01 | 主流程步骤 1 只列「事由、费用归属、申请金额及收款资料」（[UC-01-01:58](../modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md#L58)） | 需求本身缺该事实 |
| 模型 `domain/src/model` | 全库检索「出差 / 计划」零命中；`ApplicationProposal` 只有 `purpose`、`costCenter`、`draftedAt`、`submittedAt`（[authorder.edl:358](../../src/model/authorder/authorder.edl#L358)） | 无对应概念与字段 |
| 消费登记 | 有消费时间 `occurredAt`（精确到分钟），只校验必填与金额为正（[reimbursement.edl:81](../../src/model/reimbursement/reimbursement.edl#L81)、[UC-02-01:51](../modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md#L51)） | 无区间比对 |
| 票据准入 | 校验主体一致与「形态＋编号」查重，明确金额/日期不参与（[UC-16-01 §7](../modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md)） | 无开票日期区间校验 |

**判定**：不是前端漏一个字段，而是**需求缺口**——业务事实链上没有「出差期间」概念，下游两处校验无处可比。按权威链须自 `doc → spec → model → app` 补齐，不能只在前端加日期控件。

### 裁决

| 编号 | 裁决 | 确认时间 |
|---|---|---|
| R-1 | 出差计划时间段**必填** | 2026-12-01 |
| R-2 | 直报**同样必填** | 2026-12-01 |
| R-3 | 区间外的消费需**备注**；提交审批时由**审批人核准** | 2026-12-01 |
| R-4 | 发票**不做区间校验**：开票日期只作展示参考，不设门槛、不产生「超期发票」概念 | 2026-12-01 |
| R-5 | 时间段**按日期记录，含首尾两天**；与分钟级消费时间比对时按自然日展开 | 2026-12-01 |
| R-6 | 核准落地为**批准即默认核准越界项**，越界行清单在审批待办中可见；不新增审批动作，驳回退回修改 | 2026-12-01 |

### 规则定稿（依据 R-1～R-6）

**字段落点**

| 单据 | 位置 | 备注 |
|---|---|---|
| 备用金申请 | 申请表单，与公务事由同区，必填 | 提交时随方案冻结；驳回修订可改（新方案） |
| 直报 | 直报填报步骤 2（[UC-02-03 §5](../modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md)） | 补报沿既有申请**只读** |

**校验链**

1. 消费登记：消费时间落在区间内 → 直接保存；落在区间外 → 允许保存但**备注必填**，行级留痕「超期」。区间按日期含首尾判定（R-5）。
2. 提交门禁：新增「区间外消费行必须有备注」，缺失则按 V3 阻断提交并定位到具体行。
3. 审批：越界消费行清单在审批待办中列出；**批准即视为连同越界项一并核准**（R-6），驳回退回修改。
4. 发票：**不设区间校验**（R-4）。票据准入现有规则（主体一致、形态＋编号查重）不变；开票日期仅在界面展示，不参与准入、勾稽或提交门禁。

### 待裁决

本轮无遗留待裁决项，Q-1～Q-3 已于 2026-12-01 全部确认并转为 R-4、R-5、R-6。

| 编号 | 原问题 | 结论 |
|---|---|---|
| Q-1 | 发票按哪个日期校验 | 不校验，仅展示参考（R-4） |
| Q-2 | 区间粒度 | 按日期含首尾两天（R-5） |
| Q-3 | 「审批人核准」如何落地 | 批准即默认核准，越界清单可见（R-6） |

### 影响面（与既有裁决的交互）

- **方案版本**：区间随方案冻结；驳回修订须复制到新方案（[REV-EXP-20](../../doc/decisions/2026-11-15-expense-application-proposal.md)），旧方案保留原区间不改写。
- **费用申请单不按类别分支**：区间属两类申请共同事实，落点应为申请方案而非备用金形式（[REV-EXP-24](../../doc/decisions/2026-11-15-form-polymorphic-behavior.md)）。
- **报销草稿自动预建**：预建草稿需能取到区间以支撑消费登记校验（[REV-EXP-55](../../doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）。
- **消费归属唯一**：消费区间校验以所属报销单所引用申请的区间为准（[REV-EXP-51](../../doc/decisions/2026-11-30-expense-entry-belongs-to-order.md)）；跨单改挂待评审时需一并考虑（[UC-02-01 §8](../modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md)）。

---

## 修改计划

按权威链分七批，前一批定稿后才动下一批。S0 已完成，S1 起为待实施。

### S0 补齐裁决（前置）· 已完成 2026-12-01

Q-1～Q-3 已答复并固化为 R-4、R-5、R-6；R-1～R-3 于同日确认。六条裁决构成本条修改的唯一依据，实施中若发现与既有裁决冲突，先回报再动手。

### S1 需求（spec）

| 文件 | 改动 |
|---|---|
| [UC-01-01 备用金申请](../modules/module-01-expense-authorization/use-cases/UC-01-01-备用金申请.md) | 步骤 1 增加时间段；§3 前置条件；§7 增加必填、随方案冻结、按日期含首尾（R-5） |
| [UC-02-03 直报填报](../modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md) | 步骤 2 增加时间段（R-2）；步骤 5 提交门禁增加越界行备注项；补报只读口径 |
| [UC-02-01 消费登记](../modules/module-02-reimbursement/use-cases/UC-02-01-消费登记.md) | 步骤 1/2 增加区间判定与备注必填；§7 增加越界规则；§8 记录与跨单改挂的关系 |
| [UC-02-02 报销填报与结算](../modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md) | §7 与提交门禁同步越界行规则（UC-02-03 步骤 5 引用此处，保持单一家） |
| [UC-16-01 收票与校验准入](../modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md) | 在 §7 明确记录「开票日期不参与准入校验，仅界面展示」（R-4）；**不新增任何门槛** |
| [cross-cutting/expense-application-policy.md](../cross-cutting/expense-application-policy.md) | 若时间段被判定为两类申请共用约束，规则正文放此处，用例只引用 |

纪律：每类事实只有一个家，越界判定规则不在此三处并行演化，以 UC-02-02 §7 为正文，其余引用。

### S2 领域模型（UML）

在 `domain/design/modules/` 下对应模块的 `.puml` 中：

- 申请方案增加「出差计划时间段」值对象（起止日期，R-5），与 `purpose`、`costCenter` 并列，体现**两类申请共用**；
- 消费登记图标注「区间判定」为登记时校验，不新增状态；越界为行级标记而非独立状态；
- 审批图**不新增动作**：批准沿用现有迁移，越界清单属于待办展示内容，不是新的状态分支（R-6）。

只改 `.puml` 源，再跑 `domain/design/uml/` 的渲染脚本。

### S3 EDL 模型

| 文件 | 改动 |
|---|---|
| [authorder.edl](../../src/model/authorder/authorder.edl) | `ApplicationProposal` 增加时间段字段与必填断言；`replaceContent` 签名与校验同步；两类形式不各自持字段 |
| [reimbursement.edl](../../src/model/reimbursement/reimbursement.edl) | `ExpenseEntry` 增加越界标记与备注；`^create` / `replaceDetail` 增加区间校验入参；提交门禁增加越界行备注校验 |
| [evidence.edl](../../src/model/evidence/evidence.edl) | **不改**：R-4 明确发票不设区间校验，票据准入规则保持原样 |

注意：生成物在 `domain/target/*-edl-gen/`，不手改；变更后重跑 [edl-verify] 流程。

### S4 应用层

| 层 | 改动 |
|---|---|
| 页面 | [AdvanceApplicationsPage.tsx](../../../app/web/ui/src/pages/AdvanceApplicationsPage.tsx) 申请表单加时间段（必填校验）；[DirectFilingEditorPage.tsx](../../../app/web/ui/src/pages/DirectFilingEditorPage.tsx) 直报步骤 2 同款；补报态只读 |
| 消费登记 | 明细区显示区间外标记与备注必填提示；提交前预校验并定位行 |
| 审批 | [TodoCenterPage.tsx](../../../app/web/ui/src/pages/TodoCenterPage.tsx) 待办详情列出越界行清单，供审批人核准（R-6）；不新增审批动作按钮 |
| 发票 | 票据列表与详情展示开票日期，仅作参考，不做阻断提示（R-4） |
| API | `app/web/ui/src/api/` 对应 DTO 增加字段；`app/web/server` 命令与查询透传 |

### S5 测试

| 层 | 改动 |
|---|---|
| 模型单测 | `domain/src/test/model/`：方案区间必填、冻结与驳回修订复制、消费区间判定、越界备注门禁 |
| 验收测试 | `domain/src/test/acceptance/`：UC0101（申请含区间）、UC0201（区间外消费带备注）、UC0203（直报区间与门禁）三类各补主流程与已确认变体；UC1601 **不新增**用例场景，仅确认既有准入不受影响 |
| 锚点 | 新增/修改的测试注释挂到用例号、步骤号与 R-1～R-6 |

### S6 验证

1. `cd domain && ./build.sh` —— 生成、编译、跑已接入测试。
2. `cd app/web/ui && npm run build`，`dist/` 拷入 `app/web/server/src/main/resources/static/`，仓库根 `mvn package`。
3. `scripts/rmb-dev.sh restart`，按本轮测试步骤回归 #1。
4. 核对 `git diff` 中 design / model / spec 三者追溯一致：领域模型的每个新概念在 EDL 有落点，EDL 的每条新约束在用例有出处。

### 批次依赖

```
S0（已完成）──► S1 ──► S2 ──► S3 ──► S4
                      └────► S5（随 S3 同批）
                                  └──► S6
```

S2 与 S1 可并行起草，但评审顺序仍以 S1 定稿为准。

---

## 条目索引

| 编号 | 标题 | 裁决 | 状态 |
|---|---|---|---|
| #1 | 申请单缺少出差计划时间段，消费与发票无法校验 | R-1～R-6 已确认，无遗留裁决 | 待实施（S1～S6） |
