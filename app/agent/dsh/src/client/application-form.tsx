/**
 * 备用金申请表单（UC-01-01 步骤 1–3）。
 *
 * 为什么要有它：工作台不能只会「看任务 + 审批」。员工开一张新申请、改自己的草稿、
 * 驳回后修订，这些都是同一个业务动作的三个入口，所以共用这一张表单。
 *
 * 边界：
 * - 金额只收十进制字符串（后端也要十进制字符串，避免浮点）；步进校验在前端先拦一道。
 * - 收款账号由员工档案快照取得（V7），表单只展示、不可改。
 * - 保存只落草稿；提交是落锤，走确认通道（submit 动作）。
 */
import { useState, type ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { ApplicationMaterial, ApplicationOptions } from './api'

interface Props {
  options: ApplicationOptions
  /** 预填值（改草稿/修订时来自任务详情）。 */
  initial?: Partial<ApplicationMaterial>
  /** 保存草稿 / 修订。返回后由调用方刷新。 */
  onSave: (material: ApplicationMaterial) => Promise<void>
  onCancel: () => void
  /** 新建时是「保存草稿」，改稿时是「保存修改」。 */
  saveLabel: string
}

export function ApplicationForm(props: Props): ReactNode {
  const [purpose, setPurpose] = useState(props.initial?.purpose ?? '')
  const [costCenter, setCostCenter] = useState(props.initial?.costCenter ?? props.options.costCenters[0]?.code ?? '')
  const [amount, setAmount] = useState(props.initial?.amount ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)


  const amountOk = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0
  const canSave = purpose.trim() !== '' && costCenter !== '' && amountOk && !busy

  const submit = async (): Promise<void> => {
    if (!canSave) return
    setBusy(true)
    setError(null)
    try {
      await props.onSave({ purpose: purpose.trim(), costCenter, amount: amount.trim() })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const account = props.options.receivingAccountName === null
    ? null
    : `${props.options.receivingAccountName} · ${props.options.receivingAccountNo ?? ''}`

  return (
    <section className="rmb-card">
      <h3>备用金申请</h3>
      <div className="rmb-form">
        <label className="rmb-field">
          <span>公务事由（必填）</span>
          <input
            className="rmb-input"
            value={purpose}
            onChange={(event) => setPurpose(event.target.value)}
            placeholder="例如：客户拜访差旅"
            maxLength={120}
          />
        </label>
        <label className="rmb-field">
          <span>费用归属（必填）</span>
          <select className="rmb-input" value={costCenter} onChange={(event) => setCostCenter(event.target.value)}>
            {props.options.costCenters.map((center) => (
              <option key={center.code} value={center.code}>
                {center.name}（{center.code}）
              </option>
            ))}
          </select>
        </label>
        <label className="rmb-field">
          <span>
            申请金额（必填，CNY
            {props.options.singleLimit === null ? '' : ` · 单笔上限 ${props.options.singleLimit}`}）
          </span>
          <input
            className="rmb-input"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="例如：3500.00"
          />
        </label>
        <div className="rmb-field">
          <span>收款账户（来自员工档案，不可改）</span>
          <div className="rmb-static">{account ?? '档案里还没有收款账号，先去页面通道补全'}</div>
        </div>
      </div>
      {amount.trim() !== '' && !amountOk ? (
        <p className="rmb-error">金额要写成十进制数字（最多两位小数），且大于 0</p>
      ) : null}
      {error === null ? null : <p className="rmb-error">{error}</p>}
      <div className="rmb-action-row">
        <button type="button" className="rmb-btn rmb-btn-primary" disabled={!canSave} onClick={() => void submit()}>
          {busy ? '保存中…' : props.saveLabel}
        </button>
        <button type="button" className="rmb-btn" disabled={busy} onClick={props.onCancel}>
          取消
        </button>
        <span className="rmb-muted">
          保存只落草稿；提交审批要在任务里按「提交审批」，由你本人确认。
        </span>
      </div>
    </section>
  )
}
