// 静态评审页的最小交互：弹窗、页签、筛选与展开行、待办主从切换、净额试算、编辑器状态预览。
// 无依赖、无构建；直接 file:// 打开即可。

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ── 弹窗 ─────────────────────────────────────────── */
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('is-open');
}
function closeModal(el) {
  if (el) el.classList.remove('is-open');
}

document.addEventListener('click', (event) => {
  const opener = event.target.closest('[data-open]');
  if (opener) {
    openModal(opener.dataset.open);
    return;
  }
  const closer = event.target.closest('[data-close]');
  if (closer) {
    closeModal(closer.closest('.modal-backdrop'));
    return;
  }
  if (event.target.classList.contains('modal-backdrop')) {
    closeModal(event.target);
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    $$('.modal-backdrop.is-open').forEach(closeModal);
  }
});

/* ── 页签：data-tab ↔ data-panel，作用域为所在单据卡 ── */
function initTabs() {
  $$('[data-tabs]').forEach((group) => {
    const tabs = $$('[data-tab]', group);
    const scope = group.closest('.sheet') || document;
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.toggle('is-active', t === tab));
        $$('[data-panel]', scope).forEach((panel) => {
          panel.hidden = panel.dataset.panel !== tab.dataset.tab;
        });
      });
    });
  });
}

/* ── 展开行：按钮 data-toggle 指向明细行 id ─────────── */
function initExpand() {
  $$('[data-toggle]').forEach((button) => {
    const row = document.getElementById(button.dataset.toggle);
    if (!row) return;
    row.dataset.open = String(button.getAttribute('aria-expanded') === 'true');
    row.hidden = row.dataset.open !== 'true';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const open = row.dataset.open !== 'true';
      row.dataset.open = String(open);
      row.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    });
  });
}

/* ── 筛选：data-filter 页签按 data-type 过滤数据行 ──── */
function initFilter() {
  const tabs = $$('[data-filter]');
  if (tabs.length === 0) return;
  const rows = $$('tbody tr[data-type]');
  const detailOf = (row) => {
    const button = $('[data-toggle]', row);
    return button ? document.getElementById(button.dataset.toggle) : null;
  };

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.toggle('is-active', t === tab));
      const type = tab.dataset.filter;
      rows.forEach((row) => {
        const visible = type === 'all' || row.dataset.type === type;
        row.hidden = !visible;
        const detail = detailOf(row);
        if (detail) detail.hidden = !visible || detail.dataset.open !== 'true';
      });
      // 待办页：选中行被筛掉时改选第一条可见行
      const taskRows = rows.filter((row) => row.dataset.task);
      if (taskRows.length === 0) return;
      const selected = taskRows.find((row) => row.classList.contains('is-selected'));
      if (selected && !selected.hidden) return;
      const first = taskRows.find((row) => !row.hidden);
      selectTask(first ? first.dataset.task : '');
    });
  });
}

/* ── 待办：左清单选中 → 右详情切换 ─────────────────── */
function selectTask(taskId) {
  $$('tr[data-task]').forEach((row) => {
    row.classList.toggle('is-selected', row.dataset.task === taskId);
  });
  $$('[data-detail]').forEach((panel) => {
    panel.hidden = panel.dataset.detail !== taskId;
  });
}

function initTodo() {
  const rows = $$('tr[data-task]');
  if (rows.length === 0) return;
  rows.forEach((row) => {
    row.addEventListener('click', () => selectTask(row.dataset.task));
  });
  selectTask(rows[0].dataset.task);
}

/* ── 审批意见弹窗：按动作填标题、后果与必填提示 ─────── */
function initDecision() {
  const modal = $('#decision');
  if (!modal) return;
  $$('[data-decide]').forEach((button) => {
    button.addEventListener('click', () => {
      const { decideTitle, decideKind, decideText, decideOk } = button.dataset;
      const reject = decideKind === 'reject';
      $('#decision-title').textContent = decideTitle;
      $('#decision-text').textContent = decideText;
      $('#decision-banner').className = `banner ${reject ? 'banner-danger' : 'banner-ok'}`;
      $('#decision-mark').textContent = reject ? '驳' : '批';
      const ok = $('#decision-ok');
      ok.textContent = decideOk;
      ok.className = `btn ${reject ? 'btn-danger' : 'btn-primary'}`;
      $('#decision-label').innerHTML = reject
        ? '审批意见<span class="req">*</span>'
        : '审批意见';
      $('#decision-hint').textContent = reject ? '驳回必须填写意见，随单据留痕' : '可留空';
      openModal('decision');
    });
  });
}

/* ── 流水核对：净额试算（净额＝同方向合计－反方向合计）── */
function initMatch() {
  const modal = $('#match');
  if (!modal) return;
  const direction = modal.dataset.direction;
  const target = Math.round(Number(modal.dataset.amount) * 100);
  const checks = $$('.stmt-check', modal);
  const bar = $('#net-bar');
  const manual = $('#match-manual');
  const money = (cents) => (cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const render = () => {
    let same = 0;
    let opposite = 0;
    let picked = 0;
    checks.forEach((check) => {
      if (!check.checked) return;
      picked += 1;
      const cents = Math.round(Number(check.dataset.amount) * 100);
      if (check.dataset.dir === direction) same += cents;
      else opposite += cents;
    });
    const net = same - opposite;
    $('#net-picked').textContent = `${picked} 笔`;
    $('#net-same').textContent = money(same);
    $('#net-opposite').textContent = money(opposite);
    $('#net-value').textContent = money(net);
    const verdict = $('#net-verdict');
    if (picked === 0) {
      bar.className = 'net-bar';
      verdict.textContent = '未勾选流水，只能自动匹配';
      manual.disabled = true;
      return;
    }
    const matched = net === target;
    bar.className = `net-bar ${matched ? 'is-ok' : 'is-bad'}`;
    verdict.textContent = matched ? '与安排金额一致，可人工匹配' : `与安排金额 ${money(target)} 不一致`;
    manual.disabled = !matched;
  };

  checks.forEach((check) => check.addEventListener('change', render));
  render();
}

/* ── 编辑器状态预览（评审用）───────────────────────── */
function applyState(state) {
  document.body.dataset.state = state;
  $$('[data-state-only]').forEach((el) => {
    el.hidden = !el.dataset.stateOnly.split(' ').includes(state);
  });
  $$('[data-set-state]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.setState === state);
  });
}

function initStateSwitch() {
  const buttons = $$('[data-set-state]');
  if (buttons.length === 0) return;
  buttons.forEach((button) => {
    button.addEventListener('click', () => applyState(button.dataset.setState));
  });
  const wanted = new URLSearchParams(location.search).get('state');
  const initial = buttons.some((button) => button.dataset.setState === wanted)
    ? wanted
    : document.body.dataset.state || buttons[0].dataset.setState;
  applyState(initial);
}

initTabs();
initExpand();
initFilter();
initTodo();
initDecision();
initMatch();
initStateSwitch();
