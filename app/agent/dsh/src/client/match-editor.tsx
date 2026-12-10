/**
 * 流水核对（UC-13-02）编辑器：看安排 → 勾流水 → 自动或人工匹配。
 *
 * 匹配只有两个入口，都走确认通道（`index.tsx` 的办理区）：
 * - **自动匹配**：由后端在候选内按净额选组，界面上没有可选集合；
 * - **人工匹配**：员工勾一组流水提交，净额必须等于安排金额——这里只做**前置试算**，
 *   把「同方向合计 − 反方向合计」提前摆出来并决定按钮能不能按（与页面通道同一口径），
 *   最终判定仍由后端做。勾不了任何流水时只能走自动匹配。
 *
 * 为什么不在界面里改安排：声明、匹配的写入口都在办理区；这张卡只负责给出候选与选择。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { MatchCandidate, MatchEditor as MatchEditorFacts } from './api'
import { ARRANGEMENT_STATUS, DIRECTION_LABELS } from './renderers'

interface Props {
  editor: MatchEditorFacts
  /** 每次快照重读加一：本地勾选按后端事实清空。 */
  resetSeq: number
  /** 助手建议勾的流水（seq 变化时套用一次）：只预选，不发任何请求，员工可以改。 */
  pendingSelection?: { seq: number; statementIds: number[] } | null
  onMatch: (action: 'matchAuto' | 'matchManual', statementIds: number[]) => Promise<void>
  onReload: () => Promise<void>
}

export function MatchEditor(props: Props): ReactNode {
  const { editor } = props
  const arrangement = editor.arrangement
  const [selected, setSelected] = useState<number[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setSelected([])
    setError(null)
  }, [props.resetSeq, editor.arrangementId])

  const candidates = editor.candidates.ok ? editor.candidates.items : []

  useEffect(() => {
    const pending = props.pendingSelection
    if (pending === null || pending === undefined) return
    // 只预选此刻仍在候选里的流水：建议是按建议那一刻的候选给的
    setSelected(pending.statementIds.filter((id) => candidates.some((item) => item.id === id)))
  }, [props.pendingSelection?.seq])
  const selectedStatements = useMemo(
    () => candidates.filter((item) => selected.includes(item.id)),
    [candidates, selected],
  )
  const net = useMemo(() => netOf(selectedStatements, arrangement), [selectedStatements, arrangement])
  const canManual = selected.length > 0 && (net === null || net.ok)
  const status = arrangement.status === null ? null : (ARRANGEMENT_STATUS[arrangement.status] ?? arrangement.status)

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

  return (
    <section className="rmb-card rmb-filing" aria-label="流水核对编辑器">
      <h3>流水核对 · 资金安排 #{arrangement.id}</h3>
      <p className="rmb-muted">
        净额＝同方向流水合计－反方向流水合计，须等于安排金额；流水按原金额全额计入、不拆分。
        事实读取于 {editor.asOf ?? '未知'}。
      </p>

      <dl className="rmb-kv">
        {row('来源', arrangement.sourceDescription)}
        {row('方向', arrangement.fundDirection === null ? null : (DIRECTION_LABELS[arrangement.fundDirection] ?? arrangement.fundDirection))}
        {row('对手方账号', arrangement.counterpartyAccount)}
        {row('安排金额', moneyText(arrangement.amount, arrangement.currency))}
        {row('匹配日', arrangement.matchingDate)}
        {row('状态', status)}
        {row('声明人', arrangement.declaredBy)}
      </dl>

      <div className="rmb-filing-block">
        <div className="rmb-filing-head">
          <strong>候选流水（{editor.candidates.ok ? candidates.length : '—'}）</strong>
          <span className="rmb-muted">同对方账号、同基准日期、未被占用</span>
        </div>
        {editor.candidates.ok === false ? (
          <div className="rmb-banner" data-tone="error">
            <strong>候选流水读不到</strong>
            <p>{editor.candidates.message}</p>
            <p>读不到不等于没有候选：先按下面的按钮重读，或让安排先完成声明。</p>
            <div className="rmb-action-row">
              <button type="button" className="rmb-btn" disabled={busy !== null} onClick={() => void run('重读中…', () => props.onReload())}>
                重读候选
              </button>
            </div>
          </div>
        ) : candidates.length === 0 ? (
          <p className="rmb-muted">没有可匹配的流水：对方账号与基准日期对不上，或候选已被其他匹配占用。</p>
        ) : (
          <ul className="rmb-filing-list">
            {candidates.map((item) => {
              const checked = selected.includes(item.id)
              const same = item.fundDirection !== null && item.fundDirection === arrangement.fundDirection
              return (
                <li key={item.id}>
                  <label className="rmb-check">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy !== null}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id),
                        )
                      }
                    />
                    <span>{statementLabel(item)}</span>
                  </label>
                  <span className="rmb-muted">{same ? '同方向' : '反方向'}</span>
                </li>
              )
            })}
          </ul>
        )}
        {editor.candidates.ok ? (
          <p className={`rmb-muted`}>
            {selected.length === 0
              ? '未勾选流水：只能自动匹配。'
              : net === null
                ? `已选 ${selected.length} 笔；有金额解析不了，净额交给后端核对。`
                : net.ok
                  ? `同方向 ${moneyText(net.same, arrangement.currency)} − 反方向 ${moneyText(net.opposite, arrangement.currency)} ＝ 净额 ${moneyText(net.net, arrangement.currency)}，等于安排金额，可人工匹配。`
                  : `同方向 ${moneyText(net.same, arrangement.currency)} − 反方向 ${moneyText(net.opposite, arrangement.currency)} ＝ 净额 ${moneyText(net.net, arrangement.currency)}，不等于安排金额，不能人工匹配。`}
          </p>
        ) : null}
      </div>

      {error === null ? null : <p className="rmb-error">{error}</p>}

      <div className="rmb-action-row">
        <button
          type="button"
          className="rmb-btn rmb-btn-primary"
          disabled={busy !== null || editor.candidates.ok === false}
          title={editor.candidates.ok === false ? '候选流水还没读出来：先重读' : undefined}
          onClick={() => void run('发起自动匹配…', () => props.onMatch('matchAuto', []))}
        >
          {busy ?? '自动匹配'}
        </button>
        <button
          type="button"
          className="rmb-btn"
          disabled={busy !== null || !canManual}
          title={!canManual ? '至少勾一笔流水，且净额须等于安排金额' : undefined}
          onClick={() => void run('发起人工匹配…', () => props.onMatch('matchManual', selected))}
        >
          人工匹配（已选 {selected.length} 笔）
        </button>
        <button type="button" className="rmb-btn" disabled={busy !== null} onClick={() => void run('重读中…', () => props.onReload())}>
          重新读取（清空勾选）
        </button>
      </div>
      <p className="rmb-muted">两个按钮都会先出服务端摘要，你点头后才落锤；净额与可用性由后端最终判定。</p>
    </section>
  )
}

/** 详情行：值为空就整行不渲染，不显示一串「-」。 */
function row(label: string, value: string | null | undefined): ReactNode {
  if (value === null || value === undefined || value === '') return null
  return (
    <div key={label} style={{ display: 'contents' }}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function moneyText(amount: string | number | null, currency: string | null): string {
  if (amount === null) return '—'
  const text = typeof amount === 'number' ? String(amount) : amount
  const numeric = Number(text)
  const shown = Number.isFinite(numeric)
    ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : text
  return `${shown} ${currency ?? 'CNY'}`
}

function statementLabel(item: MatchCandidate): string {
  const parts: string[] = [item.bankRef === null ? `流水 #${item.id}` : `流水 ${item.bankRef}`]
  if (item.occurredAt !== null) parts.push(item.occurredAt.slice(0, 10))
  parts.push(moneyText(item.amount, item.currency))
  if (item.counterpartyName !== null) parts.push(item.counterpartyName)
  return parts.join(' · ')
}

interface NetResult {
  same: string
  opposite: string
  net: string
  ok: boolean
}

/**
 * 净额试算（只在界面里把反馈提前，不替代后端判定）。
 *
 * 金额按十进制字符串转「分」再相加，避开浮点误差；任何一项解析不了就返回 null，
 * 交给后端核对，界面不给出未经证实的「可以匹配」。
 */
function netOf(selected: MatchCandidate[], arrangement: MatchEditorFacts['arrangement']): NetResult | null {
  let same = 0
  let opposite = 0
  for (const item of selected) {
    const cents = centsOf(item.amount)
    if (cents === null) return null
    if (item.fundDirection !== null && item.fundDirection === arrangement.fundDirection) same += cents
    else opposite += cents
  }
  const expected = centsOf(arrangement.amount)
  if (expected === null) return null
  const net = same - opposite
  return { same: centsText(same), opposite: centsText(opposite), net: centsText(net), ok: net === expected }
}

function centsOf(value: string | number | null): number | null {
  if (value === null) return null
  const text = typeof value === 'number' ? String(value) : value.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

function centsText(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}
