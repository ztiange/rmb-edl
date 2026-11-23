# 步骤13 活动图 × 系统截图取证审阅

> 目的：以两张已评审的活动图（[正常直报流程](direct-reimbursement-activity.svg)、[正常备用金模式（多次报销 + 退款）](advance-multi-settlement-activity.svg)）为基准，逐节点核对当前实现的正确性。凡涉及 UI 的节点给出 Playwright 实拍截图（一个节点一张或多张）；不直接在 UI 呈现的系统步骤给出文字说明与可观察的旁证。
>
> 结论摘要：两图全部节点均有证据且与实现一致；走查中发现 1 处真实缺陷（备用金报销单在审批工作台缺失公务事由/费用归属），已修复并用新库重跑图 2 复验。未发现与活动图冲突的业务行为。

## 1. 环境与可复现

| 项 | 取值 |
|---|---|
| 代码基线 | `d2f109f` + 本轮修复（`ReimbursementApprovalController` 审批视图回查申请生效方案） |
| 构建 | `cd app && mvn -q package -DskipTests`，jar 重建于 2026-11-22 23:03 |
| 数据库 | 全新 HSQLDB 文件库 `app/data/walk2db`（图 2 复验用全新库；种子见 `app/dev/DevSeed`，仅 `!prod`） |
| 启动 | `java -jar target/rmb-app.jar --server.port=8085 "--db.url=jdbc:hsqldb:file:data/walk2db;shutdown=true"`（工作目录 `app/`） |
| 浏览器 | Playwright（`NODE_PATH=/Users/zhangtiange/node_modules`），视口 1440×900，整页截图 |
| 脚本 | `app/data/walkthrough/scripts/case1-direct.mjs`（14 步）、`case2-advance-multi.mjs`（24 步 / 44 张） |
| 日志 | `app/data/walkthrough/logs/case1.jsonl`（14 step-ok）、`case2.jsonl`（24 step-ok；仅登录前 `/api/auth/me` 两条 401 属预期） |
| 账号 | E1001 张三（报销经办，本 case 的申请人/借款员工）、E1002 李四（费用审批人 + 出纳） |

重建数据步骤（非幂等，重跑必须换库）：停 8085 → 归档 `app/data/walk2db.*` → 归档旧截图/日志 → 启动新库 → 跑脚本。本轮归档目录已随后续清理于 2026-11-23 移除。

**清理说明**：2026-11-23 按用户要求删除前序验证内容——M1–M7 演示产物（`app/data/demo`）、失败轮次归档（`app/data/archive`）、`demo-db`/`devdb` 与旧日志；仅保留最后两轮走查证据（下方截图、脚本、日志）与[两份 slide](deck/s13-direct-reimbursement.pdf)（[直报](deck/s13-direct-reimbursement.pdf)、[备用金多次冲账](deck/s13-advance-multi-settlement.pdf)）。本轮当时无提交。

截图根目录：图 1 `app/data/walkthrough/shots/case1/`，图 2 `app/data/walkthrough/shots/case2/`。下表「证据」列按 `NN-名称.png` 引用。

## 2. 图 1：正常直报流程（整单填报一次提交 → 审批认账 → 补付结清）

图内金额链：报销 800 → 公司欠款 800 → 补付 800 → 往来 0 → 报销单结清。

| 节点 | 泳道 | 图内动作 | 证据 | 结论 |
|---|---|---|---|---|
| `st` | 员工 | 开始 | [01-a1-employee-menus.png](../../app/data/walkthrough/shots/case1/01-a1-employee-menus.png) | 符合 |
| `a1` | 员工 | 发起直报填报，建立草稿（UC-02-03 步1） | [01](../../app/data/walkthrough/shots/case1/01-a1-employee-menus.png) 菜单入口；[02-a1-filing-list.png](../../app/data/walkthrough/shots/case1/02-a1-filing-list.png) 列表；[03-a2-create-modal.png](../../app/data/walkthrough/shots/case1/03-a2-create-modal.png) 新建弹窗 | 符合 |
| `a2` | 员工 | 填写公务事由与费用归属（步2） | [03-a2-create-modal.png](../../app/data/walkthrough/shots/case1/03-a2-create-modal.png)（事由、费用归属 CC-RD-PLATFORM、金额 800） | 符合 |
| `s1` | 系统 | 从人员主数据取得收款账号与户名（步2） | [04-s1-editor-apply-info.png](../../app/data/walkthrough/shots/case1/04-s1-editor-apply-info.png) 收款账号/户名只读呈现 | 符合（说明见 §3.1） |
| `d0` | 系统 | 收款资料完整且户名一致？（V4 旁路） | [04](../../app/data/walkthrough/shots/case1/04-s1-editor-apply-info.png) 正常分支成立 | 正常分支符合；V4 不展开（§3.2） |
| `a3` | 员工 | 登记消费 800、收票准入、确认金额、保存明细（步3 / §5.1） | [05-a3-register-entry-modal.png](../../app/data/walkthrough/shots/case1/05-a3-register-entry-modal.png) → [06-a3-entry-saved.png](../../app/data/walkthrough/shots/case1/06-a3-entry-saved.png) → [07-a3-invoice-modal.png](../../app/data/walkthrough/shots/case1/07-a3-invoice-modal.png) → [08-a3-invoice-admitted.png](../../app/data/walkthrough/shots/case1/08-a3-invoice-admitted.png) → [09-a3-add-line-modal.png](../../app/data/walkthrough/shots/case1/09-a3-add-line-modal.png) → [10-a3-line-saved.png](../../app/data/walkthrough/shots/case1/10-a3-line-saved.png) | 符合 |
| `s2` | 系统 | 征召校验 → 排他占用（§7.1） | [10](../../app/data/walkthrough/shots/case1/10-a3-line-saved.png) 明细成立后可提交；占用规则由后端门禁（§3.3） | 符合（后端，§3.3） |
| `a4` | 员工 | 一次提交整单（步4） | [11-a4-draft-saved.png](../../app/data/walkthrough/shots/case1/11-a4-draft-saved.png) → [12-a4-submit-confirm.png](../../app/data/walkthrough/shots/case1/12-a4-submit-confirm.png) | 符合 |
| `d1` | 系统 | 提交门禁通过？（步5，V3 旁路） | [12](../../app/data/walkthrough/shots/case1/12-a4-submit-confirm.png) → [13](../../app/data/walkthrough/shots/case1/13-s3-submitted.png) 同成功 | 正常分支符合；V3 不展开（§3.4） |
| `s3` | 系统 | 同成败登记：申请生效、开零余额往来户；报销单提交生效（步6） | [13-s3-submitted.png](../../app/data/walkthrough/shots/case1/13-s3-submitted.png) 提交 toast + banner「申请编号 1」 | 符合（§3.5） |
| `p1` | 审批人 | 报销审批：整单批准（步5） | [14-p1-approval-inbox.png](../../app/data/walkthrough/shots/case1/14-p1-approval-inbox.png) → [15-p1-approve-modal.png](../../app/data/walkthrough/shots/case1/15-p1-approve-modal.png)「批准并认账」 | 符合 |
| `s4` | 系统 | 登记批准，报销单生效＝公司认账（步6） | [16-s4-approval-done.png](../../app/data/walkthrough/shots/case1/16-s4-approval-done.png) | 符合 |
| `s5` | 系统 | 认账：形成公司欠款（往来 0 → −800）；`e1` 预算消耗 800 | [17-s4s5-recognized.png](../../app/data/walkthrough/shots/case1/17-s4s5-recognized.png) 已认账 800 | 符合（预算侧为后端，§3.6） |
| `s6` | 系统 | 往来余额 −800 < 0 → 补付段（步8） | [18-s7-arrangement-pending.png](../../app/data/walkthrough/shots/case1/18-s7-arrangement-pending.png) 自动出现待办理付款 | 符合 |
| `s7` | 系统 | 形成补付安排 800，收款人＝员工、账户沿申请快照（步9） | [18](../../app/data/walkthrough/shots/case1/18-s7-arrangement-pending.png) 行内收款人/账号/金额/方向 | 符合 |
| `c1` | 出纳 | 网银补付后声明「已办理」→ 待匹配（步10） | [19-c1-declare-modal.png](../../app/data/walkthrough/shots/case1/19-c1-declare-modal.png) → [20-c1-declared-pending-match.png](../../app/data/walkthrough/shots/case1/20-c1-declared-pending-match.png) | 符合 |
| `c2` | 出纳 | 导入补付流水并发起匹配（步11 / UC-13-01/02） | [21-c2-import-preview.png](../../app/data/walkthrough/shots/case1/21-c2-import-preview.png)（共 1 行预览）→ [22-c2-import-batch.png](../../app/data/walkthrough/shots/case1/22-c2-import-batch.png) | 符合 |
| `s8` | 系统 | 流水匹配成立（金额一致），安排标记已匹配（UC-13-02） | [23-s8-match-candidates.png](../../app/data/walkthrough/shots/case1/23-s8-match-candidates.png) → [24-s8-matched.png](../../app/data/walkthrough/shots/case1/24-s8-matched.png) 净额 800、已匹配 | 符合 |
| `s9` | 系统 | 登记补付，往来余额归零（−800 + 800 = 0）（步12） | [25-s9s10-settled-list.png](../../app/data/walkthrough/shots/case1/25-s9s10-settled-list.png) | 符合 |
| `s10` | 系统 | 报销单结清（直报无借款，不涉经济结清） | [25](../../app/data/walkthrough/shots/case1/25-s9s10-settled-list.png) → [26-s9s10-settled-detail.png](../../app/data/walkthrough/shots/case1/26-s9s10-settled-detail.png)（已结清；办理记录：申请编号 1、轮次 1） | 符合 |
| `en` | 系统 | 结束 | [26](../../app/data/walkthrough/shots/case1/26-s9s10-settled-detail.png) | 符合 |

## 3. 图 1 非 UI 步骤说明

**3.1 `s1` 收款资料取自主数据。** 直报新建弹窗中的收款账号 6222 0202 0000 1234、户名「张三」为只读字段，由后端按当前员工从其人员/银行账户主数据取得并写入直报草稿（截图 03/04 无手工输入项）。这与「员工不能自填收款账户」的需求一致。

**3.2 `d0` 收款资料门禁。** 后端校验收款资料完整且户名与员工一致，不通过则拒绝保存、不建快照、不开往来户（V4）。本次只走「是」分支；「否」属未确认/未展开变体，由自动化测试承担，未在本轮 UI 走查构造。

**3.3 `s2` 征召与排他占用。** 明细保存时后端校验消费主张有效、未被其他报销单占用、票据已准入且本人归属、票面合计 ≥ 报销金额、单内不重复征召，通过后形成排他占用（§7.1）。UI 可观察结果：明细保存成功（10）、票据显示「已准入」（08）；冲突路径（他单已占用）本轮未构造，由领域验收测试覆盖。

**3.4 `d1` 提交门禁。** 提交时以同一事务执行材料完整性门禁（明细非空、每行有票、金额与票面勾稽、直报信息完整）；通过才进入提交生效。截图 12→13 一步由「提交」直接到「待审批」且无草稿残留，符合整单一次提交；失败分支（V3 保持草稿）未构造。

**3.5 `s3` 同成败登记。** 直报提交在一个事务内完成三件事：成立直报费用申请（生效）、开零余额往来户、报销单提交生效并冻结材料、保留征召占用。UI 证据是提交 toast「已提交受理，方案冻结并进入审批」与 banner「报销单已引用备用金申请（申请编号 1）…」（13）；原子性本身为后端事务语义，未在 UI 制造半失败场景。

**3.6 `s4`/`s5` 批准即认账。** 审批动作只有「批准并认账」一种结果：登记批准时间与批准人，报销单进入 `effective`（已认账），同时由批准事件编排往来记账（公司欠款 −800，往来从 0 变 −800）与预算消耗（`e1`，预算 100000 中直接消耗 800，无冻结释放）。往来结果可在资金办理形成补付安排（18）及最终结清（25/26）中闭环观察；预算账面在演示 UI 无独立视图，本轮以领域验收测试为准确认，未以截图声称已验证。

**3.7 `s6` 差额方向判定。** 认账后系统按往来余额判定：−800 < 0 表示公司应补付员工，进入补付段并生成方向为「付款（企业→对方）」的资金安排（18）。方向标签与活动图「补付」措辞不同但语义一致（见 O3）。

**3.8 `s7` 补付安排。** 安排的收款人取报销单申请人（员工），收款账户沿申请/直报快照（6222… 张三），金额 800，方向付款。截图 18 展示 待办理 列表行，可对照 UC-02-02 步9。

**3.9 `s8` 匹配规则。** 出纳导入流水后，系统先尝试自动匹配，再提供人工匹配；匹配成立条件是同方向、金额一致（净额 = 同方向流水合计 − 反方向流水合计 = 安排金额）。截图 23 展示候选流水 WALK-PAY-800，24 展示「自动匹配成立，净额 800.00 CNY」且安排状态为已匹配。

**3.10 `s9`/`s10` 登记与结清。** 匹配成立后登记补付：往来 −800 + 800 = 0，报销单写入结清时间并进入 `settled`。UI 证据：资金办理已匹配（24）→ 报销列表「已结清」、详情办理记录含申请编号 1 与轮次 1（25/26）。

## 4. 图 2：正常备用金模式（借款 1000 → 两次报销冲借款 → 退款经济结清）

图内金额链：借款 1000 → 报销 500 → 余额 +500 → 报销 300 → 余额 +200 → 退款 200 → 0 → 经济结清。

| 节点 | 泳道 | 图内动作 | 证据 | 结论 |
|---|---|---|---|---|
| `st` | 员工 | 开始 | [01-a1-employee-menus.png](../../app/data/walkthrough/shots/case2/01-a1-employee-menus.png) | 符合 |
| `a1` | 员工 | 填写事由/归属、申请金额 1000、收款资料；保存草稿后提交（步1–3） | [01](../../app/data/walkthrough/shots/case2/01-a1-employee-menus.png) → [02-a1-advance-apply-list.png](../../app/data/walkthrough/shots/case2/02-a1-advance-apply-list.png) → [03-a2-advance-apply-modal.png](../../app/data/walkthrough/shots/case2/03-a2-advance-apply-modal.png)（只读收款 6222…张三、额度提示、费用归属 CC-RD-PLATFORM） | 符合 |
| `s1` | 系统 | 额度校验 + 预算占用 → 冻结材料、提交生效进入审批（步4）；`e1` 冻结部门预算 1000 | [03](../../app/data/walkthrough/shots/case2/03-a2-advance-apply-modal.png) 额度提示 → [04-a3-submit-popconfirm.png](../../app/data/walkthrough/shots/case2/04-a3-submit-popconfirm.png) → [05-a3-advance-submitted.png](../../app/data/walkthrough/shots/case2/05-a3-advance-submitted.png) 待审批 | 符合（预算侧为后端，§5.1） |
| `p1` | 审批人 | 事前审批：批准（步5） | [06-p1-advance-approval-inbox.png](../../app/data/walkthrough/shots/case2/06-p1-advance-approval-inbox.png) → [07-p1-advance-approve-modal.png](../../app/data/walkthrough/shots/case2/07-p1-advance-approve-modal.png)（全额批准 + 后果提示）→ [08-p1-advance-approved.png](../../app/data/walkthrough/shots/case2/08-p1-advance-approved.png) | 符合 |
| `s2` | 系统 | 登记批准，申请生效；形成放款安排（1000、收款人＝员工、方向＝付款）（步6–7） | [08](../../app/data/walkthrough/shots/case2/08-p1-advance-approved.png) → [09-s6-s7-awaiting-fund.png](../../app/data/walkthrough/shots/case2/09-s6-s7-awaiting-fund.png) 已生效/待放款 → [10-s7-disbursement-pending.png](../../app/data/walkthrough/shots/case2/10-s7-disbursement-pending.png) | 符合 |
| `c1` | 出纳 | 网银放款后声明「已办理」→ 待匹配；导入放款流水并发起匹配（步8–9） | [10](../../app/data/walkthrough/shots/case2/10-s7-disbursement-pending.png) → [11-s8-declare-modal.png](../../app/data/walkthrough/shots/case2/11-s8-declare-modal.png) → [12-s8-declared-pending-match.png](../../app/data/walkthrough/shots/case2/12-s8-declared-pending-match.png) → [13-c2-disburse-import-preview.png](../../app/data/walkthrough/shots/case2/13-c2-disburse-import-preview.png) → [14-c2-disburse-import-batch.png](../../app/data/walkthrough/shots/case2/14-c2-disburse-import-batch.png) | 符合 |
| `s3` | 系统 | 匹配成立 → 登记放款：往来 +1000（员工欠公司）、已放款、借款与欠款成立（步9–10） | [15-s9-match-candidates.png](../../app/data/walkthrough/shots/case2/15-s9-match-candidates.png) → [16-s10-disbursement-matched.png](../../app/data/walkthrough/shots/case2/16-s10-disbursement-matched.png) 净额 1000、已匹配 → [17-s10-application-disbursed.png](../../app/data/walkthrough/shots/case2/17-s10-application-disbursed.png) 已放款 | 符合（+1000 见 §5.2） |
| `a2` | 员工 | 创建报销单引用已放款申请；登记消费 500、收票、确认、保存、提交（步1–4 / §5.1） | [18-a1-advance-filing-list.png](../../app/data/walkthrough/shots/case2/18-a1-advance-filing-list.png) → [19-a1-first-filing-create-modal.png](../../app/data/walkthrough/shots/case2/19-a1-first-filing-create-modal.png)（借款 1,000.00 CNY）→ [20-a3-first-editor-apply-info.png](../../app/data/walkthrough/shots/case2/20-a3-first-editor-apply-info.png) → [21-a3-first-entry-saved.png](../../app/data/walkthrough/shots/case2/21-a3-first-entry-saved.png) → [22-a3-first-invoice-admitted.png](../../app/data/walkthrough/shots/case2/22-a3-first-invoice-admitted.png) Dev-INV-0101 → [23-a3-first-line-saved.png](../../app/data/walkthrough/shots/case2/23-a3-first-line-saved.png) 明细 500 → [24-a4-first-submit-confirm.png](../../app/data/walkthrough/shots/case2/24-a4-first-submit-confirm.png) → [25-s3-first-submitted.png](../../app/data/walkthrough/shots/case2/25-s3-first-submitted.png) | 符合 |
| `s4` | 系统 | 关联资格 + 征召 → 排他占用；门禁 → 提交生效、材料冻结（§7 / §7.1 / 步4） | [22](../../app/data/walkthrough/shots/case2/22-a3-first-invoice-admitted.png)、[23](../../app/data/walkthrough/shots/case2/23-a3-first-line-saved.png)、[25](../../app/data/walkthrough/shots/case2/25-s3-first-submitted.png) | 符合（后端，§5.3） |
| `p2` | 审批人 | 报销审批：整单批准（步5） | [26-p1-first-approval-inbox.png](../../app/data/walkthrough/shots/case2/26-p1-first-approval-inbox.png) → [27-p1-first-approve-modal.png](../../app/data/walkthrough/shots/case2/27-p1-first-approve-modal.png) | 符合（本轮修复点，见 O1） |
| `s5` | 系统 | 认账冲往来 500：1000 − 500 = +500；本张结清、借款留余额（步6–8 / V5）；`e2` 冻结转消耗 500 | [28-s4-s5-first-recognized.png](../../app/data/walkthrough/shots/case2/28-s4-s5-first-recognized.png)「已结清」 | 符合（V5 措辞见 O2） |
| `d1` | 系统 | 往来余额 > 0？ | [29-a1-second-filing-balance-500.png](../../app/data/walkthrough/shots/case2/29-a1-second-filing-balance-500.png) 选项「余额 500.00 CNY」→ 是 | 符合 |
| `a3` | 员工 | 同一申请再建报销单：消费 300、收票、确认、保存、提交（V5 / 步1–4） | [29](../../app/data/walkthrough/shots/case2/29-a1-second-filing-balance-500.png) → [30-a3-second-line-saved.png](../../app/data/walkthrough/shots/case2/30-a3-second-line-saved.png)（DEV-INV-0102，明细 300）→ [31-s3-second-submitted.png](../../app/data/walkthrough/shots/case2/31-s3-second-submitted.png) | 符合 |
| `s6` | 系统 | 征召 + 门禁 → 提交生效、材料冻结（§7.1 / 步4） | [30](../../app/data/walkthrough/shots/case2/30-a3-second-line-saved.png)、[31](../../app/data/walkthrough/shots/case2/31-s3-second-submitted.png) | 符合（§5.3） |
| `p3` | 审批人 | 报销审批：整单批准（步5） | [32-p1-second-approval-inbox.png](../../app/data/walkthrough/shots/case2/32-p1-second-approval-inbox.png) | 符合（O1） |
| `s7` | 系统 | 认账冲往来 300：500 − 300 = +200；本张结清、借款留余额 +200（步6–8）；`e3` 冻结转消耗 300 | [33-s4-s5-second-recognized.png](../../app/data/walkthrough/shots/case2/33-s4-s5-second-recognized.png) 两行明细均「已结清」 | 符合 |
| `d2` | 系统 | 往来余额 > 0？ | [34-s1-settlement-balance-200.png](../../app/data/walkthrough/shots/case2/34-s1-settlement-balance-200.png) 往来余额 +200.00、方向「员工需退款给公司」→ 是 | 符合 |
| `a4` | 员工 | 选择原备用金申请，发起结清（步1） | [34](../../app/data/walkthrough/shots/case2/34-s1-settlement-balance-200.png) → [35-s3-refund-initiate-modal.png](../../app/data/walkthrough/shots/case2/35-s3-refund-initiate-modal.png)（退款金额 200，收款公司示例公司，账号 9899…） | 符合 |
| `s8` | 系统 | 核验已放款、余额 +200 > 0；形成退款安排（200、方向＝员工向公司付款）（步2–3） | [35](../../app/data/walkthrough/shots/case2/35-s3-refund-initiate-modal.png) → [36-s4-refund-declare-modal.png](../../app/data/walkthrough/shots/case2/36-s4-refund-declare-modal.png)（声明弹窗含安排） | 符合 |
| `a5` | 员工 | 网银退款后对退款安排声明「已办理」→ 待匹配（步4–5）；`n1` 声明归借款员工本人 | [36](../../app/data/walkthrough/shots/case2/36-s4-refund-declare-modal.png) → [37-s5-refund-declared-pending-match.png](../../app/data/walkthrough/shots/case2/37-s5-refund-declared-pending-match.png)「已办理，待匹配」 | 符合（`n1` 见 §5.5） |
| `c2` | 出纳 | 导入退款流水并发起匹配（步6 / UC-13-01/02） | [38-c2-refund-import-preview.png](../../app/data/walkthrough/shots/case2/38-c2-refund-import-preview.png) → [39-c2-refund-import-batch.png](../../app/data/walkthrough/shots/case2/39-c2-refund-import-batch.png) | 符合 |
| `s9` | 系统 | 匹配成立 → 登记退款、冲减欠款，往来归零（200 − 200 = 0）（步6–7） | [40-s6-refund-pending-match.png](../../app/data/walkthrough/shots/case2/40-s6-refund-pending-match.png) → [41-s6-refund-candidates.png](../../app/data/walkthrough/shots/case2/41-s6-refund-candidates.png) → [42-s7-refund-matched.png](../../app/data/walkthrough/shots/case2/42-s7-refund-matched.png) 净额 200、已匹配 | 符合 |
| `s10` | 系统 | 登记原备用金经济结清（步8） | [43-s8-settlement-economically-settled.png](../../app/data/walkthrough/shots/case2/43-s8-settlement-economically-settled.png) 经济结清/两清/0.00 → [44-s8-application-economically-settled.png](../../app/data/walkthrough/shots/case2/44-s8-application-economically-settled.png) 申请「经济结清」 | 符合 |
| `en` | 系统 | 结束 | [44](../../app/data/walkthrough/shots/case2/44-s8-application-economically-settled.png) | 符合 |

## 5. 图 2 非 UI 步骤说明

**5.1 `s1` 额度校验与预算冻结。** 提交受理时后端校验申请金额在额度内（演示额度：单笔 1 万、未核销 3 笔 3 万，弹窗内展示），并冻结部门预算 1000（`e1`）；随后申请进入审批。UI 证据：弹窗额度提示（03）、提交受理确认（04）、状态变「待审批」（05）。预算账面在演示 UI 无独立视图，本轮不以此声称已验证，依据领域验收测试。

**5.2 `s3` 放款登记往来 +1000。** 放款流水匹配成立后，系统登记放款：往来账户余额 +1000（员工欠公司）、申请置为已放款、借款与欠款成立。放款瞬间的往来值在结清页列「往来余额」中可观察；后续两次冲账后该列显示 +200（34），结合 29 的「余额 500.00」构成 1000→500→200 的闭合链，与图内金额链一致。

**5.3 `s4`/`s6` 征召与门禁（备用金路径）。** 备用金报销单创建时只允许引用「已放款且未经济结清」的申请（选项 19/29），事由与费用归属沿申请定格、不可在报销单修改（填报页展示为只读）。消费主张与票据的征召/排他占用规则与直报一致；提交门禁通过后材料冻结、报销单进入待审批。冲突场景未在 UI 构造，由验收测试覆盖。

**5.4 `s5`/`s7` 认账冲账与 V5 分次语义。** 每次整单批准后：本张报销单立即「结清」（`settled`），往来按报销金额冲减（1000→500→200），借款申请仍保持「已放款」直到退款匹配完成（经济结清）。中间张不等待借款结清，这正是 V5「分次冲账、借款留余额」的实现语义；UI 中报销单行显示「已结清」而非「已认账」，与直报路径（先已认账、补付后结清）不同，属预期（O2）。

**5.5 `a5`/`n1` 退款声明归属。** 退款安排只能由借款员工本人声明「已办理」（后端门禁 `REFUND_DECLARATION_BY_OWNER_ONLY`），出纳不代声明、只做流水匹配（`n1`）。本轮 `a5` 以 E1001（借款员工）操作，截图 36/37 为该门禁放行后的结果；出纳越权声明被拒路径未在 UI 构造，由代码门禁与测试保证。

**5.6 `s8` 退款安排方向。** 发起结清时系统核验申请已放款且余额为 +200（>0 表示员工需退款给公司），据此形成金额 200、方向「收款（对方→企业）」的退款安排；弹窗展示收款方（公司示例公司 / 账号 9899…），金额不可改。

**5.7 `s9`/`s10` 匹配与归零。** 退款流水导入后，出纳在待匹配中选择安排与流水人工匹配（候选 41，勾选后「人工匹配」可用），净额 200 成立（42）；系统登记退款 200，冲减员工欠款，往来 +200 − 200 = 0，随后原备用金申请置为「经济结清」（43/44），结清页方向显示「两清」。

## 6. 偏差、观察与处理

| 编号 | 现象 | 判定与处理 |
|---|---|---|
| O1 | 备用金报销单在审批工作台的列表与批准弹窗中，公务事由/费用归属显示 `-`（旧截图 26/27/32）。 | **真实缺陷，已修复。** 审批快照取 `filing.purpose`/`filing.costCenterName`，而备用金报销单不在单上冗余这两项。`ReimbursementApprovalController.toDto` 现按直报/填报详情的既有做法，回查申请生效方案补齐；重建 jar、换全新库重跑图 2，26/27/32 已显示「步骤13 走查：备用金差旅 1000 / 研发中心-平台组」。旧证据归档于 `app/data/archive/case2-shots-before-purpose-fix/`（已随 2026-11-23 清理删除）。 |
| O2 | 备用金报销单批准后状态为「已结清」，直报为「已认账」→ 补付后「已结清」。 | 符合 V5 分次冲账：备用金报销单认账即本张结清、借款留余额；非缺陷。文档与活动图措辞已可对应。 |
| O3 | 资金方向标签为「付款（企业→对方）」「收款（对方→企业）」，活动图用「补付」「退款」。 | 语义一致，标签更明确收付双方；不修改。 |
| O4 | 退款发起/声明入口只在「备用金结清」页，出纳端无发起入口。 | 符合已裁决：退款发起＝借款员工或财务，声明＝借款员工本人，出纳只匹配；M4 出纳端入口本期暂缓。 |
| O5 | 1440×900 下部分列表列被右侧固定「操作」列遮挡（资金办理已匹配的匹配净额/流水/确认列、审批工作台的轮次/提交时间列、下拉选项文本截断）。 | 已知表达问题，不影响本 case 的节点判定；后续 UI 收敛处理。 |
| O6 | 已匹配行仍显示「解除匹配」入口。 | 后端拒绝已被使用（登记过资金）的匹配解除；入口未按可用性隐藏，属可用性优化项，不影响正确性。 |
| O7 | 快速登录 `POST /api/auth/dev/login` 与 DevSeed（demo-clerk/demo 种子）参与走查。 | 仅 `!prod` 的走查基建，未进入生产路径；账号密码未硬编码进生产链路。 |

## 7. 覆盖边界

本轮审阅只覆盖两张活动图的**正常路径**及图中明确标注的两个判断节点（`d0`、`d1`/`d2`）的「是」分支。以下变体由 `domain/src/test/acceptance/` 自动化验收承担，不在本审阅范围内，也未据此宣称通过：驳回与重提（V3）、收款资料不符（V4）、作废、余额恰为 0 的直接结清、余额 < 0 的补付、匹配不成立/多头匹配、解除匹配等。

## 8. 结论

- 图 1：21 个流程节点（含开始/结束，另有 3 个旁路提示框）全部取证，14 步脚本通过，26 张截图逐张核对，与活动图一致。
- 图 2：24 个流程节点（含开始/结束，另有 6 个旁路/注释框）全部取证，24 步脚本通过，44 张截图逐张核对，与活动图一致。
- 走查发现并修复 1 处审批视图缺陷（O1），修复后换全新库重跑图 2 复验通过。
- 回归：`app/ mvn test` 77 个测试全绿；`domain/ ./build.sh` 147 个测试全绿（0 failure / 0 error / 0 skipped）。
- 未发现与已确认用例/裁决冲突的业务行为；保留观察项 O5、O6 为后续 UI 优化，不影响本步骤放行。
