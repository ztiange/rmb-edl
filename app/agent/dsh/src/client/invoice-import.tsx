/**
 * 发票导入：页面级入口，不挂任务（UC-16-01 V7、REV-EXP-59）。
 *
 * 文件是员工工作区里的发票记录原件：试算与导入都由 host 读字节、服务端解析，页面不自己拆行。
 * 整批原子：任何一行验真/主体/查重不通过就整批拒绝，改好原件再导；试算只读，
 * 第一次导入只拿服务端摘要，员工点「确认导入」才执行。
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { InvoicePreviewRow } from './api'
import { workbench } from './store'

const KIND_LABELS: Record<string, string> = {
  newRow: '可入库',
  duplicate: '重复',
  error: '异常',
}

function useWorkbench() {
  return useSyncExternalStore(workbench.subscribe, workbench.getState, workbench.getState)
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return String(error)
}

function amountOf(row: InvoicePreviewRow): string {
  return row.amount === null ? '价税合计未知' : `¥${String(row.amount)}`
}

function rowFacts(row: InvoicePreviewRow): string {
  const parts: string[] = []
  if (row.invoiceNo !== null) {
    parts.push(row.invoiceCode === null ? row.invoiceNo : `${row.invoiceNo}（${row.invoiceCode}）`)
  }
  if (row.issuedAt !== null) parts.push(`开票 ${row.issuedAt}`)
  return parts.join(' · ')
}

export function InvoiceImport(): ReactNode {
  const state = useWorkbench()
  const slice = state.invoiceImport
  const preview = slice.preview ?? null
  const confirmation = slice.confirmation
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canImport =
    preview !== null &&
    preview.errorCount === 0 &&
    preview.newCount > 0 &&
    slice.phase === 'ready' &&
    state.pageSessionId !== null &&
    confirmation === null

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
        <h3>发票导入</h3>
        <span className="rmb-muted">服务端解析原件；整批原子——任何一张验真或主体不通过就整批拒绝，重复行只跳过</span>
      </div>
      <label className="rmb-field">
        <span>工作区里的发票记录文件（.xls / .xlsx，相对工作区根目录）</span>
        <input
          className="rmb-input"
          value={slice.file}
          onChange={(event) => workbench.setInvoiceImportFile(event.target.value)}
          placeholder="例如：发票记录-2026-11.xlsx"
          disabled={busy}
        />
      </label>
      <div className="rmb-action-row">
        <button
          type="button"
          className="rmb-btn"
          disabled={busy || slice.phase === 'loading' || slice.file.trim() === ''}
          onClick={() => void run(() => workbench.previewInvoiceImport().then(() => undefined))}
        >
          {slice.phase === 'loading' ? '试算中…' : '读取并试算'}
        </button>
        <button
          type="button"
          className="rmb-btn rmb-btn-primary"
          disabled={busy || !canImport}
          onClick={() => void run(() => workbench.importInvoices())}
        >
          {busy ? '导入中…' : '导入整批'}
        </button>
        <span className="rmb-muted">
          {state.pageSessionId === null
            ? '页面会话还没建好，暂时不能导入；稍等或按「读取并试算」重试。'
            : '试算不落库；导入前的摘要由服务端生成。'}
        </span>
      </div>
      {error === null ? null : <p className="rmb-error">{error}</p>}
      {slice.phase === 'error' && slice.error !== undefined ? (
        <div className="rmb-banner" data-tone="error">
          <strong>试算没有通过</strong>
          <p>{slice.error}</p>
          <p>文件没有被导入；改好原件或路径后再试。</p>
        </div>
      ) : null}
      {slice.phase === 'loading' ? <p className="rmb-loading">正在读取工作区文件并试算…</p> : null}
      {preview === null ? null : (
        <div className="rmb-card">
          <h3>{preview.fileName ?? slice.resolved?.relative ?? slice.file}</h3>
          {slice.resolved === undefined ? null : (
            <p className="rmb-muted">
              {slice.resolved.relative} · {(slice.resolved.size / 1024).toFixed(1)} KB
            </p>
          )}
          <p>{preview.headerRowNo === null ? '' : `表头在第 ${preview.headerRowNo} 行`}</p>
          <p>
            票据 {preview.total} 张：可入库 {preview.newCount}，重复 {preview.duplicateCount}，异常 {preview.errorCount}
          </p>
          {preview.errorCount > 0 || preview.duplicateCount > 0 ? (
            <p className="rmb-muted">整批原子：异常行会让整批被拒；重复行只计数、不再入库。改好原件再试算。</p>
          ) : null}
          {preview.errorCount === 0 && preview.newCount === 0 ? (
            <p className="rmb-muted">没有可入库的新票据，整批不会执行。</p>
          ) : null}
          {preview.items.length === 0 ? null : (
            <div className="rmb-list" aria-label="试算明细">
              {preview.items.map((row, index) => (
                <div key={`${row.rowNo ?? index}`} className="rmb-list-row">
                  <div className="rmb-list-open">
                    <span className="rmb-list-main">
                      <span className="rmb-list-purpose">
                        {row.rowNo === null ? '行号未知' : `第 ${row.rowNo} 行`}
                        {row.kind === null ? '' : ` · ${KIND_LABELS[row.kind] ?? row.kind}`}
                      </span>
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
                onClick={() => void run(() => workbench.confirmInvoiceImport())}
              >
                {busy ? '导入中…' : '确认导入'}
              </button>
              <button
                type="button"
                className="rmb-btn"
                disabled={busy}
                onClick={() => workbench.closeInvoiceConfirmation()}
              >
                取消
              </button>
              <span className="rmb-muted">摘要由助手通道按文件事实生成；确认凭据一次性、两分钟有效，文件被换过即失效。</span>
            </div>
          </div>
        </div>
      )}
      {slice.note === null ? null : <p className="rmb-muted">{slice.note}</p>}
    </>
  )
}
