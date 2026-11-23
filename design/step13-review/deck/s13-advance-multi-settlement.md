---
marp: true
theme: default
size: 16:9
paginate: true
footer: '步骤13 · 图2 备用金多次冲账取证 · 2026-11-23'
style: |
  section {
    font-family: "Hiragino Sans GB", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: #ffffff;
    color: #1f2329;
    font-size: 21px;
    padding: 34px 48px 42px;
  }
  h1 { color: #0958d9; font-size: 36px; margin: 0 0 8px; }
  h2 {
    font-size: 27px; color: #1f2329; margin: 0 0 14px;
    border-left: 7px solid #1677ff; padding-left: 14px; line-height: 1.25;
  }
  p { margin: 0.32em 0; }
  ul { margin: 0.28em 0; padding-left: 1.15em; }
  li { margin: 0.26em 0; line-height: 1.42; }
  strong { color: #0958d9; }
  table { font-size: 16px; border-collapse: collapse; width: 100%; }
  th { background: #e6f4ff; color: #0958d9; font-weight: 600; }
  th, td { border: 1px solid #d9d9d9; padding: 5px 8px; text-align: left; }
  figcaption { font-size: 14px; color: #6b7280; margin-top: 5px; line-height: 1.35; }
  img { border: 1px solid #d9d9d9; border-radius: 7px; box-shadow: 0 4px 14px rgba(15, 23, 42, 0.10); }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
  .split { display: grid; grid-template-columns: 1.5fr 1fr; gap: 24px; align-items: start; }
  .split img, .cols img { width: 100%; }
  .cols img { max-height: 318px; width: auto; max-width: 100%; }
  .route {
    display: flex; align-items: center; flex-wrap: nowrap;
    margin: 2px 0 12px; padding: 6px 10px;
    background: #fafcff; border: 1px dashed #adc6ff; border-radius: 8px;
    font-size: 15px; line-height: 1.2;
  }
  .route .where { color: #6b7280; font-size: 13px; margin-right: 8px; white-space: nowrap; }
  .route .n {
    border: 1px solid #91caff; color: #0958d9; background: #ffffff;
    border-radius: 6px; padding: 3px 8px; white-space: nowrap;
  }
  .route .n.d { border-style: dashed; color: #1d39c4; background: #f9fbff; }
  .route .a { color: #9ca3af; font-size: 12px; margin: 0 4px; }
  .route .by {
    margin-left: auto; font-size: 13px; padding: 3px 8px; border-radius: 6px;
    background: #fff7e6; border: 1px solid #ffd591; color: #ad6800; white-space: nowrap;
  }
  .tag {
    display: inline-block; padding: 1px 8px; border-radius: 999px;
    font-size: 14px; font-weight: 600; vertical-align: 2px;
  }
  .ok { background: #e8f8ee; color: #15803d; border: 1px solid #b7ebc6; }
  .warn { background: #fff7e6; color: #ad6800; border: 1px solid #ffd591; }
  .note { background: #f0f5ff; color: #1d39c4; border: 1px solid #adc6ff; }
  .muted { color: #6b7280; font-size: 17px; }
  .kpi { display: flex; gap: 12px; margin-top: 16px; }
  .kpi div {
    flex: 1; background: #f6f9ff; border: 1px solid #d6e4ff;
    border-radius: 10px; padding: 11px 13px;
  }
  .kpi b { display: block; font-size: 25px; color: #0958d9; }
  .kpi span { font-size: 14px; color: #4b5563; }
  section.lead {
    background: linear-gradient(135deg, #0b1f3a 0%, #123c69 58%, #1677ff 100%);
    color: #ffffff; justify-content: center;
  }
  section.lead h1 { color: #ffffff; font-size: 50px; margin-bottom: 6px; }
  section.lead h2 { color: #dbeafe; border: none; padding: 0; font-size: 26px; font-weight: 500; }
  section.lead .muted { color: #c7d7ee; }
  section.lead footer { color: #c7d7ee; }
---

<!-- _class: lead -->

# 步骤13 · 备用金多次冲账取证

## 借款 1000 → 报销 500 / 300 → 退款 200 → 经济结清

<p class="muted">活动图逐节点 × Playwright 实拍截图 · 全新种子库 · 2026-11-23</p>

---

# 本 deck 回答什么

<div class="kpi">
<div><b>24</b><span>活动图流程节点</span></div>
<div><b>44</b><span>实拍截图</span></div>
<div><b>24</b><span>脚本步骤全部通过</span></div>
<div><b>+200 → 0</b><span>退款归零闭环</span></div>
</div>

- 一条借款申请串起四次业务动作：放款、两次报销冲账、退款结清
- V5 分次语义：中间张认账即本张结清，借款保留余额 1000 → 500 → 200
- 退款只由借款员工发起/声明，出纳只做流水匹配
- 结论：与活动图一致；发现并修复 1 处审批视图缺陷（O1），修复后全新库重跑复验

<p class="muted"><span class="tag note">口径</span> 证据：<code>app/data/walkthrough/shots/case2/</code> · 日志：<code>logs/case2.jsonl</code> · 审阅：<code>walkthrough-evidence.md</code></p>

---

# 活动图全景与阶段路线

<div class="route"><span class="where">阶段一 · 申请与放款</span><span class="n">a1 申请 1000</span><span class="a">→</span><span class="n">s1 额度+预算</span><span class="a">→</span><span class="n">p1 批准</span><span class="a">→</span><span class="n">s2 放款安排</span><span class="a">→</span><span class="n">c1 声明/导入/匹配</span><span class="a">→</span><span class="n">s3 登记放款 +1000</span><span class="by">e1 预算冻结 1000</span></div>

<div class="route"><span class="where">阶段二 · 第一次报销</span><span class="n">a2 报销 500</span><span class="a">→</span><span class="n">s4 征召+门禁</span><span class="a">→</span><span class="n">p2 批准</span><span class="a">→</span><span class="n">s5 冲 500，余额 +500</span><span class="a">→</span><span class="n d">d1 余额 > 0 ?</span><span class="by">b1 余额=0 不展开</span></div>

<div class="route"><span class="where">阶段三 · 第二次报销</span><span class="n">a3 报销 300</span><span class="a">→</span><span class="n">s6 征召+门禁</span><span class="a">→</span><span class="n">p3 批准</span><span class="a">→</span><span class="n">s7 冲 300，余额 +200</span><span class="a">→</span><span class="n d">d2 余额 > 0 ?</span><span class="by">b2 余额=0 不展开</span></div>

<div class="route"><span class="where">阶段四 · 退款结清</span><span class="n">a4 发起退款</span><span class="a">→</span><span class="n">s8 退款安排 200</span><span class="a">→</span><span class="n">a5 本人声明</span><span class="a">→</span><span class="n">c2 导入/匹配</span><span class="a">→</span><span class="n">s9 登记归零</span><span class="a">→</span><span class="n">s10 经济结清</span><span class="by">n1 出纳只匹配</span></div>

- 四阶段对应 UC-01-01、UC-02-02（V5 分次）×2、UC-01-03（V1）；两次报销是同一申请下两张报销单
- 金额链：借款 1000 → 500 → 200 → 退款 200 → 0
- 完整泳道图：`advance-multi-settlement-activity.svg`；本 deck 按节点逐页取证

---

# 阶段一 · 申请：额度、归属、收款资料

<div class="cols">
<figure>
<img src="assets/a-03-a2-advance-apply-modal.png" />
<figcaption>① <span class="tag note">a1</span><span class="tag note">s1</span> 申请 1000；额度边界与只读收款账户。</figcaption>
</figure>
<figure>
<img src="assets/a-05-a3-advance-submitted.png" />
<figcaption>② <span class="tag note">s1</span> 提交受理后进入审批，材料冻结。</figcaption>
</figure>
</div>

- 收款账户取自员工主数据，放款沿此账户；员工不可改
- 额度提示：单笔 10000 / 未核销 3 笔 30000；预算冻结 1000（`e1`）
- 额度与预算在「提交受理」时判定，不在填表时拦截

---

# 阶段一 · 审批与放款安排

<div class="cols">
<figure>
<img src="assets/a-07-p1-advance-approve-modal.png" />
<figcaption>① <span class="tag note">p1</span> 全额批准，弹窗写明生效后果。</figcaption>
</figure>
<figure>
<img src="assets/a-10-s7-disbursement-pending.png" />
<figcaption>② <span class="tag note">s2</span> 形成「待办理」放款安排：1000、付款方向。</figcaption>
</figure>
</div>

- 登记批准 → 申请生效「已生效 / 待放款」
- 放款安排：收款人＝员工、账户沿申请快照、方向「付款（企业→对方）」
- 审批待办按流程启动时快照的 TSKTask 归属，不随改派移动

---

# 阶段一 · 放款办理与匹配

<div class="cols">
<figure>
<img src="assets/a-11-s8-declare-modal.png" />
<figcaption>① <span class="tag note">c1</span> 网银放款后声明「已办理」→ 待匹配。</figcaption>
</figure>
<figure>
<img src="assets/a-16-s10-disbursement-matched.png" />
<figcaption>② <span class="tag note">c1</span><span class="tag note">s3</span> 导入流水并匹配：净额 1000。</figcaption>
</figure>
</div>

- 声明凭证以流水为准；导入预览后整批入库
- 匹配成立 → 登记放款：往来 **+1000**（员工欠公司），申请「已放款」
- 借款与欠款由此成立，后续每次报销都冲减这个余额

---

# 阶段二 · 第一次报销：500 冲账

<div class="cols">
<figure>
<img src="assets/a-19-a1-first-filing-create-modal.png" />
<figcaption>① <span class="tag note">a2</span> 引用已放款申请，选项显示借款 1000。</figcaption>
</figure>
<figure>
<img src="assets/a-25-s3-first-submitted.png" />
<figcaption>② <span class="tag note">a2</span><span class="tag note">s4</span> 单张提交，进入报销审批。</figcaption>
</figure>
</div>

- 事由/归属沿申请定格，报销单上不可改
- 消费 500 + 票据 DEV-INV-0101 征召占用，门禁通过后材料冻结
- 提交只影响本张报销单，不动借款申请状态

---

# 阶段二 · 批准与 V5 本张结清

<div class="cols">
<figure>
<img src="assets/a-27-p1-first-approve-modal.png" />
<figcaption>① <span class="tag note">p2</span> 审批视图：事由/归属可见（O1 修复后）。</figcaption>
</figure>
<figure>
<img src="assets/a-28-s4-s5-first-recognized.png" />
<figcaption>② <span class="tag note">s5</span> 本张「已结清」；借款留余额 500。</figcaption>
</figure>
</div>

- 认账冲往来：1000 − 500 = **+500**
- V5 分次中间张：本张报销单结清，不代表借款结清
- 预算：冻结转消耗 500（`e2`），账面由领域测试验证

---

# 阶段三 · 第二次报销：300 冲账

<div class="cols">
<figure>
<img src="assets/a-29-a1-second-filing-balance-500.png" />
<figcaption>① <span class="tag note">d1</span><span class="tag note">a3</span> 余额 +500 → 再建一张报销单。</figcaption>
</figure>
<figure>
<img src="assets/a-33-s4-s5-second-recognized.png" />
<figcaption>② <span class="tag note">s7</span> 第二张也「已结清」，余额剩 +200。</figcaption>
</figure>
</div>

- `d1`：往来余额 > 0 → 继续走报销冲账，而不是退款
- 同一申请可建多张报销单；每张独立审批、独立结清
- 认账冲往来：500 − 300 = **+200**

---

# 阶段四 · 退款发起与声明

<div class="cols">
<figure>
<img src="assets/a-35-s3-refund-initiate-modal.png" />
<figcaption>① <span class="tag note">d2</span><span class="tag note">a4</span><span class="tag note">s8</span> 余额 +200 → 发起退款结清。</figcaption>
</figure>
<figure>
<img src="assets/a-37-s5-refund-declared-pending-match.png" />
<figcaption>② <span class="tag note">a5</span> 借款员工本人声明「已办理」→ 待匹配。</figcaption>
</figure>
</div>

- 方向「员工需退款给公司」；退款金额＝余额 200，收款方＝公司账户（只读）
- 声明归借款员工本人（后端门禁）；出纳不代声明，只匹配
- 出纳端发起入口本期暂缓（已裁决），不影响本路径

---

# 阶段四 · 退款匹配与经济结清

<div class="cols">
<figure>
<img src="assets/a-42-s7-refund-matched.png" />
<figcaption>① <span class="tag note">c2</span><span class="tag note">s9</span> 退款 200 匹配成立，净额 200。</figcaption>
</figure>
<figure>
<img src="assets/a-44-s8-application-economically-settled.png" />
<figcaption>② <span class="tag note">s10</span> 原备用金申请「经济结清」。</figcaption>
</figure>
</div>

- 同一页可见两条已匹配：放款 1000「付款」/ 退款 200「收款」
- 登记退款：往来 +200 − 200 = **0**；结清页显示「两清」
- 应用申请置「经济结清」，整条借款生命周期闭合

---

# 非 UI 步骤：机制与旁证

| 节点 | 机制 | 本轮证据 |
|---|---|---|
| `s1` | 额度校验 + 部门预算冻结 1000 | 弹窗额度；账面由领域测试验证 |
| `s2` | 批准登记 + 放款安排（收款人/账户快照） | 已生效 / 待放款 / 待办理 |
| `s3` | 匹配后登记放款，往来 +1000 | 已放款；余额链从 500/200 反推 |
| `s4`/`s6` | 关联资格 + 征召 + 提交门禁 | 明细与票据保存、提交生效 |
| `s5`/`s7` | 认账冲账，本张结清、借款留余额 | 两行「已结清」；余额 500/200 |
| `s8` | 核验已放款且余额 > 0，形成退款安排 | 退款弹窗金额/方向/收款方 |
| `n1` | 退款声明仅借款员工本人 | 本轮以本人操作；越权拒绝由门禁保证 |
| `s9`/`s10` | 登记退款归零 → 经济结清 | 净额 200、两清、申请经济结清 |

---

# 逐节点对照（一）

| 节点 | 动作 | 证据 | 结论 |
|---|---|---|---|
| `st`/`a1` | 开始/填写申请 | 01–03 | ✅ |
| `s1` | 额度+预算→提交生效 | 03–05 | ✅ |
| `p1` | 批准 | 06–08 | ✅ |
| `s2` | 生效+放款安排 | 08–10 | ✅ |
| `c1` | 声明+导入+匹配 | 10–14 | ✅ |
| `s3` | 登记放款 +1000 | 15–17 | ✅ |
| `a2` | 第一次报销填报 | 18–25 | ✅ |
| `s4` | 征召+门禁+冻结 | 22–25 | ✅ |
| `p2` | 第一次批准 | 26/27 | ✅ |
| `s5` | 冲 500，余额 +500 | 28 | ✅ |
| `d1` | 余额>0 → 再报销 | 29 | ✅ |
| `a3`/`s6` | 第二次报销/门禁 | 29–31 | ✅ |

---

# 逐节点对照（二）

| 节点 | 动作 | 证据 | 结论 |
|---|---|---|---|
| `p3` | 第二次批准 | 32 | ✅ |
| `s7` | 冲 300，余额 +200 | 33 | ✅ |
| `d2` | 余额>0 → 退款 | 34 | ✅ |
| `a4` | 发起结清 | 34/35 | ✅ |
| `s8` | 形成退款安排 200 | 35/36 | ✅ |
| `a5`/`n1` | 本人声明已办理 | 36/37 | ✅ |
| `c2` | 导入退款流水 | 38/39 | ✅ |
| `s9` | 匹配成立，归零 | 40–42 | ✅ |
| `s10`/`en` | 经济结清/结束 | 43/44 | ✅ |

<p class="muted">旁路 <code>b1</code>/<code>b2</code>（余额=0 直接结清）未走；<code>e1</code>–<code>e3</code> 预算侧无 UI 视图。</p>

---

# 发现与修复（O1）

<div class="split">
<figure>
<img src="assets/a-27-p1-first-approve-modal.png" />
<figcaption>修复后：审批弹窗显示「步骤13 走查：备用金差旅 1000 / 研发中心-平台组」。</figcaption>
</figure>
<div>

- **现象**：旧截图中备用金报销审批的「公务事由 / 费用归属」为 `-`
- **根因**：审批快照取报销单自身字段；备用金单不冗余这两项（只直报存）
- **修复**：`ReimbursementApprovalController.toDto` 回查申请生效方案补齐（同填报详情）
- **复验**：重建 jar + 全新库重跑，26/27/32 均正确；旧证据归档

</div>
</div>

---

# 观察与边界

- **O2 状态措辞**：备用金报销「已结清」vs 直报「已认账」，符合 V5，不矛盾
- **O3 方向标签**：「付款（企业→对方）/ 收款（对方→企业）」比图中措辞更明确
- **O5 视口遮挡**：结清页「方向」列、资金办理「匹配净额」列被固定操作列压住
- **O6 解除匹配**：已用于登记的匹配仍显示入口，后端会拒绝
- 未覆盖：余额=0 直接结清、余额<0 补付、驳回/作废、匹配失败 → 由领域验收测试承担

---

# 结论

- 24 个流程节点 + 6 个旁路/注释框全部取证；24 步脚本、44 张截图通过
- 金额链 1000 → 500 → 200 → 0 全程可见、可复算
- 1 处真实缺陷（O1）已修复并复验；其余为观察项
- 回归：应用层 77 测试、领域 147 测试全绿
- **备用金正常路径与活动图一致，可放行本图审阅**

<p class="muted">数据：全新 HSQLDB `walk2db`；`demo-db` 未触碰；本轮未提交。</p>

---

# 复现材料

- 脚本：`app/data/walkthrough/scripts/case2-advance-multi.mjs`
- 日志：`app/data/walkthrough/logs/case2.jsonl`（24 step-ok）
- 截图：`app/data/walkthrough/shots/case2/`（44 张，本 deck 选用 31 张）
- 活动图：`design/step13-review/advance-multi-settlement-activity.svg`
- 审阅：`design/step13-review/walkthrough-evidence.md`
- 重跑：停 8085 → 归档 `walk2db.*` → 启新库 → 跑脚本（脚本非幂等）

<p class="muted">旧证据：`app/data/archive/case2-shots-before-purpose-fix/`</p>
