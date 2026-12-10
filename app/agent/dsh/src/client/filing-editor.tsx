/**
 * 报销填报（`advanceFiling`）编辑器：选票 → 配对 → 明细。
 *
 * 三件事各有各的写入口，不能混：
 * - **选票**（把票据选入/移出本单）立刻写后端——它会占用或释放票据，是别人也看得见的；
 * - **配对与明细**是整单替换，只在点「保存整单」时写；本地草稿行在保存前不生效；
 * - **提交**不在这里：它是落锤，走确认通道（见 `index.tsx` 的办理区）。
 *
 * 契约与校验都在 host（`lib/workspace/filing.mjs`）：这里只渲染 host 给的候选与可选项，
 * 本地预检只挡「拼不出来的输入」（没选消费、金额不是十进制数），业务拒绝（票据须先选入、
 * 同一消费/票据不得重复、票面勾稽）由后端给，界面不自己判一遍——两处各判一次会给出不同结论。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { FilingEditor, FilingEntryItem, FilingFacts, FilingLineInput } from './api'

const DECIMAL = /^\d+(\.\d{1,2})?$/

interface DraftRow {
  key: string
  /** 选中的消费；还没选就是 null。 */
  entryId: number | null
  /** 报销金额：留空 = 沿用消费金额。 */
  amount: string
  /** 这一行配了哪些**已选入本单**的票据。 */
  paired: number[]
}

interface Props {
  editor: FilingEditor
  /** 每次整单重读加一：草稿行按后端事实重置。 */
  resetSeq: number
  onDirty: (dirty: boolean) => void
  onSelectEvidence: (invoiceId: number) => Promise<void>
  onRemoveEvidence: (invoiceId: number) => Promise<void>
  onSaveLines: (lines: FilingLineInput[]) => Promise<void>
  onReload: () => Promise<void>
}

let rowCounter = 0
function nextKey(): string {
  rowCounter += 1
  return `row-${rowCounter}`
}

export function FilingEditor(props: Props): ReactNode {
  const { editor } = props
  const filing = editor.filing
  const [rows, setRows] = useState<DraftRow[]>(() => rowsOf(filing))
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const lastReset = useRef(props.resetSeq)

  // 票据被移出本单后，草稿里对它的配对必须跟着消失（后端已经解除了行级配对）。
  useEffect(() => {
    if (lastReset.current !== props.resetSeq) {
      lastReset.current = props.resetSeq
      setRows(rowsOf(filing))
      setError(null)
      setNote(null)
      return
    }
    const selected = new Set(filing.selectedInvoices.map((invoice) => invoice.id))
    setRows((current) =>
      current.map((row) => ({ ...row, paired: row.paired.filter((id) => selected.has(id)) })),
    )
  }, [filing, props.resetSeq])

  const baseline = useMemo(() => rowsOf(filing), [filing])
  const dirty = useMemo(() => !sameRows(rows, baseline), [rows, baseline])
  useEffect(() => {
    props.onDirty(dirty)
  }, [dirty])

  const entries = editor.entries.ok ? editor.entries.items : []
  const entryById = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries])
  const selectedInvoices = filing.selectedInvoices
  const usedEntries = new Set(rows.map((row) => row.entryId).filter((id): id is number => id !== null))
  const pairedElsewhere = (rowKey: string): Set<number> => {
    const taken = new Set<number>()
    for (const row of rows) {
      if (row.key === rowKey) continue
      for (const id of row.paired) taken.add(id)
    }
    return taken
  }

  /** 本单已选但没配到任何草稿行的票据：提交前必须清零，保存前先提醒。 */
  const unpaired = selectedInvoices.filter(
    (invoice) => !rows.some((row) => row.paired.includes(invoice.id)),
  )

  const problems = rows
    .map((row, index) => problemOf(row, index + 1, entryById))
    .filter((problem): problem is string => problem !== null)
  const warnings = rows
    .map((row, index) => warningOf(row, index + 1))
    .filter((warning): warning is string => warning !== null)
  const canSave = busy === null && problems.length === 0

  const run = async (label: string, task: () => Promise<void>): Promise<void> => {
    if (busy !== null) return
    setBusy(label)
    setError(null)
    try {
      await task()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  const save = (): void => {
    void run('保存中…', async () => {
      await props.onSaveLines(
        rows.map((row) => ({
          entryId: row.entryId as number,
          pairedInvoiceIds: [...row.paired],
          reimburseAmount: row.amount.trim() === '' ? null : row.amount.trim(),
        })),
      )
      setNote('已保存整单：明细与配对按后端此刻的事实重置。')
    })
  }

  return (
    <section className="rmb-card rmb-filing" aria-label="报销填报编辑器">
      <h3>报销填报 · 选票 / 配对 / 明细</h3>
      <p className="rmb-muted">
        选票立即生效（会占用票据）；明细与配对是整单替换，点「保存整单」才写。
        事实读取于 {editor.asOf ?? '未知'}。
      </p>

      <div className="rmb-filing-block">
        <div className="rmb-filing-head">
          <strong>已选入本单的票据（{selectedInvoices.length}）</strong>
          <span className="rmb-muted">配对只能从这里面挑</span>
        </div>
        {selectedInvoices.length === 0 ? (
          <p className="rmb-muted">本单还没有选入任何票据。先在下面的候选里选入，再配到明细行。</p>
        ) : (
          <ul className="rmb-filing-list">
            {selectedInvoices.map((invoice) => (
              <li key={invoice.id}>
                <span>{invoiceLabel(invoice.invoiceNo, invoice.invoiceCode, invoice.id)}</span>
                <button
                  type="button"
                  className="rmb-btn"
                  disabled={busy !== null}
                  onClick={() =>
                    void run('移出中…', async () => {
                      await props.onRemoveEvidence(invoice.id)
                      setNote('已移出本单：它占用的票据已释放，草稿里对它的配对也一并去掉。')
                    })
                  }
                >
                  移出本单
                </button>
              </li>
            ))}
          </ul>
        )}
        {unpaired.length > 0 ? (
          <p className="rmb-error">
            还有 {unpaired.length} 张已选票据没配到任何一行；提交前必须全部配完，否则后端会拒绝提交。
          </p>
        ) : null}
      </div>

      <div className="rmb-filing-block">
        <div className="rmb-filing-head">
          <strong>明细行（{rows.length}）</strong>
          <button
            type="button"
            className="rmb-btn"
            disabled={busy !== null || editor.entries.ok === false || entries.length === 0}
            onClick={() =>
              setRows((current) => [...current, { key: nextKey(), entryId: null, amount: '', paired: [] }])
            }
          >
            + 加一行
          </button>
        </div>
        {editor.entries.ok === false ? (
          <p className="rmb-error">候选消费读不到：{editor.entries.message}（不能加新行，已有行仍可保存）</p>
        ) : entries.length === 0 ? (
          <p className="rmb-muted">本单还没有登记消费：先在下方「登记消费」补记，再回到这里加明细行。</p>
        ) : null}
        {rows.length === 0 ? <p className="rmb-muted">还没有明细行。</p> : null}
        {rows.map((row, index) => {
          const taken = pairedElsewhere(row.key)
          const entry = row.entryId === null ? undefined : entryById.get(row.entryId)
          return (
            <div className="rmb-filing-row" key={row.key}>
              <div className="rmb-filing-row-head">
                <strong>第 {index + 1} 行</strong>
                <button
                  type="button"
                  className="rmb-btn"
                  disabled={busy !== null}
                  onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                >
                  删掉这一行
                </button>
              </div>
              <label className="rmb-field">
                <span>消费明细（必填）</span>
                {editor.entries.ok ? (
                  <select
                    className="rmb-input"
                    value={row.entryId === null ? '' : String(row.entryId)}
                    onChange={(event) =>
                      setRows((current) =>
                        current.map((item) =>
                          item.key === row.key
                            ? { ...item, entryId: event.target.value === '' ? null : Number(event.target.value) }
                            : item,
                        ),
                      )
                    }
                  >
                    <option value="">— 选一条消费 —</option>
                    {entries.map((candidate) => (
                      <option
                        key={candidate.id}
                        value={candidate.id}
                        disabled={usedEntries.has(candidate.id) && candidate.id !== row.entryId}
                      >
                        {entryLabel(candidate)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="rmb-muted">
                    {entry === undefined ? `消费 #${row.entryId ?? '?'}` : entryLabel(entry)}
                  </span>
                )}
              </label>
              <label className="rmb-field">
                <span>
                  报销金额（留空则沿用消费金额{entry?.amount == null ? '' : `：${entry.amount}`}）
                </span>
                <input
                  className="rmb-input"
                  inputMode="decimal"
                  value={row.amount}
                  onChange={(event) =>
                    setRows((current) =>
                      current.map((item) => (item.key === row.key ? { ...item, amount: event.target.value } : item)),
                    )
                  }
                />
              </label>
              <div className="rmb-field">
                <span>配对票据（只能选已选入本单的；一张票只能配一行）</span>
                {selectedInvoices.length === 0 ? (
                  <span className="rmb-muted">本单还没有已选票据可配。</span>
                ) : (
                  <div className="rmb-handoff-fields">
                    {selectedInvoices.map((invoice) => (
                      <label className="rmb-check" key={invoice.id}>
                        <input
                          type="checkbox"
                          checked={row.paired.includes(invoice.id)}
                          disabled={busy !== null || (taken.has(invoice.id) && !row.paired.includes(invoice.id))}
                          onChange={(event) => {
                            const checked = event.target.checked
                            setRows((current) =>
                              current.map((item) => {
                                if (item.key !== row.key) return item
                                const paired = checked
                                  ? [...item.paired, invoice.id]
                                  : item.paired.filter((id) => id !== invoice.id)
                                return { ...item, paired }
                              }),
                            )
                          }}
                        />
                        <span>{invoiceLabel(invoice.invoiceNo, invoice.invoiceCode, invoice.id)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="rmb-filing-block">
        <div className="rmb-filing-head">
          <strong>候选票据</strong>
          <span className="rmb-muted">能不能选入由 host 判定；灰掉的项后面写着原因</span>
        </div>
        {editor.invoices.ok === false ? (
          <p className="rmb-error">候选票据读不到：{editor.invoices.message}（仍可在本单已选票据之间配对）</p>
        ) : editor.invoices.items.length === 0 ? (
          <p className="rmb-muted">名下还没有票据：先在左栏「收票」验真收票，再回来选入本单。</p>
        ) : (
          <ul className="rmb-filing-list">
            {editor.invoices.items.map((invoice) => (
              <li key={invoice.id}>
                <span>
                  {invoiceLabel(invoice.invoiceNo, invoice.invoiceCode, invoice.id)}
                  {invoice.faceAmount == null ? '' : ` · 票面 ${invoice.faceAmount} ${invoice.faceCurrency ?? ''}`}
                  {invoice.status === null ? '' : ` · ${invoice.status}`}
                </span>
                {invoice.selected ? (
                  <span className="rmb-muted">已在本单</span>
                ) : (
                  <button
                    type="button"
                    className="rmb-btn"
                    disabled={busy !== null || !invoice.selectable}
                    title={invoice.blockedReason ?? undefined}
                    onClick={() =>
                      void run('选入中…', async () => {
                        await props.onSelectEvidence(invoice.id)
                        setNote('已选入本单并占用；配对仍要靠「保存整单」写。')
                      })
                    }
                  >
                    {invoice.selectable ? '选入本单' : '不能选入'}
                  </button>
                )}
                {invoice.blockedReason === null ? null : (
                  <span className="rmb-muted">{invoice.blockedReason}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {problems.map((problem) => (
        <p className="rmb-error" key={problem}>
          {problem}
        </p>
      ))}
      {warnings.map((warning) => (
        <p className="rmb-muted" key={warning}>
          {warning}
        </p>
      ))}
      {error === null ? null : <p className="rmb-error">{error}</p>}
      {note === null ? null : <p className="rmb-muted">{note}</p>}

      <div className="rmb-action-row">
        <button type="button" className="rmb-btn rmb-btn-primary" disabled={!canSave} onClick={save}>
          {busy ?? '保存整单'}
        </button>
        <button
          type="button"
          className="rmb-btn"
          disabled={busy !== null}
          onClick={() => void run('重读中…', () => props.onReload())}
        >
          重新读取（丢弃未保存的行）
        </button>
        {dirty ? <span className="rmb-muted">有未保存的明细改动：保存前不能提交报销。</span> : null}
      </div>
    </section>
  )
}

/** 草稿行的初值：后端此刻的明细与行级配对。 */
function rowsOf(filing: FilingFacts): DraftRow[] {
  return filing.lines.map((line, index) => ({
    key: `line-${line.id}-${index}`,
    entryId: line.entryId,
    amount: line.reimburseAmount === null || line.reimburseAmount === undefined ? '' : String(line.reimburseAmount),
    paired: line.invoices.map((invoice) => invoice.id),
  }))
}

function sameRows(left: DraftRow[], right: DraftRow[]): boolean {
  if (left.length !== right.length) return false
  return left.every((row, index) => {
    const other = right[index]
    if (row.entryId !== other.entryId) return false
    if (row.amount.trim() !== other.amount.trim()) return false
    if (row.paired.length !== other.paired.length) return false
    const sorted = [...row.paired].sort((a, b) => a - b)
    const otherSorted = [...other.paired].sort((a, b) => a - b)
    return sorted.every((id, position) => id === otherSorted[position])
  })
}

/** 拼不出来的输入（本地就挡）；业务规则不在这里判。 */
function problemOf(row: DraftRow, position: number, entryById: Map<number, FilingEntryItem>): string | null {
  if (row.entryId === null) return `第 ${position} 行还没选消费明细`
  if (entryById.size > 0 && !entryById.has(row.entryId)) {
    return `第 ${position} 行的消费 #${row.entryId} 不在本单名下`
  }
  const amount = row.amount.trim()
  if (amount !== '' && (!DECIMAL.test(amount) || Number(amount) <= 0)) {
    return `第 ${position} 行的报销金额要写成大于零的十进制数（最多两位小数）`
  }
  return null
}

/** 后端一定会拒、但本地不替它判的情况：先说清，免得点了保存才知道。 */
function warningOf(row: DraftRow, position: number): string | null {
  if (row.paired.length === 0) return `第 ${position} 行还没配票据：后端要求每行至少配一张，配了才能保存`
  return null
}

function invoiceLabel(invoiceNo: string | null, invoiceCode: string | null, id: number): string {
  if (invoiceNo !== null && invoiceNo !== '') return `票 ${invoiceNo}${invoiceCode ? `（${invoiceCode}）` : ''}`
  return `票据 #${id}`
}

function entryLabel(entry: FilingEntryItem): string {
  const parts: string[] = [`消费 #${entry.id}`]
  if (entry.occurredAt !== null) parts.push(entry.occurredAt.slice(0, 10))
  if (entry.amount !== null) parts.push(`${entry.amount} ${entry.currency ?? ''}`.trim())
  if (entry.scene !== null) parts.push(entry.scene)
  if (entry.expenseType !== null) parts.push(entry.expenseType)
  return parts.join(' · ')
}
