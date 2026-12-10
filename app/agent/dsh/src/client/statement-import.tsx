/**
 * 流水导入：页面级入口，不挂任务。
 *
 * 文件是员工工作区里的原件：试算与导入都由 host 读字节、服务端解析，页面不自己拆行。
 * 试算只读；导入是整批入库或整批拒绝，第一次调用只拿服务端摘要，员工点「确认导入」才执行。
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { StatementPreviewRow } from './api'
import { workbench } from './store'

function useWorkbench() {
  return useSyncExternalStore(workbench.subscribe, workbench.getState, workbench.getState)
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return String(error)
}

function amountOf(row: StatementPreviewRow): string {
  const amount = row.amount === null ? '—' : String(row.amount)
  return row.currency === null ? amount : `${amount} ${row.currency}`
}

function rowFacts(row: StatementPreviewRow): string {
  const parts: string[] = []
  if (row.fundDirection !== null) parts.push(row.fundDirection)
  if (row.kind !== null) parts.push(row.kind)
  if (row.occurredAt !== null) parts.push(row.occurredAt)
  if (row.bankRef !== null) parts.push(`流水号 ${row.bankRef}`)
  return parts.join(' · ')
}

export function StatementImport(): ReactNode {
  const state = useWorkbench()
  const statement = state.statement
  const preview = statement.preview ?? null
  const confirmation = statement.confirmation
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canImport = preview !== null && statement.phase === 'ready' && state.pageSessionId !== null && confirmation === null

  const run = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="rmb-browse-head">
        <h3>流水导入</h3>
        <span className="rmb-muted">服务端解析原件；整批入库或整批拒绝，重复流水会被挡下</span>
      </div>
      <label className="rmb-field">
        <span>工作区里的流水文件（.xls / .xlsx，相对工作区根目录）</span>
        <input
          className="rmb-input"
          value={statement.file}
          onChange={(event) => workbench.setStatementFile(event.target.value)}
          placeholder="例如：银行流水-2026-11.xlsx"
          disabled={busy}
        />
      </label>
      <div className="rmb-action-row">
        <button
          type="button"
          className="rmb-btn"
          disabled={busy || statement.phase === 'loading' || statement.file.trim() === ''}
          onClick={() => void run(() => workbench.previewStatements().then(() => undefined))}
        >
          {statement.phase === 'loading' ? '试算中…' : '读取并试算'}
        </button>
        <button
          type="button"
          className="rmb-btn rmb-btn-primary"
          disabled={busy || !canImport}
          onClick={() => void run(() => workbench.importStatements())}
        >
          {busy ? '导入中…' : '导入整批'}
        </button>
        <span className="rmb-muted">
          {state.pageSessionId === null ? '页面会话还没建好，暂时不能导入；稍等或按「读取并试算」重试。' : '试算不落库；导入前的摘要由服务端生成。'}
        </span>
      </div>
      {error === null ? null : <p className="rmb-error">{error}</p>}
      {statement.phase === 'error' && statement.error !== undefined ? (
        <div className="rmb-banner" data-tone="error">
          <strong>试算没有通过</strong>
          <p>{statement.error}</p>
          <p>文件没有被导入；改好原件或路径后再试。</p>
        </div>
      ) : null}
      {statement.phase === 'loading' ? <p className="rmb-loading">正在读取工作区文件并试算…</p> : null}
      {preview === null ? null : (
        <div className="rmb-card">
          <h3>{preview.fileName ?? statement.resolved?.relative ?? statement.file}</h3>
          {statement.resolved === undefined ? null : (
            <p className="rmb-muted">
              {statement.resolved.relative} · {(statement.resolved.size / 1024).toFixed(1)} KB
            </p>
          )}
          <p>
            抬头：{preview.accountName ?? '未识别'} / {preview.accountNo ?? '未识别'}
            {preview.headerRowNo === null ? '' : `（表头在第 ${preview.headerRowNo} 行）`}
          </p>
          <p>
            明细 {preview.total} 笔：新增 {preview.newCount}，重复 {preview.duplicateCount}，错误 {preview.errorCount}
          </p>
          {preview.items.length === 0 ? null : (
            <div className="rmb-list" aria-label="试算明细">
              {preview.items.map((row, index) => (
                <div key={`${row.rowNo ?? index}`} className="rmb-list-row">
                  <div className="rmb-list-open">
                    <span className="rmb-list-main">
                      <span className="rmb-list-purpose">{row.rowNo === null ? '行号未知' : `第 ${row.rowNo} 行`}</span>
                      <span className="rmb-list-amount">{amountOf(row)}</span>
                    </span>
                    <span className="rmb-list-sub">{rowFacts(row) === '' ? '—' : rowFacts(row)}</span>
                    {row.reason === null ? null : <span className="rmb-list-sub">{row.reason}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {confirmation === null ? null : (
        <div className="rmb-confirm">
          <p className="rmb-confirm-title">{confirmation.title}</p>
          <div className="rmb-proposal">
            <p className="rmb-proposal-title">服务端生成的确认摘要（还没执行）</p>
            <ul className="rmb-proposal-fields">
              {confirmation.items.map((item) => (
                <li key={item.label}>
                  {item.label}：{item.value}
                </li>
              ))}
            </ul>
            <div className="rmb-action-row">
              <button
                type="button"
                className="rmb-btn rmb-btn-primary"
                disabled={busy || confirmation.confirmationId === null}
                onClick={() => void run(() => workbench.confirmStatementImport())}
              >
                {busy ? '导入中…' : '确认导入'}
              </button>
              <button
                type="button"
                className="rmb-btn"
                disabled={busy}
                onClick={() => workbench.closeStatementConfirmation()}
              >
                取消
              </button>
              <span className="rmb-muted">摘要由助手通道按文件事实生成；确认凭据一次性、两分钟有效，文件被换过即失效。</span>
            </div>
          </div>
        </div>
      )}
      {statement.note === null ? null : <p className="rmb-muted">{statement.note}</p>}
    </>
  )
}
