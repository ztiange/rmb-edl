# 步骤 13 遗留清单

- 记录日期：2026-11-23。
- 来源：步骤 13 活动图 review、两条全链 case 走查与回归（[walkthrough-evidence.md](walkthrough-evidence.md)）；对应 [rollout 计划步骤 13](../app-rollout-plan.md) 验收项「遗留 TODO 清单成文」。
- 维护：只列未完成或待裁决事项；已核销项保留在文末备查，不在此重复跟踪。

## 1. 可用性（不影响正确性）

| 编号 | 事项 | 现状 | 处理建议 |
|---|---|---|---|
| A-1 | 1440 宽视口下右侧固定「操作」列遮挡内容：资金办理已匹配的匹配净额/流水/确认列、审批工作台轮次/提交时间、备用金结清方向列；下拉选项文本截断（观察 O5） | 已知未修；不影响节点判定 | 随步骤 14 前后做一轮列表页 UI 收敛，统一列宽与横向滚动策略 |
| A-2 | 已匹配行仍显示「解除匹配」入口（观察 O6） | 后端拒绝已用于收付登记的匹配解除，入口未按可用性隐藏 | 按匹配状态隐藏或置灰入口 |

## 2. 验证缺口

| 编号 | 事项 | 现状 | 归属 |
|---|---|---|---|
| V-1 | 备用金补付方向（V2，报销 > 借款形成负余额）页面级走查未执行 | 备用金填报路径已联通、条件具备；领域验收 `UC0103AdvanceSettlementAcceptanceTest` 与 `FundConfirmationControllerTest` 已覆盖 | 下一轮走查补录截图证据 |
| V-2 | 权限矩阵走查（各角色可见与可做）未成文 | 步骤 13 未执行；仅在 M1–M7 历史演示中零散覆盖 | 步骤 13 补验收时执行并成文 |
| V-3 | 失败路径抽样未成文 | 步骤 13 未执行；失败变体由自动化验收承担 | 同上，抽样若干失败路径在页面复验 |
| V-4 | 解除匹配与收付登记并发未压测 | 仅依赖事务内双方前置校验互斥 | 评估是否补并发测试，不阻断本期 |

## 3. 待裁决（业务，未决前不实现）

| 编号 | 事项 | 现状 | 来源 |
|---|---|---|---|
| D-1 | 报销限额数据口径（按员工/费用类型/成本中心/期间返回）与超标处置（V9 下调之外是否阻断或审批标记） | 来源已裁决为外部费控系统、与预算桩同接口；口径未决，门禁未实现 | [REV-EXP-49](../../domain/doc/decisions/2026-11-23-external-budget-and-limit-interface.md)、UC-02-02 §8 |
| D-2 | 确认持续不成立时的处置（退回待声明 / 升级人工） | 现状保留重试；需先补 doc 理解手续费扣减、部分到账实务及差额承担 | UC-13-02 §8 |
| D-3 | 已登记收付后的错配纠正 | 直接解除已禁止；纠正路径归属已确定并入 UC3 核算与关账 | UC-13-02 §8 |
| D-4 | 接入真实预算系统时的冻结/消耗接口口径 | 本期桩只登记消耗事实、不扣可用预算、不做冻结转消耗关联 | [REV-EXP-49](../../domain/doc/decisions/2026-11-23-external-budget-and-limit-interface.md) |
| D-5 | 外币公司账户与多币种流水 | V4 口径为本期仅人民币；扩展需改账户登记格式、解析与匹配 | [REV-EXP-48](../../domain/doc/decisions/2026-11-23-statement-import-currency-and-parse-failure.md) |

## 4. 工程

| 编号 | 事项 | 现状 | 处理 |
|---|---|---|---|
| E-1 | lang-edl `signal`→`event` 迁移未做 | 2026-11-23 核对：7 个模型文件已无 `signal` 声明，按默认查找顺序的编译器构建 domain 151 项全通过 | 迁移已完成，待确认后核销 |
| E-2 | `domain/tools` 固定工具链去留 | 2026-12-07 起编译器钉在 `domain/edl-compiler.version`：`~/.m2` 里的正式版坐标 `edu.fudan.lang.edl:edl-compiler:<version>`，锚点含 sha256 与来源 commit；`domain/build.sh` 只认 `COMPILER` 显式覆盖或这份坐标，缺失/不符即失败，不再读 `tools/` 也不回退到别的 checkout 的构建产物 | 已处理；`domain/tools/` 下残留 jar 不再被读取，可删 |

## 5. 已核销（备查）

- O1 备用金报销审批「公务事由/费用归属」显示 `-`：已修复（`ReimbursementApprovalController.toDto` 回查申请生效方案），重建后重跑 case2 复验。
- O2（V5 状态措辞）、O3（方向标签）、O4（出纳退款入口暂缓）、O7（开发快捷登录）：符合已确认裁决，非缺陷。
- 步骤 6 遗留：V2 解析失败与 V4 异币口径已裁决（[REV-EXP-48](../../domain/doc/decisions/2026-11-23-statement-import-currency-and-parse-failure.md)）；步骤 6 浏览器走查由步骤 13 全链 case 覆盖。
- Q5（预算桩口径）、Q8（限额来源）：已裁决（[REV-EXP-49](../../domain/doc/decisions/2026-11-23-external-budget-and-limit-interface.md)）。
- 解除资金匹配角色分配：已裁决默认授给「出纳」角色（[REV-EXP-50](../../domain/doc/decisions/2026-11-23-release-match-default-role.md)）。
