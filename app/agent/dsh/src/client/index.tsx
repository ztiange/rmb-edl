/**
 * RMB 工作台的 client 半面。
 *
 * 布局：路线 A —— 接管左栏（业务菜单 + 本人任务），中央注册自有 `main` key，
 * 面板内是「业务区 + 右侧原生会话」。会话面板（`main.conversation`）不再渲染，
 * 因此全页只有一个可编辑 Composer。
 *
 * 数据：任务清单、任务详情与会话绑定都来自 host 的 `/rmb/workspace/*`
 * （`lib/workspace/routes.mjs`）；浏览器不持有助手令牌，也不直连助手通道。
 *
 * 本文件只依赖平台模块表里的 react；所有 @deepseek-ai/* 都是 `import type`，
 * 编译期擦除，运行时不需要它们出现在模块表里。
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { bindSession } from './api'
import { ApplicationForm } from './application-form'
import type { DraftProposal } from './api'
import { DetailCard, actionsOf, blockedReasonOf, type ActionInfo } from './renderers'
import { useSessionReference, type SessionRef } from './session'
import { isSupportedTask, taskTypeLabel, workbench, type MenuId } from './store'

export const name = 'rmb-workspace'
export const inject = ['slots', 'layout', 'sessions']

const PANEL_ID = 'rmb-workspace' as MainPanelId

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /**
     * 面板内的会话座位。工作台面板是 root 作用域，只有声明了 session 作用域子槽，
     * 框架才会把 `SessionProvider` 注入到 props 里（见 §2.2）。
     */
    'rmb.workbench.session': { kind: 'single'; scope: 'session' }
  }
}

/** apply 期间挂上的实例，供面板组件取用（单页单实例）。 */
let clientCtx: ClientContext | null = null
const CSS_TAG = 'dsh-rmb-workspace'

const STYLES = `
.rmb-sidebar { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #173229; color: #cad8d0; }
.rmb-brand { display: flex; align-items: center; gap: 10px; padding: 18px 16px 14px; }
.rmb-brand-mark { width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid #789084; border-radius: 5px; font-size: 17px; color: #f4e8cf; }
.rmb-brand-name { font-size: 14px; font-weight: 600; }
.rmb-brand-sub { display: block; font-size: 9px; letter-spacing: 1.6px; color: #9db3a8; }
.rmb-nav { display: flex; flex-direction: column; gap: 2px; padding: 4px 10px 12px; }
.rmb-nav-label { padding: 0 8px 6px; font-size: 10px; letter-spacing: 1.2px; color: #9db3a8; text-transform: uppercase; }
.rmb-nav-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 0; border-radius: 4px; background: none; color: #cad8d0; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.rmb-nav-item:hover { background: #24443a; color: #fff; }
.rmb-nav-item[aria-current="page"] { background: #2c493d; color: #fff; }
.rmb-tasks { display: flex; flex-direction: column; min-height: 0; flex: 1; border-top: 1px solid #2c4438; padding-top: 12px; }
.rmb-tasks-head { display: flex; align-items: center; gap: 8px; padding: 0 16px 8px; font-size: 12px; color: #edf1ed; }
.rmb-tasks-head button { margin-left: auto; border: 1px solid #3f5a4d; border-radius: 3px; background: none; color: #cad8d0; font: inherit; font-size: 10px; padding: 2px 6px; cursor: pointer; }
.rmb-tasks-head button:hover { background: #24443a; color: #fff; }
.rmb-task-count { padding: 0 6px; border-radius: 999px; background: #3a5a4b; font-size: 10px; }
.rmb-task-list { display: flex; flex-direction: column; gap: 4px; padding: 0 10px 12px; overflow: auto; }
.rmb-task { display: block; width: 100%; padding: 9px 10px; border: 1px solid transparent; border-left: 2px solid transparent; border-radius: 3px; background: none; color: #dce5df; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.rmb-task:hover { background: #1e4034; }
.rmb-task[aria-current="true"] { background: #2c493d; border-color: #415b4d; border-left-color: #dfbd83; }
.rmb-task-kind { display: block; font-size: 10px; color: #9db3a8; }
.rmb-task-name { display: block; margin-top: 2px; }
.rmb-task-sub { display: block; margin-top: 2px; font-size: 11px; color: #9db3a8; }
.rmb-task-note { display: block; margin-top: 3px; font-size: 10px; color: #c8a86a; }
.rmb-new-row { padding: 0 10px 10px; }
.rmb-btn-block { width: 100%; text-align: center; }
.rmb-form { display: flex; flex-direction: column; gap: 10px; max-width: 520px; }
.rmb-proposal { margin: 10px 0; padding: 10px 12px; border: 1px solid #dfd3b4; border-left: 3px solid #c8a86a; border-radius: 4px; background: #fdf8ec; }
.rmb-proposal-title { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #5c4a22; }
.rmb-proposal-fields { margin: 0 0 6px; padding-left: 18px; font-size: 12px; color: #5c4a22; }
.rmb-proposal-fields li { line-height: 1.7; }
.rmb-static { padding: 6px 8px; border: 1px dashed #d8d3c4; border-radius: 4px; font-size: 12px; color: #43514b; }
.rmb-task-hint { padding: 4px 16px 10px; font-size: 11px; color: #9db3a8; line-height: 1.6; }
.rmb-task-hint[data-tone="error"] { color: #f0b0a0; }
.rmb-foot { padding: 10px 14px 14px; border-top: 1px solid #2c4438; font-size: 11px; color: #9db3a8; }
.rmb-user { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid #2c4438; }
.rmb-avatar { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: #3a5a4b; font-size: 12px; }
.rmb-user-meta { display: flex; flex-direction: column; line-height: 1.4; }
.rmb-user-name { font-size: 12px; color: #edf1ed; }
.rmb-user-role { font-size: 10px; color: #9db3a8; }
.rmb-rail { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 14px 0; }
.rmb-rail-btn { width: 32px; height: 32px; display: grid; place-items: center; border: 1px solid #3f5a4d; border-radius: 4px; background: none; color: #cad8d0; font: inherit; cursor: pointer; }
.rmb-rail-btn:hover { background: #24443a; color: #fff; }
.rmb-rail-mark { width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid #789084; border-radius: 5px; font-size: 17px; color: #f4e8cf; }
@media (max-width: 1180px) { .rmb-chat-col { width: 320px; } }
.rmb-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-canvas, #f7f6f2); color: var(--dsw-alias-label-primary, #23312b); }
.rmb-panel-head { display: flex; align-items: center; gap: 12px; padding: 14px 22px; border-bottom: 1px solid #e2e0d8; }
.rmb-panel-title { font-size: 15px; font-weight: 600; }
.rmb-panel-sub { font-size: 12px; color: #7b8a83; }
.rmb-panel-head .rmb-btn { margin-left: auto; }
.rmb-panel-body { flex: 1; min-height: 0; display: flex; overflow: hidden; }
.rmb-main-col { flex: 1; min-width: 0; overflow: auto; padding: 24px 22px; display: flex; flex-direction: column; gap: 14px; }
.rmb-chat-col { width: 390px; flex: 0 0 auto; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid #e2e0d8; background: #fdfdfa; }
.rmb-chat-head { position: relative; z-index: 20; display: flex; align-items: center; gap: 9px; padding: 12px 14px; border-bottom: 1px solid #e2e0d8; flex: 0 0 auto; }
.rmb-chat-head h2 { margin: 0; font-size: 13px; font-weight: 600; }
.rmb-chat-mode { font-size: 10px; color: #7b8a83; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rmb-chat-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.rmb-chat-body > * { min-height: 0; }
.rmb-chat-empty { padding: 18px 16px; font-size: 12px; color: #7b8a83; }
.rmb-chat-tools { position: relative; margin-left: auto; display: flex; gap: 6px; }
.rmb-chat-head button { margin-left: 0; }
.rmb-history { position: absolute; top: 30px; right: 0; z-index: 5; width: 260px; max-height: 320px; overflow: auto; padding: 6px; border: 1px solid #ddd8ca; border-radius: 6px; background: #fff; box-shadow: 0 8px 24px #0000001a; }
.rmb-history-item { display: block; width: 100%; padding: 7px 8px; border: 0; border-radius: 4px; background: none; font: inherit; font-size: 12px; text-align: left; color: #23312b; cursor: pointer; }
.rmb-history-item:hover { background: #f1efe7; }
.rmb-history-item[aria-current="true"] { background: #eee9db; font-weight: 600; }
.rmb-history-empty { padding: 8px; font-size: 12px; color: #7b8a83; }
.rmb-card { border: 1px solid #e2e0d8; border-radius: 6px; background: #fff; padding: 16px 18px; max-width: 760px; }
.rmb-card h3 { margin: 0 0 8px; font-size: 14px; }
.rmb-card p { margin: 0 0 6px; font-size: 13px; line-height: 1.7; color: #43514b; }
.rmb-card .rmb-muted { color: #7b8a83; font-size: 12px; }
.rmb-btn { align-self: flex-start; border: 1px solid #cdc8ba; border-radius: 4px; background: #fff; padding: 6px 12px; font: inherit; font-size: 12px; cursor: pointer; }
.rmb-btn:hover { border-color: #a8a191; }
.rmb-btn:disabled { opacity: .55; cursor: default; }
.rmb-btn-primary { border-color: #173229; background: #173229; color: #f4e8cf; }
.rmb-btn-primary:hover { border-color: #2c493d; background: #2c493d; }
.rmb-action-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
.rmb-confirm { display: flex; flex-direction: column; gap: 6px; }
.rmb-confirm-title { margin: 0; font-size: 13px; font-weight: 600; }
.rmb-input { border: 1px solid #cdc8ba; border-radius: 4px; background: #fff; padding: 6px 8px; font: inherit; font-size: 12px; min-width: 200px; }
.rmb-input:focus { outline: 2px solid #dfbd83; outline-offset: 1px; }
.rmb-field { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #7b8a83; }
.rmb-field textarea { min-width: 0; width: 100%; resize: vertical; }
.rmb-error { margin: 0; font-size: 12px; color: #b4573f; }
.rmb-link { border: 0; background: none; padding: 0 2px; font: inherit; font-size: 12px; color: #2c5f2d; text-decoration: underline; cursor: pointer; }
.rmb-banner { display: flex; flex-direction: column; gap: 4px; max-width: 760px; border: 1px solid #dfd3b4; border-left: 3px solid #c8a86a; border-radius: 4px; background: #fdf8ec; padding: 10px 12px; font-size: 12px; color: #5c4a22; }
.rmb-banner[data-tone="error"] { border-color: #e0c3ba; border-left-color: #b4573f; background: #fdf1ee; color: #6d2f21; }
.rmb-banner strong { font-size: 12px; }
.rmb-banner p { margin: 0; line-height: 1.6; }
.rmb-kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 0; font-size: 12px; }
.rmb-kv dt { color: #7b8a83; }
.rmb-kv dd { margin: 0; color: #2b3a33; word-break: break-word; }
.rmb-facts { max-height: 320px; overflow: auto; border-top: 1px dashed #e2e0d8; padding-top: 8px; }
.rmb-loading { font-size: 12px; color: #7b8a83; }
`

interface PanelSessionSeat {
  /** 由框架注入：entry 声明了 session 作用域子槽时才有。 */
  SessionProvider?: (props: { session?: SessionRef; children: ReactNode }) => ReactNode
  /** 由框架注入：渲染已注册的 Factory。 */
  renderFactorySlot?: (
    name: 'conversation.content',
    props: { variant: 'embedded'; phase: 'settling' | 'hero' | 'active'; hero: boolean },
  ) => ReactNode
  /** 声明了子槽就必须消费它：这里渲染会话座位（暂时没有任何 occupancy）。 */
  renderSlot?: (key: 'rmb.workbench.session', owner: object) => ReactNode
}

const MENUS: Array<{ id: MenuId; label: string }> = [
  { id: 'overview', label: '工作概览' },
  { id: 'reports', label: '报销单据' },
  { id: 'advances', label: '备用金申请' },
]

/** 订阅工作台状态（左栏与面板共用同一份）。 */
function useWorkbench() {
  return useSyncExternalStore(workbench.subscribe, workbench.getState, workbench.getState)
}

/** 来源：流程任务 / Case 任务；未知就原样，不编。 */
function sourceLabel(kind: string | null): string {
  if (kind === 'process') return '流程任务'
  if (kind === 'case') return 'Case 任务'
  return kind ?? '未知'
}

/** 任务状态码 → 中文；没登记的原样显示。 */
const TASK_STATUS_LABELS: Record<string, string> = {
  processing: '处理中',
  pending: '待办理',
  draft: '草稿',
  done: '已完成',
  cancelled: '已取消',
}
function statusLabel(status: string): string {
  return TASK_STATUS_LABELS[status] ?? status
}

/** ISO → 本地 yyyy-MM-dd HH:mm；解析不了原样返回。 */
function clockOf(value: string | null): string {
  if (value === null || value === '') return '未知'
  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) return value
  const date = new Date(parsed)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 历史条目里的时间：只显示时分，日期对同一天的会话没有信息量。 */
function timeOf(iso: string): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  const date = new Date(parsed)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== '' ? error.message : String(error)
}

function Sidebar(props: {
  collapsed: boolean
  renderSlot?: (key: 'sidebar.settings', owner: { wide: boolean }) => ReactNode
}): ReactNode {
  const state = useWorkbench()
  if (props.collapsed) {
    return (
      <div className="rmb-sidebar rmb-rail" aria-label="主导航（收起）">
        <button
          type="button"
          className="rmb-rail-btn"
          aria-label="展开导航"
          onClick={() => clientCtx?.layout.toggleSidebar()}
        >
          ☰
        </button>
        <span className="rmb-rail-mark">账</span>
      </div>
    )
  }
  const { tasks, selection, status } = state
  return (
    <div className="rmb-sidebar" aria-label="主导航与任务">
      <div className="rmb-brand">
        <span className="rmb-brand-mark">账</span>
        <div>
          <div className="rmb-brand-name">费用工作台</div>
          <span className="rmb-brand-sub">RMB · AGENT WORKSPACE</span>
        </div>
      </div>
      <nav className="rmb-nav" aria-label="业务导航">
        <div className="rmb-nav-label">Workspace</div>
        {MENUS.map((menu) => (
          <button
            key={menu.id}
            type="button"
            className="rmb-nav-item"
            aria-current={state.menu === menu.id ? 'page' : undefined}
            onClick={() => workbench.setMenu(menu.id)}
          >
            {menu.label}
          </button>
        ))}
      </nav>
      <section className="rmb-tasks" aria-label="我的任务">
        <div className="rmb-tasks-head">
          <strong>我的任务</strong>
          <span className="rmb-task-count">{tasks.phase === 'ready' ? tasks.items.length : '–'}</span>
          <button type="button" onClick={() => void workbench.refreshTasks()} aria-label="刷新任务清单">
            刷新
          </button>
        </div>
        <div className="rmb-new-row">
          <button
            type="button"
            className="rmb-btn rmb-btn-primary rmb-btn-block"
            onClick={() => void workbench.startNewApplication().catch((error) => workbench.sessionFailed(String(error)))}
          >
            + 新建备用金申请
          </button>
        </div>
        {tasks.phase === 'loading' && tasks.items.length === 0 ? (
          <p className="rmb-task-hint">正在读取任务…</p>
        ) : null}
        {tasks.phase === 'error' ? (
          <p className="rmb-task-hint" data-tone="error">
            任务清单读取失败：{tasks.error}
            {status.phase === 'ready' && status.value?.token.configured === false
              ? '（host 没有配置助手令牌）'
              : ''}
          </p>
        ) : null}
        {tasks.phase === 'ready' && tasks.items.length === 0 ? (
          <p className="rmb-task-hint">当前没有在办任务。</p>
        ) : null}
        <nav className="rmb-task-list" aria-label="任务列表">
          {tasks.items.map((task) => {
            const active = selection.taskId === task.taskId
            const unsupported = !isSupportedTask(task)
            return (
              <button
                key={task.taskId}
                type="button"
                className="rmb-task"
                aria-current={active ? 'true' : undefined}
                onClick={() => void workbench.select(task.taskId)}
              >
                <span className="rmb-task-kind">{taskTypeLabel(task.taskType)}</span>
                <span className="rmb-task-name">{task.taskName || `任务 ${task.taskId}`}</span>
                {task.description ? <span className="rmb-task-sub">{task.description}</span> : null}
                {unsupported ? <span className="rmb-task-note">该类型暂未接入详情</span> : null}
              </button>
            )
          })}
        </nav>
      </section>
      <div className="rmb-foot">
        {status.phase === 'ready' && status.value?.ok
          ? `DSH PROFILE · rmb-workspace · ${status.value.employeeName ?? status.value.accountId ?? '未知账号'}`
          : 'DSH PROFILE · rmb-workspace'}
      </div>
      {props.renderSlot ? props.renderSlot('sidebar.settings', { wide: true }) : null}
      <div className="rmb-user">
        <div className="rmb-avatar">
          {(status.phase === 'ready' ? (status.value?.employeeName ?? '').slice(0, 1) : '') || '账'}
        </div>
        <div className="rmb-user-meta">
          <span className="rmb-user-name">
            {status.phase === 'ready' && status.value?.employeeName
              ? status.value.employeeName
              : '未识别身份'}
          </span>
          <span className="rmb-user-role">
            {status.phase === 'ready' && status.value?.accountId
              ? `${status.value.accountId} · 令牌身份`
              : '等待 host 核实令牌'}
          </span>
        </div>
      </div>
    </div>
  )
}

/** 状态横幅：把「没配令牌」「令牌过期」「后端不通」「未挂载」分开说清。 */
function StatusBanners(): ReactNode {
  const state = useWorkbench()
  const { status } = state
  if (status.phase === 'loading') return <p className="rmb-loading">正在读取 host 状态…</p>
  if (status.phase === 'error') {
    return (
      <div className="rmb-banner" data-tone="error">
        <strong>读不到工作台后端</strong>
        <p>{status.error}</p>
        <p>页面仍可使用原生会话，但任务清单与绑定不可用。</p>
      </div>
    )
  }
  const value = status.value
  if (value === undefined || value.ok) {
    if (value !== undefined && value.ok && value.token.expired === true) {
      return (
        <div className="rmb-banner">
          <strong>助手令牌已过期</strong>
          <p>
            过期时间 {value.token.expiresAt ?? '未知'}。读与写都会失败；请到页面通道「助手接入」重新签发，
            然后重启 DSH 实例（host 只从进程环境读取令牌，不支持在页面内续期）。
          </p>
        </div>
      )
    }
    return null
  }
  return (
    <div className="rmb-banner" data-tone="error">
      <strong>工作台后端未就绪</strong>
      <p>{value.error?.message ?? '未知原因'}</p>
      <p>
        后端：{value.backend}（{value.serverNamespace}）
      </p>
    </div>
  )
}

/**
 * 助手的填表建议卡片。
 *
 * 两种情形共用一张卡：表单已经开着就「采用并填入」；表单没开（比如在草稿任务页说
 * 「修改金额到 4000」）就先「打开修改并填入」——打开的表单预填建议值，之后和新建时一样可改可存。
 */
function ProposalCard(props: {
  proposal: DraftProposal
  canOpenEditor: boolean
  onApply: () => void
  onDismiss: () => void
}): ReactNode {
  const fields = props.proposal.fields
  return (
    <section className="rmb-proposal" role="group" aria-label="助手的填表建议">
      <p className="rmb-proposal-title">
        {props.canOpenEditor ? '助手建议修改这张申请（还没打开表单）' : '助手的填表建议（还没填进表单）'}
      </p>
      <ul className="rmb-proposal-fields">
        {fields.purpose === undefined ? null : <li>事由：{fields.purpose}</li>}
        {fields.costCenter === undefined ? null : <li>费用归属：{fields.costCenter}</li>}
        {fields.amount === undefined ? null : <li>金额：{fields.amount}</li>}
      </ul>
      <div className="rmb-action-row">
        <button type="button" className="rmb-btn rmb-btn-primary" onClick={props.onApply}>
          {props.canOpenEditor ? '打开修改并填入' : '采用并填入'}
        </button>
        <button type="button" className="rmb-btn" onClick={props.onDismiss}>
          忽略
        </button>
        <span className="rmb-muted">采用只改本地表单；提交审批仍要你自己按。</span>
      </div>
    </section>
  )
}

function WorkbenchPanel(props: PanelSessionSeat): ReactNode {
  const state = useWorkbench()
  const { selection, tasks, status } = state
  const [busy, setBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [pendingAction, setPendingAction] = useState<ActionInfo | null>(null)
  const [comment, setComment] = useState('')

  const [confirmBusy, setConfirmBusy] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [pendingAbandon, setPendingAbandon] = useState(false)
  const [abandonReason, setAbandonReason] = useState('')
  const Provider = props.SessionProvider
  const renderFactory = props.renderFactorySlot
  const task = tasks.items.find((item) => item.taskId === selection.taskId)
  const detail = selection.detail

  // 会话引用：跟随 store 里的 sessionId（换任务/换历史会话都只是换它）
  const session = useSessionReference(
    () => clientCtx,
    state.sessionId ?? state.pageSessionId,
    useCallback((message: string) => workbench.sessionFailed(message), []),
  )

  // 开表单时如果还没有会话，就建一条「页面会话」：可以边聊边填，不绑定任何任务
  useEffect(() => {
    const ctx = clientCtx
    if (ctx === null) return
    if (state.editing === null) return
    if (state.sessionId !== null || state.pageSessionId !== null) return
    void ctx.sessions
      .create()
      .then((created) => workbench.setPageSession(String(created)))
      .catch(() => {
        // 建不出来就只是没有会话可用，不影响填表
      })
  }, [state.editing, state.sessionId, state.pageSessionId])

  const startNewSession = useCallback(async (): Promise<void> => {
    const ctx = clientCtx
    const taskId = selection.taskId
    if (!ctx || taskId === null || busy) return
    setBusy(true)
    try {
      const created = await ctx.sessions.create()
      const sessionId = String(created)
      const response = await bindSession(taskId, sessionId)
      workbench.updateBinding(response.binding)
      workbench.showSession(sessionId)
      setHistoryOpen(false)
    } catch (error) {
      workbench.sessionFailed(`新建会话失败：${messageOf(error)}`)
    } finally {
      setBusy(false)
    }
  }, [busy, selection.taskId])

  const actions = detail === undefined ? [] : actionsOf(detail.detail)
  /** 这条任务的申请对象能不能在工作台里改（草稿 / 驳回后修订）。 */
  const draftMode: 'update' | 'revise' = actions.some((item) => item.action === 'revise') ? 'revise' : 'update'
  const editable = actions.some((item) => item.action === 'update' || item.action === 'revise')
  /** 审批类动作后端要求审批意见，界面先拦住，别让人点了才看到报错。 */
  const needsComment = pendingAction !== null && ['approve', 'reject', 'approveFiling', 'rejectFiling'].includes(pendingAction.action)
  /** 工作台里能直接落锤的动作（与 host 的 CONFIRM_ENDPOINTS 对齐）。 */
  const CONFIRMABLE_ACTIONS = ['approve', 'reject', 'approveFiling', 'rejectFiling', 'declare', 'submit']
  /** 需要人填文字、且这段文字会进业务记录的动作（意见/说明）。 */
  const INPUT_ACTIONS = ['approve', 'reject', 'approveFiling', 'rejectFiling']
  /** 会打开表单的动作。 */
  const FORM_ACTIONS = ['update', 'revise']
  /** 就地处理、不弹确认框的动作。 */
  const INLINE_ACTIONS = ['abandon']
  const isSupportedAction = (name: string): boolean =>
    CONFIRMABLE_ACTIONS.includes(name) || FORM_ACTIONS.includes(name) || INLINE_ACTIONS.includes(name)
  /** 这个动作能不能在工作台内落锤（与 host 的 CONFIRM_ENDPOINTS 对齐）。 */
  const canConfirmHere = pendingAction !== null
    && ['approve', 'reject', 'approveFiling', 'rejectFiling', 'declare', 'submit'].includes(pendingAction.action)
  const commentLabel = needsComment ? '审批意见（必填）' : pendingAction?.action === 'declare' ? '备注（可留空）' : '说明（可留空）'
  const binding = selection.binding
  const sessions = binding?.sessions ?? []
  const title =
    selection.phase === 'ready' && detail !== undefined
      ? `${taskTypeLabel(detail.task.taskType)} · ${detail.task.taskName}`
      : state.menu === null || state.menu === 'overview'
        ? '工作概览'
        : MENUS.find((menu) => menu.id === state.menu)?.label ?? '工作台'

  /**
   * 落锤的唯一入口。
   *
   * 两次调用是刻意的：第一次拿服务端摘要（不执行），第二次带确认凭据才执行。
   * 摘要是服务端**在那一刻**按对象事实生成的，界面不能改写——它保证「要执行什么被摊开」，
   * 而不是「按键的是人」（令牌持有者同样看得到凭据，见计划 §4 的诚实说明）。
   */
  const confirmFor = async (action: string, commentText: string): Promise<void> => {
    if (confirmBusy) return
    setConfirmBusy(true)
    setConfirmError(null)
    try {
      await workbench.confirm(action, commentText === '' ? undefined : commentText, state.confirmation?.proposalId)
      // 只拿到待确认摘要时**不能**收起确认框：下一步要把摘要摆出来让人点「确认并执行」
      if (workbench.getState().confirmation === null) {
        setPendingAction(null)
        setComment('')
      }
    } catch (error) {
      setConfirmError(messageOf(error))
    } finally {
      setConfirmBusy(false)
    }
  }

  const runConfirm = async (): Promise<void> => {
    if (pendingAction === null) return
    await confirmFor(pendingAction.action, comment.trim())
  }

  return (
    <div className="rmb-panel" aria-label="业务内容" data-task-id={selection.taskId ?? ''}>
      <div className="rmb-panel-head">
        <div>
          <div className="rmb-panel-title">{title}</div>
          <div className="rmb-panel-sub">
            {selection.phase === 'selecting'
              ? '正在读取任务详情与会话…'
              : selection.phase === 'error'
                ? '任务读取失败'
                : detail !== undefined
                  ? `任务 ${detail.task.taskId}${detail.task.status ? ` · ${statusLabel(detail.task.status)}` : ''}`
                  : '从左侧选择一个任务'}
          </div>
        </div>
        <button
          type="button"
          className="rmb-btn"
          aria-pressed={!state.chatCollapsed}
          onClick={() => workbench.toggleChat()}
        >
          {state.chatCollapsed ? '显示会话' : '收起会话'}
        </button>
      </div>
      <div className="rmb-panel-body">
        <div className="rmb-main-col">
          <StatusBanners />
          {selection.phase === 'error' ? (
            <div className="rmb-banner" data-tone="error">
              <strong>任务读取失败</strong>
              <p>{selection.error}</p>
              <p>这不代表任务已完成；可能是无权限、已结束或后端不可达。</p>
            </div>
          ) : null}
          {selection.phase === 'selecting' ? <p className="rmb-loading">正在读取任务详情…</p> : null}
          {state.proposal === null ? null : (
            <ProposalCard
              proposal={state.proposal}
              canOpenEditor={editable && state.editing === null}
              onApply={() => {
                if (!editable || state.editing !== null) {
                  void workbench.acceptProposal()
                  return
                }
                const seed = state.proposal?.fields
                void workbench
                  .startEditApplication(draftMode, seed)
                  .then(() => workbench.acceptProposal())
                  .catch((error) => setConfirmError(String(error)))
              }}
              onDismiss={() => void workbench.dismissProposal()}
            />
          )}
          {state.editing === null || state.applicationOptions === null ? null : (
            <ApplicationForm
              key={state.editorKey}
              options={state.applicationOptions}
              initial={{
                ...(state.editing.mode === 'new'
                  ? {}
                  : {
                      purpose: String((detail?.detail as Record<string, unknown> | undefined)?.purpose ?? ''),
                      costCenter: String((detail?.detail as Record<string, unknown> | undefined)?.costCenter ?? ''),
                      amount: String((detail?.detail as Record<string, unknown> | undefined)?.amount ?? ''),
                    }),
                ...(state.editorSeed ?? {}),
              }}
              saveLabel={state.editing.mode === 'new' ? '保存草稿' : state.editing.mode === 'revise' ? '保存修订' : '保存修改'}
              onSave={(material) =>
                state.editing?.mode === 'new'
                  ? workbench.saveNewApplication(material)
                  : workbench.saveApplicationChanges(material, state.editing?.mode === 'revise' ? 'revise' : 'update')
              }
              onCancel={() => workbench.closeEditor()}
            />
          )}
          {detail !== undefined ? (
            <>
              <section className="rmb-card">
                <h3>{detail.task.taskName || `任务 ${detail.task.taskId}`}</h3>
                <dl className="rmb-kv">
                  <dt>任务类型</dt>
                  <dd>{taskTypeLabel(detail.task.taskType)}</dd>
                  <dt>来源</dt>
                  <dd>{sourceLabel(detail.task.sourceKind)}</dd>
                  <dt>生成时间</dt>
                  <dd>{clockOf(detail.task.since)}</dd>
                </dl>
                <p className="rmb-muted">事实读取于 {clockOf(detail.asOf)}；办理前会重新核对。</p>
              </section>
              {detail.blockedReason ? (
                <div className="rmb-banner" data-tone="error">
                  <strong>暂时无法办理</strong>
                  <p>{detail.blockedReason}</p>
                </div>
              ) : null}
              <DetailCard
                objectType={detail.objectType}
                facts={detail.detail}
                blockedReason={detail.blockedReason}
              />
              <section className="rmb-card">
                <h3>办理</h3>
                {actions.length === 0 ? (
                  <p className="rmb-muted">{blockedReasonOf(detail.detail) ?? '这条任务当前没有可办动作。'}</p>
                ) : pendingAction === null ? (
                  <>
                    <div className="rmb-action-row">
                      {actions.map((action) => (
                        <button
                          key={action.action}
                          type="button"
                          className={['approve', 'approveFiling', 'submit'].includes(action.action) ? 'rmb-btn rmb-btn-primary' : 'rmb-btn'}
                          disabled={!isSupportedAction(action.action)}
                          title={isSupportedAction(action.action) ? undefined : '这个动作还没接入工作台，请到页面通道办理'}
                          onClick={() => {
                            if (!isSupportedAction(action.action)) return
                            if (action.action === 'update' || action.action === 'revise') {
                              void workbench
                                .startEditApplication(action.action === 'revise' ? 'revise' : 'update')
                                .catch((error) => setConfirmError(String(error)))
                              return
                            }
                            if (action.action === 'abandon') {
                              setPendingAbandon(true)
                              setAbandonReason('')
                              setConfirmError(null)
                              return
                            }
                            setPendingAction(action)
                            setComment('')
                            setConfirmError(null)
                            workbench.closeConfirmation()
                            // 无输入的动作（声明已办理、提交审批）没有备注要填，后端也不收：
                            // 直接进「看服务端摘要」这一步，别让人先填一段没人要的文字
                            if (!INPUT_ACTIONS.includes(action.action)) void confirmFor(action.action, '')
                          }}
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                    <p className="rmb-muted">
                      确认由你本人完成：提交前 host 会重新读一次任务，核对动作与对象再落锤。
                    </p>
                    {actions.some((action) => !isSupportedAction(action.action)) ? (
                      <p className="rmb-muted">
                        灰掉的动作还没接入工作台（如报销填报的选票/配对），请用页面通道处理。
                      </p>
                    ) : null}
                    {pendingAbandon ? (
                      <div className="rmb-confirm">
                        <p className="rmb-confirm-title">作废这张申请（留痕，不可再提交）</p>
                        <label className="rmb-field">
                          <span>作废原因（必填）</span>
                          <input
                            className="rmb-input"
                            value={abandonReason}
                            onChange={(event) => setAbandonReason(event.target.value)}
                          />
                        </label>
                        <div className="rmb-action-row">
                          <button
                            type="button"
                            className="rmb-btn rmb-btn-primary"
                            disabled={confirmBusy || abandonReason.trim() === ''}
                            onClick={() => {
                              setConfirmBusy(true)
                              setConfirmError(null)
                              void workbench
                                .abandon(abandonReason.trim())
                                .then(() => setPendingAbandon(false))
                                .catch((error) => setConfirmError(String(error)))
                                .finally(() => setConfirmBusy(false))
                            }}
                          >
                            {confirmBusy ? '提交中…' : '确认作废'}
                          </button>
                          <button type="button" className="rmb-btn" onClick={() => setPendingAbandon(false)}>
                            取消
                          </button>
                        </div>
                        {confirmError === null ? null : <p className="rmb-error">{confirmError}</p>}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="rmb-confirm">
                    <p className="rmb-confirm-title">
                      确认「{pendingAction.label}」：{detail.task.taskName}
                      {detail.objectType ? ` · ${detail.objectType} #${detail.objectId ?? '?'}` : ''}
                    </p>
                    {state.confirmation === null ? (
                      <>
                        {INPUT_ACTIONS.includes(pendingAction.action) ? (
                          <label className="rmb-field">
                            <span>{commentLabel}</span>
                            <textarea
                              className="rmb-input"
                              rows={2}
                              value={comment}
                              onChange={(event) => setComment(event.target.value)}
                              placeholder="例如：同意，按申请金额审批"
                            />
                          </label>
                        ) : (
                          <p className="rmb-muted">这一步没有要填的内容；点下面的按钮会先给你看服务端生成的摘要。</p>
                        )}
                        <div className="rmb-action-row">
                          <button
                            type="button"
                            className="rmb-btn rmb-btn-primary"
                            disabled={confirmBusy || (needsComment && comment.trim() === '')}
                            onClick={() => void runConfirm()}
                          >
                            {confirmBusy ? '提交中…' : `确认${pendingAction.label}`}
                          </button>
                          <button type="button" className="rmb-btn" disabled={confirmBusy} onClick={() => setPendingAction(null)}>
                            取消
                          </button>
                          <span className="rmb-muted">按服务端此刻给的动作落锤；界面上的旧快照不参与判断。</span>
                        </div>
                      </>
                    ) : (
                      <div className="rmb-proposal">
                        <p className="rmb-proposal-title">服务端生成的确认摘要（还没执行）</p>
                        <ul className="rmb-proposal-fields">
                          {state.confirmation.items.map((item) => (
                            <li key={item.label}>
                              {item.label}：{item.value}
                            </li>
                          ))}
                        </ul>
                        <div className="rmb-action-row">
                          <button type="button" className="rmb-btn rmb-btn-primary" disabled={confirmBusy} onClick={() => void runConfirm()}>
                            {confirmBusy ? '执行中…' : '确认并执行'}
                          </button>
                          <button type="button" className="rmb-btn" disabled={confirmBusy} onClick={() => workbench.closeConfirmation()}>
                            取消
                          </button>
                          <span className="rmb-muted">摘要由助手通道生成、界面不改写；确认凭据一次性、两分钟有效。</span>
                        </div>
                      </div>
                    )}
                    {confirmError === null ? null : <p className="rmb-error">{confirmError}</p>}
                    {selection.confirm ? (
                      <p className="rmb-muted">
                        也可以
                        <button
                          type="button"
                          className="rmb-link"
                          onClick={() => window.open(selection.confirm?.url, '_blank', 'noopener,noreferrer')}
                        >
                          去页面通道
                        </button>
                        办理（两个应用各有入口，本工作台不借用它的登录态）。
                      </p>
                    ) : null}
                  </div>
                )}
              </section>
            </>
          ) : null}
          {selection.phase === 'idle' ? (
            <section className="rmb-card">
              <h3>{state.menu === null || state.menu === 'overview' ? '工作概览' : title}</h3>
              <p>
                左侧「我的任务」列出本人名下在办任务。选中一条后，这里显示任务详情与允许动作，
                右侧是与该任务绑定的助手会话。
              </p>
              {state.menu !== null && state.menu !== 'overview' ? (
                <p className="rmb-muted">
                  该菜单的业务列表页尚未接入（P3）；当前只用任务清单与任务详情。
                </p>
              ) : null}
              {status.phase === 'ready' && status.value?.token.expired === true ? (
                <p className="rmb-muted">令牌已过期，重新签发并重启后再试。</p>
              ) : null}
            </section>
          ) : null}
        </div>
        {state.chatCollapsed ? null : (
          <section className="rmb-chat-col" aria-label="工作助手">
            <header className="rmb-chat-head">
              <h2>工作助手</h2>
              <span className="rmb-chat-mode">
                {selection.phase === 'ready' && binding !== undefined
                  ? binding.label
                  : state.pageSessionId !== null
                    ? '页面会话'
                    : '未绑定任务'}
              </span>
              <div className="rmb-chat-tools">
                <button
                  type="button"
                  className="rmb-btn"
                  onClick={() => setHistoryOpen((open) => !open)}
                  aria-expanded={historyOpen}
                  disabled={binding === undefined}
                >
                  历史
                </button>
                <button
                  type="button"
                  className="rmb-btn"
                  onClick={() => void startNewSession()}
                  disabled={busy || selection.taskId === null}
                >
                  新会话
                </button>
                {historyOpen && binding !== undefined ? (
                  <div className="rmb-history" role="menu" aria-label="本任务的会话">
                    {sessions.map((item, index) => (
                      <button
                        key={item.sessionId}
                        type="button"
                        role="menuitem"
                        className="rmb-history-item"
                        aria-current={state.sessionId === item.sessionId ? 'true' : undefined}
                        onClick={() => {
                          workbench.showSession(item.sessionId)
                          setHistoryOpen(false)
                        }}
                      >
                        {item.sessionId === binding.defaultSessionId
                          ? `${binding.label} · 默认`
                          : `新建会话 ${index} · ${timeOf(item.createdAt)}`}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </header>
            <div className="rmb-chat-body">
              {state.sessionError ? (
                <div className="rmb-banner" data-tone="error">
                  <strong>会话不可用</strong>
                  <p>{state.sessionError}</p>
                </div>
              ) : null}
              {Provider !== undefined && renderFactory !== undefined && session !== null ? (
                <Provider session={session}>
                  {props.renderSlot?.('rmb.workbench.session', {})}
                  {renderFactory('conversation.content', {
                    variant: 'embedded',
                    phase: 'active',
                    hero: false,
                  })}
                </Provider>
              ) : (
                <p className="rmb-chat-empty">
                  {selection.taskId === null && state.pageSessionId === null
                    ? '选择一个任务，或打开表单，这里就会显示可用的助手会话。'
                    : '正在准备会话…'}
                </p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

export function apply(ctx: ClientContext): void {
  clientCtx = ctx
  ctx.effect(() => {
    if (document.querySelector(`style[data-plugin-css="${CSS_TAG}"]`)) return () => {}
    const tag = document.createElement('style')
    tag.dataset.plugin = 'dsh-rmb-agent'
    tag.dataset.pluginCss = CSS_TAG
    tag.textContent = STYLES
    document.head.appendChild(tag)
    return () => tag.remove()
  }, 'rmb-workspace: styles')

  ctx.slots.inject('sidebar', () =>
    ctx.slots.register(
      {
        name: 'sidebar',
        children: {
          'sidebar.settings': { kind: 'single', scope: 'root' },
        },
      },
      Sidebar,
    ),
  )

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
        children: { 'rmb.workbench.session': { kind: 'single', scope: 'session' } },
        inject: () => ({}),
      },
      WorkbenchPanel,
    ),
  )

  // 清单与状态在页面加载时读一次；两个座位共用同一份 store，不会重复请求
  void workbench.boot()

  ctx.effect(() => {
    ctx.layout.selectPanel(PANEL_ID)
    return () => {
      ctx.layout.selectPanel(null)
      clientCtx = null
    }
  }, 'rmb-workspace: select panel')
}
