---
marp: true
theme: default
size: 16:9
paginate: true
footer: '步骤13 · 图1 直报全链取证 · 2026-11-23'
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

# 步骤13 · 直报全链取证

## 活动图逐节点 × Playwright 实拍截图 · 全新种子库

<p class="muted">正常路径：整单填报一次提交 → 审批认账 → 补付 → 匹配结清 · 2026-11-23</p>

---

# 本 deck 回答什么

<div class="kpi">
<div><b>21</b><span>活动图流程节点</span></div>
<div><b>26</b><span>实拍截图</span></div>
<div><b>14</b><span>脚本步骤全部通过</span></div>
<div><b>800 → 0</b><span>金额链闭环</span></div>
</div>

- 逐个节点核对：UI 步骤给截图，系统内部步骤给机制说明与旁证
- 只覆盖图上的正常路径；`d0`/`d1` 两个判断节点走「是」分支，旁路变体不展开
- 前置：用户、角色、流程职责、账号首改等基础数据已预置（不在图内，也不在本 deck 展开）
- 结论：与活动图一致；缺陷 1 处出现在图 2 的审批视图，已修复复验

<p class="muted"><span class="tag note">口径</span> 证据文件：<code>app/data/walkthrough/shots/case1/</code> · 日志：<code>logs/case1.jsonl</code> · 审阅：<code>design/step13-review/walkthrough-evidence.md</code></p>

---

# 活动图全景与阶段路线

<div class="route"><span class="where">阶段一 · 填报与一次提交</span><span class="n">a1 发起</span><span class="a">→</span><span class="n">a2 事由/归属</span><span class="a">→</span><span class="n">s1 取账户</span><span class="a">→</span><span class="n d">d0 资料门禁</span><span class="a">→</span><span class="n">a3 消费/收票</span><span class="a">→</span><span class="n">s2 征召占用</span><span class="a">→</span><span class="n">a4 提交</span><span class="a">→</span><span class="n d">d1 提交门禁</span><span class="a">→</span><span class="n">s3 同成败登记</span></div>

<div class="route"><span class="where">阶段二 · 审批与认账</span><span class="n">p1 整单批准</span><span class="a">→</span><span class="n">s4 批准/生效</span><span class="a">→</span><span class="n">s5 认账 −800</span><span class="a">→</span><span class="n d">s6 判差额方向</span><span class="by">e1 预算消耗 800（外部）</span></div>

<div class="route"><span class="where">阶段三 · 补付与结清</span><span class="n">s7 补付安排 800</span><span class="a">→</span><span class="n">c1 声明已办理</span><span class="a">→</span><span class="n">c2 导入/发起匹配</span><span class="a">→</span><span class="n">s8 匹配成立</span><span class="a">→</span><span class="n">s9 登记归零</span><span class="a">→</span><span class="n">s10 结清</span><span class="by">b0/b1 旁路不展开</span></div>

- 三个阶段对应 UC-02-03 步1–6、UC-02-02 步5–8、UC-02-02 步9–12
- 本 case 金额链：报销 800 → 公司欠款 800 → 补付 800 → 往来 0
- 完整泳道图（含操作人）：`direct-reimbursement-activity.svg`；本 deck 按节点逐页取证

<p class="muted">前置：用户/角色/流程职责/账号首改等基础数据已预置，不在图内。</p>

---

# 阶段一 · 填报：先看见账户与归属

<div class="cols">
<figure>
<img src="assets/d-03-a2-create-modal.png" />
<figcaption>① <span class="tag note">a1</span><span class="tag note">a2</span> 新建直报：事由、费用归属、金额 800。</figcaption>
</figure>
<figure>
<img src="assets/d-04-s1-editor-apply-info.png" />
<figcaption>② <span class="tag note">s1</span><span class="tag note">d0</span> 收款账户与户名由系统带入且只读。</figcaption>
</figure>
</div>

- 收款账号 6222 0202 0000 1234 / 张三，取自人员主数据，员工不可自填
- 费用归属来自费控口径（CC-RD-PLATFORM 研发中心-平台组），认账时据此计预算
- `d0` 门禁：资料完整且户名一致才允许保存；不符分支（V4）未构造

---

# 阶段一 · 材料：消费、票据与征召

<div class="cols">
<figure>
<img src="assets/d-05-a3-register-entry-modal.png" />
<figcaption>① <span class="tag note">a3</span> 登记消费 800（差旅/交通）。</figcaption>
</figure>
<figure>
<img src="assets/d-07-a3-invoice-modal.png" />
<figcaption>② <span class="tag note">a3</span> 收票准入 DEV-INV-0001。</figcaption>
</figure>
</div>

- `s2` 征召校验：票据须已准入、本人归属、购买方与公司登记一致、票面合计 ≥ 报销金额
- 通过后形成排他占用：同一消费/票据不能被其他报销单再征召
- 本轮未构造冲突场景；占用规则由领域验收测试覆盖

---

# 阶段一 · 一次提交：同成功、同失败

<div class="split">
<figure>
<img src="assets/d-13-s3-submitted.png" />
<figcaption><span class="tag note">a4</span><span class="tag note">d1</span><span class="tag note">s3</span> 提交后直接「待审批」；无草稿残留。</figcaption>
</figure>
<div>

- 一份草稿只提交一次（UC-02-03 整单填报）
- 提交在一个事务内完成：**申请生效 + 开零余额往来户 + 报销单提交生效**
- banner 明示「费用申请已经生效并开立往来账户（申请编号 1），本轮材料只读」
- 失败分支（V3 保持草稿）未构造；原子性由后端事务与验收测试保证

</div>
</div>

---

# 阶段二 · 审批即认账

<div class="cols">
<figure>
<img src="assets/d-15-p1-approve-modal.png" />
<figcaption>① <span class="tag note">p1</span> 审批动作只有「批准并认账」，意见必填。</figcaption>
</figure>
<figure>
<img src="assets/d-17-s4s5-recognized.png" />
<figcaption>② <span class="tag note">s4</span><span class="tag note">s5</span> 状态「已认账」，金额 800 定格。</figcaption>
</figure>
</div>

- 登记批准人/时间 → 报销单进入 effective（公司认账）
- 批准事件编排：往来 0 → −800（公司欠员工）；预算直接消耗 800（`e1`，无冻结）
- 预算账面在演示 UI 无独立视图，本轮不以截图声称验证，依据领域测试

---

# 阶段三 · 差额方向与补付安排

<div class="split">
<figure>
<img src="assets/d-18-s7-arrangement-pending.png" />
<figcaption><span class="tag note">s6</span><span class="tag note">s7</span> 自动出现「待办理」付款安排。</figcaption>
</figure>
<div>

- `s6`：往来 −800 < 0 → 公司应补付，进入补付段
- `s7`：安排金额 800、方向「付款（企业→对方）」、收款人＝员工、账户沿申请快照
- 方向标签与图中「补付」措辞不同但语义一致（观察 O3）

</div>
</div>

---

# 阶段三 · 出纳办理与流水匹配

<div class="cols">
<figure>
<img src="assets/d-19-c1-declare-modal.png" />
<figcaption>① <span class="tag note">c1</span> 网银补付后声明「已办理」→ 待匹配。</figcaption>
</figure>
<figure>
<img src="assets/d-22-c2-import-batch.png" />
<figcaption>② <span class="tag note">c2</span> 导入流水，整批入库。</figcaption>
</figure>
</div>

- 声明凭证以流水为准，不再手输凭证号
- 导入先预览（共 1 行）再整批入库；异常行会整批拒绝（本 case 无异常）
- 匹配由出纳发起：自动匹配优先，人工匹配兜底

---

# 阶段三 · 匹配成立与结清

<div class="cols">
<figure>
<img src="assets/d-24-s8-matched.png" />
<figcaption>① <span class="tag note">s8</span> 自动匹配成立，净额 800 ＝ 安排 800。</figcaption>
</figure>
<figure>
<img src="assets/d-26-s9s10-settled-detail.png" />
<figcaption>② <span class="tag note">s9</span><span class="tag note">s10</span> 已结清；办理记录留申请编号 1、轮次 1。</figcaption>
</figure>
</div>

- 匹配条件：同方向 + 金额一致；净额 = 同方向流水合计 − 反方向流水合计 = 安排金额
- 匹配成立即登记补付：往来 −800 + 800 = 0
- 报销单写入结清时间 → `settled`；直报无借款，不涉经济结清

---

# 非 UI 步骤：机制与旁证

| 节点 | 机制 | 本轮证据 |
|---|---|---|
| `s1` | 按当前员工读人员/银行账户主数据，写入草稿 | 新建页账户只读呈现 |
| `d0` | 完整性 + 户名一致性门禁；不符拒绝保存 | 正常分支通过；V4 未构造 |
| `s2` | 征召校验（准入/归属/抬头/勾稽/排他） | 明细与票据保存成功 |
| `d1` | 提交门禁同事务判定，通过才生效 | 提交直达待审批，无草稿残留 |
| `s3` | 申请生效、开零余额往来户、单提交，同成败 | toast + banner「申请编号 1」 |
| `s4`/`s5` | 登记批准；往来 −800；预算消耗 800 | 状态「已认账」；预算无 UI 视图 |
| `s6` | 按往来符号判定补付/退款/平账 | 自动生成待办理付款 |
| `s7` | 补付安排取申请人与其快照账户 | 安排行收款人/账号/金额 |
| `s8` | 方向一致 + 净额等于安排金额 | 净额 800、已匹配 |

---

# 逐节点对照（一）

| 节点 | 动作 | 证据 | 结论 |
|---|---|---|---|
| `st` | 开始 | 01 员工菜单 | ✅ |
| `a1` | 发起直报，建草稿 | 01–03 | ✅ |
| `a2` | 事由/归属/金额 | 03 | ✅ |
| `s1` | 取收款资料 | 04 | ✅ |
| `d0` | 收款资料门禁 | 04「是」 | ✅ |
| `a3` | 消费/收票/明细 | 05–10 | ✅ |
| `s2` | 征召与占用 | 08/10 | ✅ |
| `a4` | 一次提交 | 11/12 | ✅ |
| `d1` | 提交门禁 | 12→13 | ✅ |
| `s3` | 同成败登记 | 13 | ✅ |

---

# 逐节点对照（二）

| 节点 | 动作 | 证据 | 结论 |
|---|---|---|---|
| `p1` | 整单批准 | 14/15 | ✅ |
| `s4` | 批准登记/生效 | 16 | ✅ |
| `s5` | 认账 −800 | 17 | ✅ |
| `s6` | 判补付 | 18 | ✅ |
| `s7` | 补付安排 800 | 18 | ✅ |
| `c1` | 声明已办理 | 19/20 | ✅ |
| `c2` | 导入流水/匹配 | 21/22 | ✅ |
| `s8` | 匹配成立 | 23/24 | ✅ |
| `s9` | 登记补付归零 | 25/26 | ✅ |
| `s10`/`en` | 结清/结束 | 25/26 | ✅ |

---

# 偏差与观察

- **O3 方向标签**：「付款（企业→对方）」比图中「补付」更明确，语义一致，不改
- **O5 视口遮挡**：1440 宽下资金办理「匹配净额」等列被固定操作列压住，不影响节点判定
- **O6 解除匹配入口**：已用于登记的匹配仍显示入口，后端会拒绝；属可用性优化
- 直报路径未发现缺陷；图中两个旁路（V3 门禁失败、V4 收款不符）不在本 case 范围

<p class="muted">对应审阅记录：<code>walkthrough-evidence.md</code> §6。</p>

---

# 边界与结论

- 覆盖：图中 21 个流程节点 + 3 个旁路提示框；14 步脚本、26 张截图全部通过
- 未覆盖：驳回重提（V3）、收款资料不符（V4）、作废、匹配失败/解除匹配等变体 → 由 `domain/src/test/acceptance/` 承担
- 回归：应用层 77 测试、领域 147 测试全绿
- 结论：**直报正常路径与活动图一致，可放行本图审阅**

<p class="muted">数据：全新 HSQLDB `walk2db`；`demo-db` 未触碰；本轮未提交。</p>

---

# 复现材料

- 脚本：`app/data/walkthrough/scripts/case1-direct.mjs`
- 日志：`app/data/walkthrough/logs/case1.jsonl`（14 step-ok）
- 截图：`app/data/walkthrough/shots/case1/`（26 张，本 deck 选用 13 张）
- 活动图：`design/step13-review/direct-reimbursement-activity.svg`
- 审阅：`design/step13-review/walkthrough-evidence.md`
- 启动：`java -jar target/rmb-app.jar --server.port=8085 "--db.url=jdbc:hsqldb:file:data/walk2db;shutdown=true"`

<p class="muted">重跑前必须换库：脚本非幂等（事由/票据/流水会重复）。</p>
