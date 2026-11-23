import { writeFileSync } from 'node:fs';

const OUT = '/Users/zhangtiange/.qoder/worktrees/app/b291fb/rmb-edl/design/step13-review/';
const LANE_W = 280, NODE_W = 240, GAP = 18, HEADER = 64, TITLE = 30;
const MAIN_FS = 12.5, SIDE_FS = 12;

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const wide = (t, fs) => [...t].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? fs : fs * 0.62), 0);

function render(spec) {
  const lanes = spec.lanes;
  const W = lanes.length * LANE_W;
  const cx = i => i * LANE_W + LANE_W / 2;
  const geo = {};
  let y = HEADER;
  const body = [];
  for (const row of spec.rows) {
    let rowH = 0;
    const placed = [];
    for (const it of row) {
      let h;
      if (it.kind === 'band') h = 30;
      else if (it.kind === 'start') h = 34;
      else if (it.kind === 'end') h = 40;
      else if (it.kind === 'dia') h = 76;
      else h = 12 + it.lines.length * 17 + (it.anchor ? 15 : 0) + 10;
      if (it.lines) for (const t of it.lines) {
        const fs = it.kind === 'act' ? MAIN_FS : SIDE_FS;
        if (wide(t, fs) > NODE_W - 16) console.warn('OVERFLOW', spec.file, it.id, t, wide(t, fs));
      }
      rowH = Math.max(rowH, h);
      placed.push({ it, h });
    }
    for (const { it, h } of placed) {
      const c = cx(it.lane);
      const cy = y + rowH / 2;
      const top = cy - h / 2, bot = cy + h / 2;
      geo[it.id] = { cx: c, cy, top, bot, left: c - NODE_W / 2, right: c + NODE_W / 2, kind: it.kind };
      if (it.kind === 'band') {
        body.push(`<rect x="0" y="${y}" width="${W}" height="30" fill="#eef2f7"/>`);
        body.push(`<text x="14" y="${y + 20}" font-size="12.5" font-weight="700" fill="#44546a">${esc(it.text)}</text>`);
      } else if (it.kind === 'start') {
        body.push(`<circle cx="${c}" cy="${cy}" r="10" fill="#1f2329"/>`);
        geo[it.id].bot = cy + 10;
      } else if (it.kind === 'end') {
        body.push(`<circle cx="${c}" cy="${cy}" r="11" fill="#ffffff" stroke="#1f2329" stroke-width="2"/>`);
        body.push(`<circle cx="${c}" cy="${cy}" r="5.5" fill="#1f2329"/>`);
        geo[it.id].top = cy - 11;
      } else if (it.kind === 'dia') {
        body.push(`<polygon points="${c},${cy - 38} ${c + 115},${cy} ${c},${cy + 38} ${c - 115},${cy}" fill="#ffffff" stroke="#1677ff" stroke-width="1.6"/>`);
        const ls = it.lines;
        ls.forEach((t, i) => body.push(`<text x="${c}" y="${cy + (ls.length === 1 ? 5 : -3 + i * 17)}" text-anchor="middle" font-size="13" fill="#0958d9">${esc(t)}</text>`));
        geo[it.id].left = c - 115; geo[it.id].right = c + 115;
        geo[it.id].top = cy - 38; geo[it.id].bot = cy + 38;
      } else {
        const style = {
          act: it.key ? { fill: '#f0f5ff', stroke: '#1677ff', dash: '', tc: '#1f2329' } : { fill: '#ffffff', stroke: '#1677ff', dash: '', tc: '#1f2329' },
          ext: { fill: '#f9f0ff', stroke: '#722ed1', dash: ' stroke-dasharray="5 4"', tc: '#531dab' },
          bypass: { fill: '#fff7e6', stroke: '#d48806', dash: ' stroke-dasharray="5 4"', tc: '#874d00' },
          note: { fill: '#fffbe6', stroke: '#d4b106', dash: '', tc: '#614700' },
        }[it.kind];
        const rx = it.kind === 'act' ? 10 : 8;
        const shadow = it.kind === 'act' ? ' filter="url(#shadow)"' : '';
        body.push(`<rect x="${c - NODE_W / 2}" y="${top}" width="${NODE_W}" height="${h}" rx="${rx}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="1.6"${style.dash}${shadow}/>`);
        let ty = top + 12 + 12;
        for (const t of it.lines) {
          body.push(`<text x="${c}" y="${ty}" text-anchor="middle" font-size="${it.kind === 'act' ? MAIN_FS : SIDE_FS}" fill="${style.tc}">${esc(t)}</text>`);
          ty += 17;
        }
        if (it.anchor) body.push(`<text x="${c}" y="${ty + 1}" text-anchor="middle" font-size="10.5" fill="#8c8c8c">${esc(it.anchor)}</text>`);
      }
    }
    y += rowH + GAP;
  }
  const edges = [];
  for (const e of spec.edges) {
    const a = geo[e.from], b = geo[e.to];
    if (e.kind === 'no') {
      edges.push(`<line x1="${a.left}" y1="${a.cy}" x2="${b.right}" y2="${b.cy}" stroke="#8c8c8c" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#arrowG)"/>`);
      edges.push(`<text x="${(a.left + b.right) / 2 - 4}" y="${a.cy - 6}" font-size="12" fill="#8c8c8c">否</text>`);
    } else if (e.kind === 'side') {
      edges.push(`<line x1="${a.right}" y1="${a.cy}" x2="${b.left}" y2="${b.cy}" stroke="#722ed1" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#arrowP)"/>`);
    } else if (e.kind === 'note') {
      edges.push(`<line x1="${a.right}" y1="${a.cy}" x2="${b.left}" y2="${b.cy}" stroke="#d4b106" stroke-width="1.3" stroke-dasharray="4 3"/>`);
    } else {
      if (a.cx === b.cx) {
        edges.push(`<line x1="${a.cx}" y1="${a.bot}" x2="${b.cx}" y2="${b.top}" stroke="#404040" stroke-width="1.8" marker-end="url(#arrow)"/>`);
      } else {
        edges.push(`<path d="M ${a.cx} ${a.bot} V ${b.top - 10} H ${b.cx} V ${b.top}" fill="none" stroke="#404040" stroke-width="1.8" marker-end="url(#arrow)"/>`);
      }
      if (e.label) edges.push(`<text x="${a.cx + 8}" y="${a.bot + 14}" font-size="12" fill="#389e0d">${esc(e.label)}</text>`);
    }
  }
  const legendH = 16 + spec.legend.length * 17 + 10;
  const H = y + 8 + legendH;
  const laneBg = lanes.map((l, i) => `<rect x="${i * LANE_W}" y="${TITLE}" width="${LANE_W}" height="${H - TITLE}" fill="${l.bg}"/>`).join('');
  const laneHead = lanes.map((l, i) => `<rect x="${i * LANE_W}" y="${TITLE}" width="${LANE_W}" height="34" fill="${l.hbg}"/><text x="${cx(i)}" y="${TITLE + 23}" text-anchor="middle" font-size="15" font-weight="700" fill="${l.hc}">${esc(l.name)}</text>`).join('');
  const laneLines = lanes.slice(1).map((_, i) => `<line x1="${(i + 1) * LANE_W}" y1="${TITLE}" x2="${(i + 1) * LANE_W}" y2="${H}" stroke="#d9d9d9" stroke-width="1"/>`).join('');
  const legend = [`<rect x="0" y="${y + 8}" width="${W}" height="${legendH}" fill="#f5f7fa"/>`,
    ...spec.legend.map((t, i) => `<text x="14" y="${y + 8 + 20 + i * 17}" font-size="11.5" fill="#44546a">${esc(t)}</text>`)].join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Hiragino Sans GB, PingFang SC, Microsoft YaHei, sans-serif">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#404040"/></marker>
    <marker id="arrowG" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#8c8c8c"/></marker>
    <marker id="arrowP" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#722ed1"/></marker>
    <filter id="shadow" x="-10%" y="-10%" width="130%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#0f172a" flood-opacity="0.12"/></filter>
  </defs>
  <rect x="0" y="0" width="${W}" height="${TITLE}" fill="#ffffff"/>
  <text x="${W / 2}" y="20" text-anchor="middle" font-size="16" font-weight="700" fill="#1f2329">${esc(spec.title)}</text>
  ${laneBg}${body.join('\n  ')}${laneLines}${laneHead}${edges.join('\n  ')}${legend}
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="#d9d9d9"/>
</svg>
`;
  writeFileSync(OUT + spec.file, svg);
  console.log(spec.file, W, H);
}

const L = (empName) => [
  { name: empName, bg: '#fbfdff', hbg: '#e6f4ff', hc: '#0958d9' },
  { name: '审批人（财务审批）', bg: '#fffdf7', hbg: '#fff7e6', hc: '#874d00' },
  { name: '出纳', bg: '#fcfffa', hbg: '#f6ffed', hc: '#237804' },
  { name: '系统', bg: '#fafcff', hbg: '#f0f5ff', hc: '#1d39c4' },
  { name: '预算系统（外部）', bg: '#fdfaff', hbg: '#f9f0ff', hc: '#531dab' },
];
const EMP = 0, APPR = 1, CASH = 2, SYS = 3, BUD = 4;
const act = (id, lane, lines, anchor, key = false) => ({ kind: 'act', id, lane, lines, anchor, key });
const dia = (id, lane, lines) => ({ kind: 'dia', id, lane, lines });
const ext = (id, lines) => ({ kind: 'ext', id, lane: BUD, lines });
const byp = (id, lines) => ({ kind: 'bypass', id, lane: CASH, lines });
const band = text => ({ kind: 'band', id: 'band' + Math.random(), text });
const flow = (from, to, label) => ({ kind: 'flow', from, to, label });

render({
  file: 'direct-reimbursement-activity.svg',
  title: '正常直报流程（整单填报一次提交 → 审批认账 → 补付结清）',
  lanes: L('员工（申请人）'),
  rows: [
    [band('阶段一　整单填报与一次提交（UC-02-03 步1–6）')],
    [{ kind: 'start', id: 'st', lane: EMP }],
    [act('a1', EMP, ['发起直报填报，建立草稿'], 'UC-02-03 步1')],
    [act('a2', EMP, ['填写公务事由与费用归属'], '步2')],
    [act('s1', SYS, ['从人员主数据取得收款账号与户名'], '步2')],
    [dia('d0', SYS, ['收款资料完整且户名一致？']), byp('b0', ['缺失或不符：拒绝保存，', '不建快照、不开户（V4，不展开）'])],
    [act('a3', EMP, ['登记消费 800、收票并准入', '确认报销金额 800、保存明细'], '步3 / §5.1')],
    [act('s2', SYS, ['征召校验 → 排他占用'], '§7.1')],
    [act('a4', EMP, ['一次提交整单'], '步4')],
    [dia('d1', SYS, ['提交门禁通过？', '步5']), byp('b1', ['未通过：保持草稿，', '修正后重提（V3，不展开）'])],
    [act('s3', SYS, ['同成败登记：申请生效、', '开零余额往来户；报销单提交生效', '（材料冻结、保留占用）'], '步6', true)],
    [band('阶段二　审批与认账（UC-02-02 步5–8）')],
    [act('p1', APPR, ['报销审批：整单批准'], '步5')],
    [act('s4', SYS, ['登记批准，报销单生效＝公司认账', '（报销金额 800 定格）'], '步6')],
    [act('s5', SYS, ['认账：形成公司欠款', '（往来 0 → −800）'], '步7'), ext('e1', ['直接消耗 800', '（无冻结）'])],
    [act('s6', SYS, ['往来余额 −800 < 0', '进入补付段'], '步8')],
    [band('阶段三　补付与结清（UC-02-02 步9–12）')],
    [act('s7', SYS, ['形成补付安排 800', '收款人＝员工、账户沿申请快照'], '步9')],
    [act('c1', CASH, ['网银补付后声明「已办理」', '→ 待匹配'], '步10')],
    [act('c2', CASH, ['导入补付流水并发起匹配'], '步11 / UC-13-01/02')],
    [act('s8', SYS, ['流水匹配成立（金额一致）', '安排标记已匹配'], 'UC-13-02')],
    [act('s9', SYS, ['登记补付，往来余额归零', '（−800 + 800 = 0）'], '步12')],
    [act('s10', SYS, ['报销单结清', '（直报无借款，不涉经济结清）'], '步12 / §4', true)],
    [{ kind: 'end', id: 'en', lane: SYS }],
  ],
  edges: [
    flow('st', 'a1'), flow('a1', 'a2'), flow('a2', 's1'), flow('s1', 'd0'),
    flow('d0', 'a3', '是'), flow('a3', 's2'), flow('s2', 'a4'), flow('a4', 'd1'),
    flow('d1', 's3', '是'), flow('s3', 'p1'), flow('p1', 's4'), flow('s4', 's5'),
    flow('s5', 's6'), flow('s6', 's7'), flow('s7', 'c1'), flow('c1', 'c2'),
    flow('c2', 's8'), flow('s8', 's9'), flow('s9', 's10'), flow('s10', 'en'),
    { kind: 'no', from: 'd0', to: 'b0' }, { kind: 'no', from: 'd1', to: 'b1' },
    { kind: 'side', from: 's5', to: 'e1' },
  ],
  legend: [
    '用例锚点：UC-02-03 步1–6；UC-02-02 步5–12；UC-02-01 / UC-16-01（材料）；UC-13-01 / UC-13-02（流水/匹配）',
    'case 金额链：报销 800 → 公司欠款 800 → 补付 800 → 往来 0 → 报销单结清',
    '仅正常场景：门禁阻断、驳回修订、作废等变体由自动化验收承担；虚线框仅为旁路提示。前置：用户/角色/流程职责/账号首改等基础数据预先准备（不在本图）。',
  ],
});

render({
  file: 'advance-multi-settlement-activity.svg',
  title: '正常备用金模式流程（借款 → 多次报销冲借款 → 退款经济结清）',
  lanes: L('员工（借款员工）'),
  rows: [
    [band('阶段一　备用金申请 → 放款（UC-01-01 步1–10）')],
    [{ kind: 'start', id: 'st', lane: EMP }],
    [act('a1', EMP, ['填写事由/归属、申请金额 1000、', '收款资料；保存草稿后提交'], '步1–3')],
    [act('s1', SYS, ['额度校验 + 预算占用', '→ 冻结材料、提交生效进入审批'], '步4'), ext('e1', ['冻结部门预算 1000'])],
    [act('p1', APPR, ['事前审批：批准'], '步5')],
    [act('s2', SYS, ['登记批准，申请生效；', '形成放款安排（1000、收款人＝员工、', '方向＝付款）'], '步6–7', true)],
    [act('c1', CASH, ['网银放款后声明「已办理」→', '待匹配；导入放款流水并发起匹配'], '步8–9')],
    [act('s3', SYS, ['匹配成立 → 登记放款：', '往来 +1000（员工欠公司）', '已放款、借款与欠款成立'], '步9–10')],
    [band('阶段二　第一次报销冲备用金（UC-02-02 步1–8 · V5）')],
    [act('a2', EMP, ['创建报销单引用已放款申请', '（事由/归属沿申请）', '登记消费 500、收票、确认 500、', '保存明细、提交'], '步1–4 / §5.1')],
    [act('s4', SYS, ['关联资格 + 征召 → 排他占用', '门禁 → 提交生效、材料冻结'], '§7 / §7.1 / 步4')],
    [act('p2', APPR, ['报销审批：整单批准'], '步5')],
    [act('s5', SYS, ['认账冲往来 500：', '余额 1000 − 500 = +500', 'V5 分次中间张：本张结清、', '借款留余额'], '步6–8 / §6.2 V5'), ext('e2', ['借款冻结转消耗 500'])],
    [dia('d1', SYS, ['往来余额 > 0？']), byp('b1', ['余额 = 0：直接经济结清', '（本 case 不走）'])],
    [band('阶段三　第二次报销冲备用金（V5 · 同一申请再建报销单）')],
    [act('a3', EMP, ['同一申请再建报销单：', '消费 300、收票、确认 300、', '保存明细、提交'], 'V5 / 步1–4')],
    [act('s6', SYS, ['征召 + 门禁 → 提交生效、', '材料冻结'], '§7.1 / 步4')],
    [act('p3', APPR, ['报销审批：整单批准'], '步5')],
    [act('s7', SYS, ['认账冲往来 300：', '余额 500 − 300 = +200', 'V5：本张结清、', '借款留余额 +200'], '步6–8'), ext('e3', ['借款冻结转消耗 300'])],
    [dia('d2', SYS, ['往来余额 > 0？']), byp('b2', ['余额 = 0：直接结清', '（本 case 不走）'])],
    [band('阶段四　退款经济结清（UC-01-03 步1–8 · V1）')],
    [act('a4', EMP, ['选择原备用金申请，发起结清', '（本人；财务亦可发起）'], '步1')],
    [act('s8', SYS, ['核验已放款、余额 +200 > 0；', '形成退款安排（200、', '方向＝员工向公司付款）'], '步2–3')],
    [act('a5', EMP, ['网银退款后对退款安排', '声明「已办理」→ 待匹配'], '步4–5'), { kind: 'note', id: 'n1', lane: APPR, lines: ['退款声明归借款员工本人；', '出纳不代声明，只匹配。'] }],
    [act('c2', CASH, ['导入退款流水并发起匹配'], '步6 / UC-13-01/02')],
    [act('s9', SYS, ['匹配成立 → 登记退款、冲减欠款', '往来余额归零（200 − 200 = 0）'], '步6–7')],
    [act('s10', SYS, ['登记原备用金经济结清'], '步8', true)],
    [{ kind: 'end', id: 'en', lane: SYS }],
  ],
  edges: [
    flow('st', 'a1'), flow('a1', 's1'), flow('s1', 'p1'), flow('p1', 's2'),
    flow('s2', 'c1'), flow('c1', 's3'), flow('s3', 'a2'), flow('a2', 's4'),
    flow('s4', 'p2'), flow('p2', 's5'), flow('s5', 'd1'), flow('d1', 'a3', '是'),
    flow('a3', 's6'), flow('s6', 'p3'), flow('p3', 's7'), flow('s7', 'd2'),
    flow('d2', 'a4', '是'), flow('a4', 's8'), flow('s8', 'a5'), flow('a5', 'c2'),
    flow('c2', 's9'), flow('s9', 's10'), flow('s10', 'en'),
    { kind: 'no', from: 'd1', to: 'b1' }, { kind: 'no', from: 'd2', to: 'b2' },
    { kind: 'side', from: 's1', to: 'e1' }, { kind: 'side', from: 's5', to: 'e2' },
    { kind: 'side', from: 's7', to: 'e3' }, { kind: 'note', from: 'a5', to: 'n1' },
  ],
  legend: [
    '用例锚点：UC-01-01 步1–10；UC-02-02 步1–8（V5 分次）×2；UC-01-03 步1–8（V1）；UC-13-01 / UC-13-02',
    'case 金额链：借款 1000 → 报销 500 → +500 → 报销 300 → +200 → 退款 200 → 0 → 经济结清',
    '仅正常场景：补付（余额<0）、平账、驳回/作废等变体由自动化验收承担；虚线框仅为旁路提示。前置：用户/角色/流程职责/账号首改等基础数据预先准备（不在本图）。',
  ],
});