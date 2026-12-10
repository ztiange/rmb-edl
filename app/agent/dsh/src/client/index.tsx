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
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import { bindSession, composeReferenceQuestion, sendDraftHandoff } from './api'
import { FilingEditor } from './filing-editor'
import { MatchEditor } from './match-editor'
import { ObjectForm } from './object-form'
import { StatementImport } from './statement-import'
import { InvoiceImport } from './invoice-import'
import { ApplicationDetailToolView, ApplicationListToolView } from './toolviews'
import type { ActionProposal, ApplicationFacts, CompanyFacts, DraftProposal, FormSpec, InvoiceFacts, WireTaskDetail } from './api'
import { APPLICATION_STATUS, DetailCard, actionsOf, blockedReasonOf, type ActionInfo } from './renderers'
import { useSessionReference, type SessionRef } from './session'
import { isSupportedTask, taskTypeLabel, workbench, type MenuId, type PendingReference, type StatusState } from './store'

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
.rmb-handoff { margin: 10px 0 4px; padding: 10px 12px; border: 1px dashed #d8d3c4; border-radius: 4px; }
.rmb-handoff-title { font-size: 12px; font-weight: 600; color: #43514b; }
.rmb-handoff-fields { display: flex; gap: 14px; flex-wrap: wrap; margin: 6px 0; }
.rmb-check { display: flex; align-items: center; gap: 5px; font-size: 12px; color: #43514b; cursor: pointer; }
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
.rmb-filing { display: flex; flex-direction: column; gap: 12px; }
.rmb-filing-block { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px dashed #e2e0d8; }
.rmb-filing-head { display: flex; align-items: center; gap: 10px; font-size: 12px; }
.rmb-filing-head .rmb-btn { margin-left: auto; }
.rmb-filing-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.rmb-filing-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rmb-filing-list li .rmb-btn { margin-left: auto; }
.rmb-filing-row { display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; border: 1px solid #e2e0d8; border-radius: 4px; background: #fdfdfa; }
.rmb-filing-row-head { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.rmb-filing-row-head .rmb-btn { margin-left: auto; }
.rmb-loading { font-size: 12px; color: #7b8a83; }
.rmb-browse-head { display: flex; align-items: center; gap: 10px; }
.rmb-browse-head h3 { margin: 0; font-size: 14px; }
.rmb-browse-head .rmb-btn { margin-left: auto; }
.rmb-list { display: flex; flex-direction: column; border: 1px solid #e2e0d8; border-radius: 6px; background: #fff; overflow: hidden; max-width: 760px; }
.rmb-list-row { display: flex; align-items: stretch; gap: 8px; padding-right: 10px; border-top: 1px solid #f0eee6; }
.rmb-list-row:first-child { border-top: 0; }
.rmb-list-row:hover { background: #f7f5ee; }
.rmb-list-open { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 10px 14px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.rmb-list-main { display: flex; align-items: baseline; gap: 12px; }
.rmb-list-purpose { font-size: 13px; color: #23312b; }
.rmb-list-amount { margin-left: auto; font-size: 13px; font-variant-numeric: tabular-nums; }
.rmb-list-sub { display: flex; gap: 12px; font-size: 11px; color: #7b8a83; }
.rmb-ref-toggle { align-self: center; white-space: nowrap; }
.rmb-pager { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #7b8a83; }
.rmb-pager .rmb-btn { align-self: auto; }
.rmb-detail-head { display: flex; align-items: center; gap: 10px; }
.rmb-detail-head .rmb-ref-toggle { margin-left: auto; }
.rmb-refs { flex: 0 0 auto; display: flex; flex-direction: column; gap: 6px; padding: 10px 14px; border-bottom: 1px solid #e2e0d8; background: #faf6ea; }
.rmb-refs-head { display: flex; align-items: baseline; gap: 8px; font-size: 12px; }
.rmb-refs-head .rmb-muted { font-size: 11px; }
.rmb-ref-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.rmb-ref-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 6px 3px 8px; border: 1px solid #d8cfb4; border-radius: 999px; background: #fff; font-size: 11px; color: #43514b; }
.rmb-ref-remove { border: 0; background: none; padding: 0 2px; font: inherit; font-size: 13px; line-height: 1; color: #7b8a83; cursor: pointer; }
.rmb-ref-remove:hover { color: #b4573f; }
.rmb-ref-question { width: 100%; min-width: 0; resize: vertical; }
.rmb-refs .rmb-action-row { margin: 0; }
.rmb-refs .rmb-muted { font-size: 11px; }
.rmb-tool-card { display: flex; flex-direction: column; gap: 6px; border: 1px solid #e2e0d8; border-radius: 6px; background: #fff; padding: 10px 12px; font-size: 12px; }
.rmb-tool-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.rmb-tool-head strong { font-size: 12px; }
.rmb-tool-head .rmb-muted { font-size: 11px; }
.rmb-tool-card p { margin: 0; }
.rmb-tool-card details { font-size: 11px; color: #5c6a63; }
.rmb-tool-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
.rmb-tool-item { display: flex; justify-content: space-between; gap: 8px; border: 1px solid #ece9df; border-radius: 4px; background: #fdfdfa; padding: 5px 8px; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.rmb-tool-item:hover { background: #f4f1e7; }
.rmb-tool-item span:last-child { color: #7b8a83; white-space: nowrap; }
.rmb-tool-raw { margin: 4px 0 0; max-height: 160px; overflow: auto; font-size: 11px; white-space: pre-wrap; word-break: break-word; color: #5c6a63; }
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
  { id: 'invoices', label: '收票' },
  { id: 'invoices-import', label: '发票导入' },
  { id: 'statements', label: '流水导入' },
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

/**
 * 浏览器自建会话（页面会话、「新建会话」）要落在哪。
 *
 * 工作区由 host 在启动时配置好：能归属 DSH 工作区就用 `workspaceId`，否则退到同一个目录的 `cwd`。
 * 没配置就返回 null——这时不建会话，因为会话的 cwd 会悄悄落到进程目录（仓库根），
 * @ 候选与文件工具也就跟着指错地方。
 */
function sessionTargetOf(status: StatusState): { workspaceId: string } | { cwd: string } | null {
  if (status.phase !== 'ready') return null
  const workspace = status.value?.workspace
  if (workspace === undefined || !workspace.configured) return null
  if (workspace.workspaceId !== null) return { workspaceId: workspace.workspaceId }
  return workspace.path === null ? null : { cwd: workspace.path }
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
            onClick={() => void workbench.openMenu(menu.id)}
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
          {(state.formSpecs ?? [])
            .filter((spec) => spec.creatable)
            .map((spec) => (
              <button
                key={spec.objectType}
                type="button"
                className="rmb-btn rmb-btn-primary rmb-btn-block"
                onClick={() =>
                  void workbench.startCreate(spec.objectType).catch((error) => workbench.sessionFailed(String(error)))
                }
              >
                + {spec.createLabel ?? spec.title}
              </button>
            ))}
          {state.specError === null ? null : (
            <p className="rmb-task-hint" data-tone="error">
              表单规格读取失败：{state.specError}
            </p>
          )}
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
        {status.phase === 'ready' && status.value?.workspace.configured && status.value.workspace.path
          ? ` · 工作区 ${status.value.workspace.path.split('/').pop()}`
          : ''}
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
  // 工作区是启动配置：没配好就没有会话、@ 没有候选、助手读不了文件——先说清这一条
  if (value !== undefined && value.workspace !== undefined && !value.workspace.configured) {
    return (
      <div className="rmb-banner" data-tone="error">
        <strong>未配置工作区目录</strong>
        <p>
          {value.workspace.error?.message
            ?? '启动实例时设置 RMB_WORKSPACE_DIR（绝对路径，指向一个已存在的目录）。'}
        </p>
        <p>未配置时不会新建会话（否则会静默落在仓库根上），@ 没有文件候选，助手也读不了文件。配置后重启实例即可。</p>
      </div>
    )
  }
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
  if (value.token.invalid === true || (value.token.configured && value.error?.code === 'agent-token')) {
    return (
      <div className="rmb-banner" data-tone="error">
        <strong>助手令牌已失效</strong>
        <p>{value.error?.message ?? '令牌已过期或被撤销，读与写都会被拒绝。'}</p>
        <p>
          到页面通道「助手接入」重新签发，然后运行 <code>scripts/rmb-workspace.sh reissue</code>
          （或重启对应 DSH 实例）；host 只从进程环境读取令牌，不支持在页面内续期。
        </p>
      </div>
    )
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
 * 字段名按 host 给的目标表单规格显示；规格里没有的键原样显示，不假装认识。
 */
function ProposalCard(props: {
  proposal: DraftProposal
  spec: FormSpec | null
  canOpenEditor: boolean
  /** 当前页面没有能接住这些字段的表单，卡片自己也打不开。 */
  blocked: boolean
  /** 采用失败的说明（如票据板没读出来、任务已切换）。 */
  note: string | null
  onApply: () => void
  onDismiss: () => void
}): ReactNode {
  const fields = props.proposal.fields
  return (
    <section className="rmb-proposal" role="group" aria-label="助手的填表建议">
      <p className="rmb-proposal-title">
        {props.blocked
          ? '助手的填表建议（当前没有可填的表单）'
          : props.canOpenEditor
            ? `助手建议填写这张${props.spec === null ? '单据' : `「${props.spec.title}」`}（还没打开表单）`
            : '助手的填表建议（还没填进表单）'}
      </p>
      <ul className="rmb-proposal-fields">
        {Object.entries(fields).map(([key, value]) => (
          <li key={key}>
            {props.spec?.fields.find((field) => field.key === key)?.label ?? key}：{value}
          </li>
        ))}
      </ul>
      {props.blocked ? (
        <p className="rmb-muted">这些字段不属于当前显示的表单；先打开对应表单（如本单的「+ 登记消费」）再采用。</p>
      ) : null}
      {props.note === null ? null : <p className="rmb-error">{props.note}</p>}
      <div className="rmb-action-row">
        <button
          type="button"
          className="rmb-btn rmb-btn-primary"
          disabled={props.blocked}
          title={props.blocked ? '先在对应界面打开表单，再采用建议' : undefined}
          onClick={props.onApply}
        >
          {props.canOpenEditor ? '打开并填入' : '采用并填入'}
        </button>
        <button type="button" className="rmb-btn" onClick={props.onDismiss}>
          忽略
        </button>
        <span className="rmb-muted">采用只改本地表单；提交审批仍要你自己按。</span>
      </div>
    </section>
  )
}

/**
 * 助手的办理建议卡片。
 *
 * 与填表建议同档：卡片只说明「助手建议办什么、意见写什么、建议勾哪几笔流水」。
 * 点「展开办理」只是把建议填进办理框／就地原因框／匹配编辑器的勾选——不发任何业务请求，
 * 摘要与落锤仍由员工自己按。服务端此刻没给这个动作时按钮不给点：建议是按建议那一刻的
 * actions 给的，可能已过期。
 */
function ActionProposalCard(props: {
  proposal: ActionProposal
  offered: ActionInfo | undefined
  onOpen: () => void
  onDismiss: () => void
}): ReactNode {
  const { proposal } = props
  return (
    <section className="rmb-proposal" role="group" aria-label="助手的办理建议">
      <p className="rmb-proposal-title">助手建议「{proposal.label}」（还没执行）</p>
      <ul className="rmb-proposal-fields">
        {proposal.comment === '' ? null : <li>{proposal.comment}</li>}
        {proposal.statementIds.length === 0 ? null : (
          <li>建议勾选流水：{proposal.statementIds.map((id) => `#${id}`).join('、')}</li>
        )}
      </ul>
      <div className="rmb-action-row">
        <button
          type="button"
          className="rmb-btn rmb-btn-primary"
          disabled={props.offered === undefined}
          title={props.offered === undefined ? '服务端此刻没有给这个动作：先刷新这条任务' : undefined}
          onClick={props.onOpen}
        >
          展开办理
        </button>
        <button type="button" className="rmb-btn" onClick={props.onDismiss}>
          忽略
        </button>
        <span className="rmb-muted">展开只把建议填进办理框；提交仍要你自己按。</span>
      </div>
      {props.offered === undefined ? (
        <p className="rmb-muted">服务端此刻没有给这个动作：可能已被办理或状态已变，刷新后再看。</p>
      ) : null}
    </section>
  )
}

/** 改稿/修订时的初值：按表单规格的字段从对象事实里取，不写死字段名。 */
function initialOf(spec: FormSpec, detail: WireTaskDetail | undefined): Record<string, string> {
  const facts = (detail?.detail ?? {}) as Record<string, unknown>
  const initial: Record<string, string> = {}
  for (const field of spec.fields) {
    const value = facts[field.key]
    initial[field.key] = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
  }
  return initial
}

/** 申请金额：后端给十进制字符串，这里只格式化，不改口径。 */
function applicationAmount(facts: ApplicationFacts): string {
  const amount = typeof facts.amount === 'string' ? facts.amount.trim() : ''
  if (amount === '') return '金额未知'
  const numeric = Number(amount)
  const shown = Number.isFinite(numeric)
    ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : amount
  const currency = typeof facts.currency === 'string' && facts.currency.trim() !== '' ? facts.currency : 'CNY'
  return `${shown} ${currency}`
}

function applicationStatus(facts: ApplicationFacts): string {
  const raw = typeof facts.status === 'string' ? facts.status.trim() : ''
  if (raw === '') return '状态未知'
  return APPLICATION_STATUS[raw] ?? raw
}

/** 引用标签只供人核对；发送时 host 会按 id 重读，不以这段文字作为事实。 */
function applicationRefLabel(facts: ApplicationFacts): string {
  const purpose =
    typeof facts.purpose === 'string' && facts.purpose.trim() !== '' ? facts.purpose.trim() : `申请 #${facts.id}`
  return `${purpose} · ${applicationAmount(facts)}`
}

function applicationReference(facts: ApplicationFacts): PendingReference {
  return { objectType: 'expenseApplication', objectId: facts.id, label: applicationRefLabel(facts) }
}

/**
 * 备用金申请浏览页（只读）。
 *
 * 列表与详情是两次独立读取：点开一笔不重新拉列表，退回来也不重新请求。
 * 页面上没有任何写业务的动作——真提交仍走办理或页面通道。
 */
function ApplicationBrowse(): ReactNode {
  const state = useWorkbench()
  const list = state.applications
  const detail = state.applicationDetail
  const references = workbench.currentReferences()
  const isReferenced = (applicationId: number): boolean =>
    references.some((item) => item.objectType === 'expenseApplication' && item.objectId === applicationId)
  const toggleReference = (facts: ApplicationFacts): void => workbench.toggleReference(applicationReference(facts))

  if (detail.phase !== 'idle') {
    return (
      <>
        <div className="rmb-detail-head">
          <button
            type="button"
            className="rmb-btn"
            onClick={() => {
              // 直接打开的详情背后可能还没有列表：退回时补读第一页，别把空缓存说成「暂无申请」
              if (list.phase === 'idle') void workbench.openApplications(0)
              else workbench.closeApplication()
            }}
          >
            ← 返回列表
          </button>
          <span className="rmb-muted">申请 #{detail.applicationId}</span>
          {detail.phase === 'ready' && detail.application !== undefined ? (
            <button
              type="button"
              className="rmb-btn rmb-ref-toggle"
              aria-pressed={isReferenced(detail.application.id)}
              onClick={() => {
                if (detail.application !== undefined) toggleReference(detail.application)
              }}
            >
              {isReferenced(detail.application.id) ? '移出提问' : '就此提问'}
            </button>
          ) : null}
        </div>
        {detail.phase === 'loading' ? <p className="rmb-loading">正在读取申请详情…</p> : null}
        {detail.phase === 'error' ? (
          <div className="rmb-banner" data-tone="error">
            <strong>申请详情读取失败</strong>
            <p>{detail.error}</p>
            <div className="rmb-action-row">
              <button
                type="button"
                className="rmb-btn"
                disabled={detail.applicationId === null}
                onClick={() => {
                  if (detail.applicationId !== null) void workbench.openApplication(detail.applicationId)
                }}
              >
                重试
              </button>
            </div>
          </div>
        ) : null}
        {detail.phase === 'ready' && detail.application !== undefined ? (
          <>
            <DetailCard objectType="expenseApplication" facts={detail.application} blockedReason={null} />
            <p className="rmb-muted">事实读取于 {clockOf(detail.asOf ?? null)}；这里只读，不改变申请状态。</p>
          </>
        ) : null}
      </>
    )
  }

  return (
    <>
      <div className="rmb-browse-head">
        <h3>备用金申请</h3>
        <span className="rmb-muted">只显示本人可见的申请；选中「就此提问」不会自动发送</span>
        <button
          type="button"
          className="rmb-btn"
          disabled={list.phase === 'loading'}
          onClick={() => void workbench.openApplications(list.page, list.size)}
        >
          刷新
        </button>
      </div>
      {list.phase === 'error' ? (
        <div className="rmb-banner" data-tone="error">
          <strong>申请列表读取失败</strong>
          <p>{list.error}</p>
          <div className="rmb-action-row">
            <button type="button" className="rmb-btn" onClick={() => void workbench.openApplications(list.page, list.size)}>
              重试
            </button>
          </div>
        </div>
      ) : null}
      {list.phase === 'loading' && list.items.length === 0 ? <p className="rmb-loading">正在读取申请列表…</p> : null}
      {list.phase !== 'error' && list.items.length > 0 ? (
        <div className="rmb-list" aria-label="备用金申请列表">
          {list.items.map((item) => (
            <div key={item.id} className="rmb-list-row">
              <button
                type="button"
                className="rmb-list-open"
                onClick={() => void workbench.openApplication(item.id)}
              >
                <span className="rmb-list-main">
                  <span className="rmb-list-purpose">
                    {typeof item.purpose === 'string' && item.purpose.trim() !== '' ? item.purpose : `申请 #${item.id}`}
                  </span>
                  <span className="rmb-list-amount">{applicationAmount(item)}</span>
                </span>
                <span className="rmb-list-sub">
                  <span>{applicationStatus(item)}</span>
                  <span>#{item.id}</span>
                  {typeof item.submittedAt === 'string' && item.submittedAt !== '' ? (
                    <span>提交于 {clockOf(item.submittedAt)}</span>
                  ) : null}
                </span>
              </button>
              <button
                type="button"
                className="rmb-btn rmb-ref-toggle"
                aria-pressed={isReferenced(item.id)}
                onClick={() => toggleReference(item)}
              >
                {isReferenced(item.id) ? '移出提问' : '就此提问'}
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {list.phase === 'ready' && list.items.length === 0 ? <p className="rmb-muted">本人名下暂无备用金申请。</p> : null}
      {list.phase !== 'error' && (list.page > 0 || list.hasMore) ? (
        <div className="rmb-pager">
          <button
            type="button"
            className="rmb-btn"
            disabled={list.page === 0 || list.phase === 'loading'}
            onClick={() => void workbench.openApplications(list.page - 1, list.size)}
          >
            上一页
          </button>
          <span>第 {list.page + 1} 页</span>
          <button
            type="button"
            className="rmb-btn"
            disabled={!list.hasMore || list.phase === 'loading'}
            onClick={() => void workbench.openApplications(list.page + 1, list.size)}
          >
            下一页
          </button>
          <span>每页 {list.size} 条 · 不显示总数，翻到没有为止</span>
        </div>
      ) : null}
      {list.asOf !== undefined ? <p className="rmb-muted">列表读取于 {clockOf(list.asOf)}</p> : null}
    </>
  )
}

const INVOICE_STATUS: Record<string, string> = {
  admitted: '已准入',
  rejected: '被拒',
  received: '待验',
}

function datePartOf(value: string | null): string {
  if (value === null || value === '') return '日期未知'
  return value.slice(0, 10)
}

function moneyOf(amount: string | number | null, currency: string | null): string {
  if (amount === null || amount === '') return '金额未知'
  return `${String(amount)} ${currency ?? ''}`.trim()
}

function buyerPrefill(company: CompanyFacts | null): Record<string, string> {
  if (company === null || !company.configured) return {}
  const fill: Record<string, string> = {}
  if (company.fullName !== null) fill.buyerName = company.fullName
  if (company.taxpayerNo !== null) fill.buyerTaxpayerNo = company.taxpayerNo
  return fill
}

/** 重验初值：票面字段取票据事实，购买方回到公司登记（票据事实里没有购买方）。 */
function initialOfInvoice(item: InvoiceFacts | null, company: CompanyFacts | null): Record<string, string> {
  const initial = buyerPrefill(company)
  if (item === null) return initial
  return {
    ...initial,
    invoiceNo: item.invoiceNo ?? '',
    invoiceCode: item.invoiceCode ?? '',
    issuedAt: item.issuedAt === null ? '' : item.issuedAt.slice(0, 10),
    faceAmount: item.faceAmount === null ? '' : String(item.faceAmount),
  }
}

/**
 * 收票（UC-16-01）：本人票据板 + 收票/重验表单。
 *
 * 验真与准入判定都在服务端；这里只摆事实、收票面。新票按「验真并收票」落库，
 * 被拒票可纠正票面后「纠正后重验」。抬头与税号默认取公司登记，未配置时如实提示。
 */
function InvoiceBoard(): ReactNode {
  const state = useWorkbench()
  const board = state.invoiceBoard
  const editing = state.invoiceEditing
  const spec = (state.formSpecs ?? []).find((item) => item.objectType === 'invoice') ?? null
  const editingItem = editing === null || editing.id === null
    ? null
    : (board.items.find((item) => item.id === editing.id) ?? null)
  const company = board.company
  return (
    <>
      <div className="rmb-browse-head">
        <h3>收票</h3>
        <span className="rmb-muted">验真与准入由服务端判定；票面纠正后可重验</span>
        <button
          type="button"
          className="rmb-btn"
          disabled={board.phase === 'loading'}
          onClick={() => void workbench.openInvoices()}
        >
          刷新
        </button>
        <button
          type="button"
          className="rmb-btn rmb-btn-primary"
          disabled={editing !== null}
          onClick={() => workbench.startInvoiceIntake()}
        >
          + 收票
        </button>
      </div>
      {company !== null && !company.configured ? (
        <div className="rmb-banner">
          <strong>公司登记未配置</strong>
          <p>开票抬头与税号还没登记：收票与提交都会被拒；请先到页面通道补全公司登记。</p>
        </div>
      ) : null}
      {state.invoiceNote === null ? null : <p className="rmb-muted">{state.invoiceNote}</p>}
      {editing === null ? null : spec === null ? (
        <p className="rmb-muted">对象类型「invoice」没有可编辑表单。</p>
      ) : (
        <ObjectForm
          key={`invoice:${editing.id ?? 'new'}`}
          spec={spec}
          options={null}
          initial={editing.id === null ? buyerPrefill(company) : initialOfInvoice(editingItem, company)}
          pendingFill={state.pendingFill}
          onFillResult={(result) => void workbench.reportFill(result)}
          saveLabel={editing.id === null ? '验真并收票' : '纠正后重验'}
          onSave={(material) => workbench.saveInvoice(material)}
          onCancel={() => workbench.closeInvoiceEditor()}
        />
      )}
      {state.fillNote === null ? null : <p className="rmb-muted">{state.fillNote}</p>}
      {board.phase === 'error' ? (
        <div className="rmb-banner" data-tone="error">
          <strong>票据板读取失败</strong>
          <p>{board.error}</p>
          <div className="rmb-action-row">
            <button type="button" className="rmb-btn" onClick={() => void workbench.openInvoices()}>
              重试
            </button>
          </div>
        </div>
      ) : null}
      {board.phase === 'loading' && board.items.length === 0 ? <p className="rmb-loading">正在读取票据板…</p> : null}
      {board.phase !== 'error' && board.items.length > 0 ? (
        <div className="rmb-list" aria-label="本人票据">
          {board.items.map((item) => (
            <div key={item.id} className="rmb-list-row">
              <div className="rmb-list-open">
                <span className="rmb-list-main">
                  <span className="rmb-list-purpose">{item.invoiceNo ?? `票据 #${item.id}`}</span>
                  <span className="rmb-list-amount">{moneyOf(item.faceAmount, item.faceCurrency)}</span>
                </span>
                <span className="rmb-list-sub">
                  <span>{item.status === null ? '状态未知' : (INVOICE_STATUS[item.status] ?? item.status)}</span>
                  <span>{datePartOf(item.issuedAt)}</span>
                  {item.invoiceCode ? <span>代码 {item.invoiceCode}</span> : null}
                  {item.occupied ? <span>已被报销单占用</span> : null}
                </span>
                {item.status === 'rejected' && item.rejectionReason ? (
                  <span className="rmb-list-sub">被拒原因：{item.rejectionReason}</span>
                ) : null}
              </div>
              {item.status === 'rejected' ? (
                <button
                  type="button"
                  className="rmb-btn rmb-ref-toggle"
                  disabled={editing !== null}
                  onClick={() => {
                    try {
                      workbench.startInvoiceRecheck(item.id)
                    } catch (error) {
                      workbench.sessionFailed(messageOf(error))
                    }
                  }}
                >
                  纠正后重验
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {board.phase === 'ready' && board.items.length === 0 ? <p className="rmb-muted">本人名下暂无票据。</p> : null}
      {board.asOf === undefined ? null : <p className="rmb-muted">票据读取于 {clockOf(board.asOf)}</p>}
    </>
  )
}

/**
 * 消费登记（UC-02-01）：登记在会话绑定的草稿报销单上。
 *
 * 消费必须属于一张报销单，`filingId` 由 host 按任务锚定，界面给不了；
 * 登记后它成为本单明细候选，一旦被征召成行就不能改、不能作废。
 */
function EntryIntakeCard(): ReactNode {
  const state = useWorkbench()
  const board = state.entryBoard
  const spec = (state.formSpecs ?? []).find((item) => item.objectType === 'expenseEntry') ?? null
  const pool = board.entries
  return (
    <section className="rmb-card">
      <h3>消费登记（登记到本单）</h3>
      <p className="rmb-muted">
        消费必须登记在本单：登记后它成为这张报销单的明细候选；一旦被征召成明细行，就不能改、不能作废。
      </p>
      {board.phase === 'error' ? (
        <div className="rmb-banner" data-tone="error">
          <strong>本单消费读取失败</strong>
          <p>{board.error}</p>
          <div className="rmb-action-row">
            <button type="button" className="rmb-btn" onClick={() => void workbench.loadEntryBoard()}>
              重试
            </button>
          </div>
        </div>
      ) : null}
      {board.phase === 'loading' && pool === undefined ? <p className="rmb-loading">正在读取本单消费…</p> : null}
      {pool !== undefined && pool.ok === false ? (
        <p className="rmb-muted">本单消费读不到：{pool.message}</p>
      ) : null}
      {pool !== undefined && pool.ok && pool.items.length > 0 ? (
        <ul className="rmb-filing-list" aria-label="本单已登记的消费">
          {pool.items.map((entry) => (
            <li key={entry.id}>
              <span>
                {datePartOf(entry.occurredAt)} · {moneyOf(entry.amount, entry.currency)} · {entry.scene ?? '场景未填'} /{' '}
                {entry.expenseType ?? '类型未填'} / {entry.paymentMethod ?? '支付方式未填'}
              </span>
              <span className="rmb-muted">{entry.used ? '已成明细行' : '可作明细'}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {pool !== undefined && pool.ok && pool.items.length === 0 ? (
        <p className="rmb-muted">本单还没有登记消费。</p>
      ) : null}
      {state.entryFormOpen ? (
        spec === null ? (
          <p className="rmb-muted">对象类型「expenseEntry」没有可编辑表单。</p>
        ) : (
          <ObjectForm
            key="expenseEntry:new"
            spec={spec}
            options={null}
            initial={{}}
            pendingFill={state.pendingFill}
            onFillResult={(result) => void workbench.reportFill(result)}
            saveLabel="登记消费"
            onSave={(material) => workbench.saveEntry(material)}
            onCancel={() => workbench.closeEntryIntake()}
          />
        )
      ) : (
        <div className="rmb-action-row">
          <button
            type="button"
            className="rmb-btn"
            onClick={() => {
              try {
                workbench.startEntryIntake()
              } catch (error) {
                workbench.sessionFailed(messageOf(error))
              }
            }}
          >
            + 登记消费
          </button>
        </div>
      )}
    </section>
  )
}

function WorkbenchPanel(props: PanelSessionSeat): ReactNode {
  const state = useWorkbench()
  const { selection, tasks, status } = state
  const [busy, setBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [pendingAction, setPendingAction] = useState<ActionInfo | null>(null)
  /** 人工匹配的流水组：重试确认时必须带同一组，不能第二次再挑。 */
  const [pendingStatementIds, setPendingStatementIds] = useState<number[] | null>(null)
  const [comment, setComment] = useState('')

  const [confirmBusy, setConfirmBusy] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [pendingAbandon, setPendingAbandon] = useState(false)
  const [abandonReason, setAbandonReason] = useState('')
  /**
   * 助手建议勾选的流水：只交给匹配编辑器预选，不发任何业务请求。
   * `seq` 每次加一，同一条建议重复展开也能重新套用。
   */
  const [matchSelection, setMatchSelection] = useState<{ seq: number; statementIds: number[] } | null>(null)
  /** 采用填表建议失败时的说明；换一条提案就清掉。 */
  const [proposalNote, setProposalNote] = useState<string | null>(null)
  const proposalId = state.proposal?.proposalId ?? null
  useEffect(() => {
    setProposalNote(null)
  }, [proposalId])
  const [refQuestion, setRefQuestion] = useState('')
  const [refBusy, setRefBusy] = useState(false)
  const [refError, setRefError] = useState<string | null>(null)
  const [refNote, setRefNote] = useState<string | null>(null)
  // 换任务就清掉面板本地的「正在办什么」：待确认动作、备注、作废原因都属于上一条任务
  useEffect(() => {
    setPendingAction(null)
    setPendingStatementIds(null)
    setComment('')
    setConfirmError(null)
    setPendingAbandon(false)
    setAbandonReason('')
    setMatchSelection(null)
  }, [selection.taskId])
  const Provider = props.SessionProvider
  const renderFactory = props.renderFactorySlot
  const task = tasks.items.find((item) => item.taskId === selection.taskId)
  const detail = selection.detail

  // 会话引用：跟随 store 里的 sessionId（换任务/换历史会话都只是换它）
  const session = useSessionReference(
    clientCtx,
    state.sessionId ?? state.pageSessionId,
    useCallback((message: string) => workbench.sessionFailed(message), []),
  )
  const referenceSessionId = state.sessionId ?? state.pageSessionId
  // 异步发送完成后要确认还停在同一会话；闭包里的 referenceSessionId 不会跟着切换更新
  const referenceSessionIdRef = useRef(referenceSessionId)
  referenceSessionIdRef.current = referenceSessionId
  // 换会话就是换一份待发引用：问题草稿与上一轮提示都不跟过去
  useEffect(() => {
    setRefQuestion('')
    setRefError(null)
    setRefNote(null)
  }, [referenceSessionId])

  // 开表单或打开浏览页时如果还没有会话，就建一条「页面会话」：
  // 可以边聊边看/边填，不绑定任何任务（助手通过它做导航与提问）。
  // 工作区没配置时不建：会话的 cwd 会悄悄落到进程目录（仓库根），那正是要避免的静默错答案。
  useEffect(() => {
    const ctx = clientCtx
    if (ctx === null) return
    if (state.editing === null && state.menu !== 'advances' && state.menu !== 'invoices' && state.menu !== 'invoices-import' && state.menu !== 'statements') return
    if (state.sessionId !== null || state.pageSessionId !== null) return
    const target = sessionTargetOf(state.status)
    if (target === null) return
    void ctx.sessions
      .create(target)
      .then((created) => workbench.setPageSession(String(created)))
      .catch(() => {
        // 建不出来就只是没有会话可用，不影响浏览或填表
      })
  }, [state.editing, state.menu, state.sessionId, state.pageSessionId, state.status])

  const startNewSession = useCallback(async (): Promise<void> => {
    const ctx = clientCtx
    const taskId = selection.taskId
    if (!ctx || taskId === null || busy) return
    const target = sessionTargetOf(state.status)
    if (target === null) {
      workbench.sessionFailed('未配置工作区目录：不能新建会话（启动实例时设置 RMB_WORKSPACE_DIR）')
      return
    }
    const version = workbench.selectionVersion()
    setBusy(true)
    try {
      const created = await ctx.sessions.create(target)
      const sessionId = String(created)
      const response = await bindSession(taskId, sessionId)
      // 绑定照旧记账；但员工已经切走时，不能把这条会话显示到当前任务旁边
      workbench.updateBinding(response.binding)
      if (workbench.selectionVersion() !== version) return
      workbench.showSession(sessionId)
      setHistoryOpen(false)
    } catch (error) {
      if (workbench.selectionVersion() === version) {
        workbench.sessionFailed(`新建会话失败：${messageOf(error)}`)
      }
    } finally {
      setBusy(false)
    }
  }, [busy, selection.taskId, state.status])

  const actions = detail === undefined ? [] : actionsOf(detail.detail)
  const specs = state.formSpecs ?? []
  /** 这条任务的对象类型有没有可编辑表单（没有就不给「修改」入口，不假装能改）。 */
  const taskSpec = detail?.objectType == null ? null : (specs.find((spec) => spec.objectType === detail.objectType) ?? null)
  /** 这条任务的申请对象能不能在工作台里改（草稿 / 驳回后修订）。 */
  const draftMode: 'update' | 'revise' = actions.some((item) => item.action === 'revise') ? 'revise' : 'update'
  const editable =
    taskSpec !== null && actions.some((item) => item.action === 'update' || item.action === 'revise')
  /** 正在编辑的表单规格；类型没登记就如实说明。 */
  const editingSpec =
    state.editing === null ? null : (specs.find((spec) => spec.objectType === state.editing?.objectType) ?? null)

  /**
   * 提案的落点：采用后要填的是提案自己的对象类型，不是当前这条任务的申请表单。
   *
   * 之前只看「这条任务能不能改申请」，于是消费登记/收票建议在报销填报页点「采用并填入」
   * 只会设一个没人消费的 pendingFill——静默无反应。这里先判断提案对应的表单开着没有，
   * 关着再由卡片按目标把表单打开。
   */
  const proposalObjectType = state.proposal?.objectType ?? null
  const proposalFormOpen =
    proposalObjectType === null
      ? false
      : proposalObjectType === 'expenseEntry'
        ? state.entryFormOpen
        : proposalObjectType === 'invoice'
          ? state.invoiceEditing !== null
          : state.editing !== null && state.editing.objectType === proposalObjectType
  const filingTask = detail?.objectType === 'advanceFiling' || detail?.objectType === 'directFiling'
  const proposalCanOpen =
    proposalObjectType === null
      ? false
      : proposalObjectType === 'expenseEntry'
        ? filingTask && state.sessionId !== null
        : proposalObjectType === 'invoice'
          ? true
          : editable && state.editing === null
  const proposalBlocked = !proposalFormOpen && !proposalCanOpen

  /**
   * 「草稿交给助手」（§3.4）：只发员工勾选的字段，正文与校验都在 host。
   *
   * 三步是有意的：host 先核对对象归属、按白名单清洗并生成带「未保存」标识的正文；
   * 浏览器再把这段正文原样送进会话（`beginSubmission` 先落本地回显，`prompt` 用同一个
   * requestId 送达）。浏览器不自己拼措辞，也不会顺手把整张表单发出去。
   */
  const sendDraft = useCallback(
    async (fields: Record<string, string>): Promise<string> => {
      const sessionId = state.sessionId ?? state.pageSessionId
      const editing = state.editing
      const reference = session
      if (editing === null) throw new Error('表单已经关闭，没有可发送的草稿')
      if (sessionId === null || reference === null) throw new Error('会话还没准备好，稍后再试')

      const handoff = await sendDraftHandoff({ sessionId, objectId: editing.objectId, fields })
      const binding = await reference.ready
      const handle = binding.session.beginSubmission({ mode: 'queue', text: handoff.text, attachments: [] })
      try {
        const admitted = await binding.session.prompt(
          [{ type: 'text', text: handoff.text }],
          'queue',
          undefined,
          handle.requestId,
        )
        if (!admitted.ok) throw new Error(`助手没收到：${admitted.error.message}`)
      } catch (failure) {
        handle.abandon()
        throw failure
      }

      const labelOfKey = (key: string): string =>
        editingSpec?.fields.find((field) => field.key === key)?.label ?? key
      const sent = Object.entries(handoff.fields).map(([key, value]) => `${labelOfKey(key)} ${value}`)
      const dropped = Object.keys(fields)
        .filter((key) => handoff.fields[key] === undefined)
        .map(labelOfKey)
      return (
        `已发给助手（未保存）：${sent.join('、')}` +
        (dropped.length > 0 ? `；没发出去（空或格式不对）：${dropped.join('、')}` : '')
      )
    },
    [state.sessionId, state.pageSessionId, state.editing, session, editingSpec],
  )
  const pendingReferences = workbench.currentReferences()

  /**
   * 「引用提问」：问题与所选申请一起作为同一条用户消息。
   *
   * host 先按当前身份逐条重读、核对绑定范围并生成正文；浏览器只把正文原样送进会话。
   * 发送失败保留待发引用；发送成功才清——不能让员工以为已经问出去了。
   */
  const sendReferenceQuestion = async (): Promise<void> => {
    const sessionId = state.sessionId ?? state.pageSessionId
    const sessionKey = referenceSessionId
    const sessionRef = session
    const references = workbench.currentReferences()
    const question = refQuestion.trim()
    if (sessionId === null || sessionRef === null) {
      setRefError('会话还没准备好，稍后再试')
      return
    }
    if (references.length === 0) {
      setRefError('先从列表或详情里选一笔申请')
      return
    }
    if (question === '') {
      setRefError('先写下要问的问题')
      return
    }
    setRefBusy(true)
    setRefError(null)
    setRefNote(null)
    try {
      const handoff = await composeReferenceQuestion({
        sessionId,
        question,
        references: references.map((item) => ({ objectType: item.objectType, objectId: item.objectId })),
      })
      const binding = await sessionRef.ready
      const handle = binding.session.beginSubmission({ mode: 'queue', text: handoff.text, attachments: [] })
      try {
        const admitted = await binding.session.prompt(
          [{ type: 'text', text: handoff.text }],
          'queue',
          undefined,
          handle.requestId,
        )
        if (!admitted.ok) throw new Error(`助手没收到：${admitted.error.message}`)
      } catch (failure) {
        handle.abandon()
        throw failure
      }
      // 只结算这一次发出去的引用；等待期间新选的、以及新输入的问题都保留
      workbench.settleSentReferences(sessionId, references)
      setRefQuestion((current) => (current.trim() === question ? '' : current))
      if (referenceSessionIdRef.current === sessionKey) {
        setRefNote(
          `已发出：引用 ${handoff.references.length} 笔申请` +
            (handoff.dropped.length > 0 ? `；${handoff.dropped.length} 笔不可读，未写入消息` : ''),
        )
      }
    } catch (error) {
      if (referenceSessionIdRef.current === sessionKey) setRefError(messageOf(error))
    } finally {
      setRefBusy(false)
    }
  }

  /** 审批类动作后端要求审批意见，界面先拦住，别让人点了才看到报错。 */
  const needsComment = pendingAction !== null && ['approve', 'reject', 'approveFiling', 'rejectFiling'].includes(pendingAction.action)
  /** 工作台里能直接落锤的动作（与 host 的 CONFIRM_CALLS 对齐）。 */
  const CONFIRMABLE_ACTIONS = [
    'approve',
    'reject',
    'approveFiling',
    'rejectFiling',
    'declare',
    'submit',
    'submitAdvanceFiling',
    'initiateRefund',
    'declareRefund',
    'matchAuto',
    'matchManual',
  ]
  /** 需要人填文字、且这段文字会进业务记录的动作（意见/说明）。 */
  const INPUT_ACTIONS = ['approve', 'reject', 'approveFiling', 'rejectFiling']
  /** 会打开表单的动作。 */
  const FORM_ACTIONS = ['update', 'revise']
  /** 就地处理、不弹确认框的动作。 */
  const INLINE_ACTIONS = ['abandon', 'abandonAdvanceFiling']
  /**
   * 报销填报里**由上方编辑器负责**的动作：选票、配对、保存整单。
   *
   * 编辑器已经把它们做成一个整体（配对随「保存整单」写，单独调 pair/unpair 会被下一次整单保存冲掉），
   * 所以办理区不再重复给按钮——否则员工会以为点了就生效。
   */
  const FILING_EDITOR_ACTIONS = [
    'selectAdvanceFilingEvidence',
    'pairAdvanceFilingEvidence',
    'unpairAdvanceFilingEvidence',
    'removeAdvanceFilingEvidence',
    'saveAdvanceFiling',
  ]
  const filingEditor = state.filing.editor ?? null
  const filingEditorShown = detail?.objectType === 'advanceFiling' && filingEditor !== null
  /**
   * 流水匹配的两个动作由上方匹配编辑器负责（要先看候选、勾流水）。
   * 办理区不再重复给按钮——否则员工不知道「人工匹配」用的是哪几笔。
   */
  const MATCH_EDITOR_ACTIONS = ['matchAuto', 'matchManual']
  const matchEditing =
    detail?.objectType === 'fundArrangement' &&
    actions.some((action) => MATCH_EDITOR_ACTIONS.includes(action.action))
  const matchEditor = state.match.editor ?? null
  const visibleActions = filingEditorShown
    ? actions.filter((action) => !FILING_EDITOR_ACTIONS.includes(action.action))
    : matchEditing
      ? actions.filter((action) => !MATCH_EDITOR_ACTIONS.includes(action.action))
      : actions
  /** 明细草稿有未保存改动时先拦下提交：否则员工会以为那些行已经保存过了。 */
  const blockedByDirty = (name: string): boolean => name === 'submitAdvanceFiling' && state.filing.dirty
  const isSupportedAction = (name: string): boolean => {
    // 表单类动作要求这个对象类型有可编辑表单（host 规格里登记过），否则不假装能改
    if (FORM_ACTIONS.includes(name)) return taskSpec !== null
    return CONFIRMABLE_ACTIONS.includes(name) || INLINE_ACTIONS.includes(name)
  }
  /** 这个动作能不能在工作台内落锤（与 host 的 CONFIRM_CALLS 对齐）。 */
  const canConfirmHere = pendingAction !== null && CONFIRMABLE_ACTIONS.includes(pendingAction.action)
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
   * 两次调用是刻意的：第一次拿服务端摘要（不执行），第二次带 Host 句柄才执行。
   * 摘要是服务端**在那一刻**按对象事实生成的，界面不能改写——它保证「要执行什么被摊开」；
   * 后端确认凭据只在 Host 进程里，浏览器只拿一次性句柄，见计划 §4 的诚实说明。
   */
  const confirmFor = async (action: string, commentText: string, statementIds?: number[]): Promise<void> => {
    if (confirmBusy) return
    setConfirmBusy(true)
    setConfirmError(null)
    try {
      await workbench.confirm(
        action,
        commentText === '' ? undefined : commentText,
        state.confirmation?.confirmationId ?? undefined,
        statementIds,
      )
      // 只拿到待确认摘要时**不能**收起确认框：下一步要把摘要摆出来让人点「确认并执行」
      if (workbench.getState().confirmation === null) {
        setPendingAction(null)
        setPendingStatementIds(null)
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
    await confirmFor(pendingAction.action, comment.trim(), pendingStatementIds ?? undefined)
  }

  /**
   * 匹配编辑器的入口：把「哪个动作 + 哪几笔流水」固定下来，再走同一个确认通道。
   * 动作是否仍被服务端提供由确认通道重新核对；`statementIds` 会跟着重试一起带过去。
   */
  const startMatch = async (action: 'matchAuto' | 'matchManual', statementIds: number[]): Promise<void> => {
    const offered = actions.find((item) => item.action === action)
    if (offered === undefined) throw new Error('服务端此刻没有给这个动作：可能已被办理或状态已变')
    setPendingAction(offered)
    setPendingStatementIds(statementIds)
    setComment('')
    setConfirmError(null)
    workbench.closeConfirmation()
    await confirmFor(action, '', statementIds)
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
                  : state.menu === 'advances'
                    ? '只读浏览 · 不改变申请状态'
                    : state.menu === 'invoices'
                      ? '收票验真 · 提交由你按'
                      : state.menu === 'invoices-import'
                        ? '整批导入 · 确认由你按'
                        : state.menu === 'statements'
                          ? '整批导入 · 确认由你按'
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
          {selection.phase === 'idle' && state.menu === 'advances' ? <ApplicationBrowse /> : null}
          {selection.phase === 'idle' && state.menu === 'invoices' ? <InvoiceBoard /> : null}
          {selection.phase === 'idle' && state.menu === 'invoices-import' ? <InvoiceImport /> : null}
          {selection.phase === 'idle' && state.menu === 'statements' ? <StatementImport /> : null}
          {state.proposal === null ? null : (
            <ProposalCard
              proposal={state.proposal}
              spec={specs.find((spec) => spec.objectType === state.proposal?.objectType) ?? null}
              canOpenEditor={!proposalFormOpen && proposalCanOpen}
              blocked={proposalBlocked}
              note={proposalNote}
              onApply={() => {
                const proposal = state.proposal
                if (proposal === null) return
                setProposalNote(null)
                // 消费登记：卡片自己把本单的登记表单打开，再交字段
                if (proposal.objectType === 'expenseEntry') {
                  if (!state.entryFormOpen) {
                    try {
                      workbench.startEntryIntake()
                    } catch (error) {
                      setProposalNote(messageOf(error))
                      return
                    }
                  }
                  void workbench.acceptProposal()
                  return
                }
                // 收票：票据板可能在另一个页面，切过去会连同提案卡片一起清掉
                if (proposal.objectType === 'invoice') {
                  if (state.invoiceEditing !== null) {
                    void workbench.acceptProposal()
                    return
                  }
                  void workbench.openInvoices().then((outcome) => {
                    if (outcome !== 'applied') {
                      setProposalNote(outcome === 'failed' ? '票据板读取失败，建议没有填入' : '页面已切走，建议没有填入')
                      return
                    }
                    workbench.startInvoiceIntake()
                    void workbench.applyProposalFields(proposal)
                  })
                  return
                }
                if (state.editing !== null) {
                  void workbench.acceptProposal()
                  return
                }
                if (!editable) {
                  setProposalNote('这条建议没有对应的可填表单：先打开对应任务或页面再采用')
                  return
                }
                // 先开表单（不带初值）再交提案：填哪些由表单按「没动过的才填」决定
                void workbench
                  .startEdit(draftMode)
                  .then((outcome) => {
                    if (outcome === 'inactive') {
                      setProposalNote('任务已切换，建议没有填入')
                      return
                    }
                    void workbench.acceptProposal()
                  })
                  .catch((error) => setProposalNote(messageOf(error)))
              }}
              onDismiss={() => void workbench.dismissProposal()}
            />
          )}
          {state.actionProposal === null ? null : (
            <ActionProposalCard
              proposal={state.actionProposal}
              offered={actions.find((item) => item.action === state.actionProposal?.action)}
              onOpen={() => {
                const proposal = state.actionProposal
                if (proposal === null) return
                const offered = actions.find((item) => item.action === proposal.action)
                if (offered === undefined) return
                setConfirmError(null)
                workbench.closeConfirmation()
                workbench.dismissActionProposal()
                // 作废：只展开就地的原因框并预填原因；落锤由员工按「确认作废」
                if (INLINE_ACTIONS.includes(proposal.action)) {
                  setPendingAction(null)
                  setPendingStatementIds(null)
                  setPendingAbandon(true)
                  setAbandonReason(proposal.comment)
                  return
                }
                // 人工匹配：只把建议的流水预选进匹配编辑器；发起与落锤仍由员工按
                if (proposal.action === 'matchManual') {
                  setPendingAction(null)
                  setPendingStatementIds(null)
                  setMatchSelection((current) => ({
                    seq: (current?.seq ?? 0) + 1,
                    statementIds: proposal.statementIds,
                  }))
                  return
                }
                // 其余动作：只展开办理框并预填意见；摘要与落锤等员工自己按（这里不发请求）
                setPendingAction(offered)
                setPendingStatementIds(null)
                setComment(proposal.comment)
                setPendingAbandon(false)
              }}
              onDismiss={() => workbench.dismissActionProposal()}
            />
          )}
          {state.editing === null ? null : editingSpec === null ? (
            <p className="rmb-muted">对象类型「{state.editing.objectType}」没有可编辑表单。</p>
          ) : (
            <ObjectForm
              key={`${state.editing.objectType}:${state.editing.mode}:${state.editing.objectId ?? 'new'}`}
              spec={editingSpec}
              options={state.applicationOptions}
              initial={state.editing.mode === 'new' ? {} : initialOf(editingSpec, detail)}
              pendingFill={state.pendingFill}
              onFillResult={(result) => void workbench.reportFill(result)}
              onSendDraft={sendDraft}
              saveLabel={state.editing.mode === 'new' ? '保存草稿' : state.editing.mode === 'revise' ? '保存修订' : '保存修改'}
              onSave={(material) => workbench.saveMaterial(material)}
              onCancel={() => workbench.closeEditor()}
            />
          )}
          {state.fillNote === null ? null : <p className="rmb-muted">{state.fillNote}</p>}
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
              {detail.objectType === 'advanceFiling' ? (
                state.filing.phase === 'error' ? (
                  <div className="rmb-banner" data-tone="error">
                    <strong>填报编辑器读取失败</strong>
                    <p>{state.filing.error}</p>
                    <div className="rmb-action-row">
                      <button type="button" className="rmb-btn" onClick={() => void workbench.loadFilingEditor()}>
                        重试
                      </button>
                    </div>
                  </div>
                ) : filingEditor === null ? (
                  <p className="rmb-loading">正在读取填报编辑器…</p>
                ) : (
                  <FilingEditor
                    editor={filingEditor}
                    resetSeq={state.filing.resetSeq}
                    onDirty={(dirty) => workbench.setFilingDirty(dirty)}
                    onSelectEvidence={(invoiceId) => workbench.selectFilingEvidence(invoiceId)}
                    onRemoveEvidence={(invoiceId) => workbench.removeFilingEvidence(invoiceId)}
                    onSaveLines={(lines) => workbench.saveFilingLines(lines)}
                    onReload={() => workbench.loadFilingEditor()}
                  />
                )
              ) : null}
              {matchEditing ? (
                state.match.phase === 'error' ? (
                  <div className="rmb-banner" data-tone="error">
                    <strong>流水匹配编辑器读取失败</strong>
                    <p>{state.match.error}</p>
                    <div className="rmb-action-row">
                      <button type="button" className="rmb-btn" onClick={() => void workbench.loadMatchEditor()}>
                        重试
                      </button>
                    </div>
                  </div>
                ) : matchEditor === null ? (
                  <p className="rmb-loading">正在读取流水匹配编辑器…</p>
                ) : (
                  <MatchEditor
                    editor={matchEditor}
                    resetSeq={state.match.resetSeq}
                    pendingSelection={matchSelection}
                    onMatch={startMatch}
                    onReload={() => workbench.loadMatchEditor()}
                  />
                )
              ) : null}
              {detail.objectType === 'advanceFiling' || detail.objectType === 'directFiling' ? (
                <EntryIntakeCard />
              ) : null}
              <section className="rmb-card">
                <h3>办理</h3>
                {actions.length === 0 ? (
                  <p className="rmb-muted">{blockedReasonOf(detail.detail) ?? '这条任务当前没有可办动作。'}</p>
                ) : pendingAction === null ? (
                  <>
                    <div className="rmb-action-row">
                      {visibleActions.map((action) => (
                        <button
                          key={action.action}
                          type="button"
                          className={['approve', 'approveFiling', 'submit', 'submitAdvanceFiling'].includes(action.action) ? 'rmb-btn rmb-btn-primary' : 'rmb-btn'}
                          disabled={!isSupportedAction(action.action) || blockedByDirty(action.action)}
                          title={
                            blockedByDirty(action.action)
                              ? '明细还有未保存的改动：先保存整单，再提交'
                              : isSupportedAction(action.action)
                                ? undefined
                                : '这个动作还没接入工作台，请到页面通道办理'
                          }
                          onClick={() => {
                            if (!isSupportedAction(action.action) || blockedByDirty(action.action)) return
                            if (action.action === 'update' || action.action === 'revise') {
                              void workbench
                                .startEdit(action.action === 'revise' ? 'revise' : 'update')
                                .catch((error) => setConfirmError(String(error)))
                              return
                            }
                            if (INLINE_ACTIONS.includes(action.action)) {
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
                    {filingEditorShown ? (
                      <p className="rmb-muted">
                        选票、配对与保存整单在上方的填报编辑器里；这里只留提交与作废。
                      </p>
                    ) : null}
                    {matchEditing ? (
                      <p className="rmb-muted">自动/人工匹配在上方的流水核对编辑器里；这里只留其它动作。</p>
                    ) : null}
                    {visibleActions.some((action) => !isSupportedAction(action.action)) ? (
                      <p className="rmb-muted">灰掉的动作还没接入工作台，请到页面通道处理。</p>
                    ) : null}
                    {pendingAbandon ? (
                      <div className="rmb-confirm">
                        <p className="rmb-confirm-title">作废这张单据（留痕，不可再提交）</p>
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
                              const reason = abandonReason.trim()
                              const done =
                                detail.objectType === 'advanceFiling'
                                  ? workbench.abandonFiling(reason)
                                  : workbench.abandon(reason)
                              void done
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
                          <button
                            type="button"
                            className="rmb-btn"
                            disabled={confirmBusy}
                            onClick={() => {
                              setPendingAction(null)
                              setPendingStatementIds(null)
                            }}
                          >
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
          {selection.phase === 'idle' && state.menu !== 'advances' && state.menu !== 'invoices' && state.menu !== 'invoices-import' && state.menu !== 'statements' ? (
            <section className="rmb-card">
              <h3>{state.menu === null || state.menu === 'overview' ? '工作概览' : title}</h3>
              <p>
                左侧「我的任务」列出本人名下在办任务。选中一条后，这里显示任务详情与允许动作，
                右侧是与该任务绑定的助手会话。
              </p>
              {state.menu !== null && state.menu !== 'overview' ? (
                <p className="rmb-muted">该菜单的业务列表页尚未接入；当前只用任务清单与任务详情。</p>
              ) : null}
              {status.phase === 'ready' && (status.value?.token.expired === true || status.value?.token.invalid === true) ? (
                <p className="rmb-muted">令牌已失效，重新签发并重启后再试。</p>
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
            {state.menu === 'advances' && (pendingReferences.length > 0 || refNote !== null || refError !== null) ? (
              <section className="rmb-refs" aria-label="提问引用">
                {pendingReferences.length > 0 ? (
                  <>
                    <div className="rmb-refs-head">
                      <strong>就这些申请提问</strong>
                      <span className="rmb-muted">选中不会自动发送</span>
                    </div>
                    <div className="rmb-ref-chips">
                      {pendingReferences.map((item) => (
                        <span className="rmb-ref-chip" key={`${item.objectType}:${item.objectId}`}>
                          {item.label}
                          <button
                            type="button"
                            className="rmb-ref-remove"
                            aria-label={`移出 ${item.label}`}
                            onClick={() => workbench.removeReference(item)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <textarea
                      className="rmb-input rmb-ref-question"
                      rows={2}
                      value={refQuestion}
                      onChange={(event) => setRefQuestion(event.target.value)}
                      placeholder="问一句，例如：这几笔现在各是什么状态？"
                    />
                    <div className="rmb-action-row">
                      <button
                        type="button"
                        className="rmb-btn rmb-btn-primary"
                        disabled={refBusy || refQuestion.trim() === ''}
                        onClick={() => void sendReferenceQuestion()}
                      >
                        {refBusy ? '发送中…' : '发送问题'}
                      </button>
                      <span className="rmb-muted">问题与引用一起进入当前会话；host 按 id 重读后再回答。</span>
                    </div>
                  </>
                ) : null}
                {refError === null ? null : <p className="rmb-error">{refError}</p>}
                {refNote === null ? null : <p className="rmb-muted">{refNote}</p>}
              </section>
            ) : null}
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

  // 查询结果旁的可点击入口：按 wire 工具名接管这两张卡片，点一下直接打开登记视图
  ctx.slots.inject('tool.call.toolview', () => {
    const disposers = [
      ctx.slots.register(
        { name: 'tool.call.toolview', key: 'rmb_applications' },
        ApplicationListToolView,
      ),
      ctx.slots.register(
        { name: 'tool.call.toolview', key: 'rmb_application' },
        ApplicationDetailToolView,
      ),
    ]
    return () => {
      for (const dispose of disposers) dispose()
    }
  })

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
