/**
 * 按对象类型的可编辑表单：字段、必填与格式都来自 host 的表单规格（`GET /forms`）。
 *
 * 为什么不让客户端自己定字段：白名单只有一个权威（host 的 `lib/workspace/forms.mjs`），
 * 客户端 bundler 又不能与 host 共享运行时模块，所以规格走网络；这里只负责渲染与本地校验，
 * 保存时 host 会按同一份白名单再清洗一次。
 *
 * 边界：
 * - 金额这类十进制字段只收十进制字符串（后端也要十进制字符串，避免浮点）。
 * - 候选清单与只读项来自表单前置事实（员工档案快照）；没有接入的来源如实说明，不假装有候选。
 * - 保存只落草稿；提交是落锤，走确认通道，不在这张表单里。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { ApplicationOptions, FormFieldSpec, FormSpec, FormStaticSpec } from './api'

const DECIMAL = /^\d+(\.\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Props {
  spec: FormSpec
  /** 表单前置事实（候选清单、额度、只读项）；读不到时为 null。 */
  options: ApplicationOptions | null
  /** 预填值（改草稿/修订时来自任务详情）。 */
  initial?: Record<string, string>
  /**
   * 待填字段（助手提案 / 导航预填）。
   *
   * 只填用户**还没动过**的项：改过的项保留用户的内容，并在回报里说明。
   * 这样「采用建议」不会把人刚敲的字冲掉。
   */
  pendingFill?: Record<string, string> | null
  /** 填入结果回报（填了哪些、保留了哪些、哪些填不进去）；由调用方决定怎么说明、收不收卡片。 */
  onFillResult?: (result: { applied: string[]; skipped: string[]; unresolved: string[] }) => void
  /**
   * 把**选定**的字段交给助手（§3.4「草稿交给助手」）。
   *
   * 只发勾了的那几项：默认一项都不勾，整张表单不会被自动上传。返回值是给员工看的回执
   * （由调用方按 host 实际发出去的字段写），正文与校验都在 host。
   */
  onSendDraft?: (fields: Record<string, string>) => Promise<string>
  /** 保存草稿 / 修订。返回后由调用方刷新。 */
  onSave: (material: Record<string, string>) => Promise<void>
  onCancel: () => void
  /** 新建时是「保存草稿」，改稿时是「保存修改」。 */
  saveLabel: string
}

export function ObjectForm(props: Props): ReactNode {
  const { spec, options } = props
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(spec, props.initial, options))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 「交给助手」勾了哪些字段；默认全不勾——不勾就不发。 */
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [sending, setSending] = useState(false)
  const [sendNote, setSendNote] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  /** 用户动过哪些字段（只给填入判断用，不参与渲染）。 */
  const touched = useRef<Record<string, boolean>>({})

  const fillKey = props.pendingFill === null || props.pendingFill === undefined ? '' : JSON.stringify(props.pendingFill)
  const onFillResult = props.onFillResult
  useEffect(() => {
    const fill = props.pendingFill
    if (fill === null || fill === undefined) return
    const applied: string[] = []
    const skipped: string[] = []
    const unresolved: string[] = []
    const next: Record<string, string> = {}
    for (const field of spec.fields) {
      const value = fill[field.key]
      if (value === undefined) continue
      if (touched.current[field.key] === true) {
        skipped.push(field.label)
        continue
      }
      const resolved = resolveFieldValue(field, options, value)
      if (resolved === null) {
        unresolved.push(field.label)
        continue
      }
      next[field.key] = resolved
      applied.push(field.label)
    }
    if (Object.keys(next).length > 0) setValues((current) => ({ ...current, ...next }))
    onFillResult?.({ applied, skipped, unresolved })
  }, [fillKey])

  /** 只提示「填了但格式不对」的项。 */
  const problems = spec.fields
    .filter((field) => (values[field.key] ?? '').trim() !== '')
    .map((field) => problemOf(field, options, values[field.key] ?? ''))
    .filter((problem): problem is string => problem !== null)
  /** 必填但还空着的项：按钮禁用时给出可执行的原因，否则看不出还差什么。 */
  const missing = spec.fields
    .filter((field) => field.required && (values[field.key] ?? '').trim() === '')
    .map((field) => field.label)
  const canSave = spec.fields.every((field) => problemOf(field, options, values[field.key] ?? '') === null) && !busy

  const submit = async (): Promise<void> => {
    if (!canSave) return
    setBusy(true)
    setError(null)
    try {
      const material: Record<string, string> = {}
      for (const field of spec.fields) material[field.key] = (values[field.key] ?? '').trim()
      await props.onSave(material)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const set = (key: string, value: string): void => {
    touched.current[key] = true
    setValues((current) => ({ ...current, [key]: value }))
  }

  const pickedFields = spec.fields.filter((field) => picked[field.key] === true)
  const send = async (): Promise<void> => {
    const onSendDraft = props.onSendDraft
    if (onSendDraft === undefined || pickedFields.length === 0 || sending) return
    setSending(true)
    setSendError(null)
    setSendNote(null)
    try {
      const fields: Record<string, string> = {}
      for (const field of pickedFields) fields[field.key] = (values[field.key] ?? '').trim()
      setSendNote(await onSendDraft(fields))
    } catch (failure) {
      setSendError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="rmb-card">
      <h3>{spec.title}</h3>
      <div className="rmb-form">
        {spec.fields.map((field) => {
          const candidates = optionListOf(field, options)
          const value = values[field.key] ?? ''
          return (
            <label className="rmb-field" key={field.key}>
              <span>{labelOf(field, options)}</span>
              {field.kind === 'select' && candidates !== null ? (
                <select className="rmb-input" value={value} onChange={(event) => set(field.key, event.target.value)}>
                  {candidates.map((candidate) => (
                    <option key={candidate.code} value={candidate.code}>
                      {candidate.name}（{candidate.code}）
                    </option>
                  ))}
                </select>
              ) : field.kind === 'date' ? (
                <input
                  className="rmb-input"
                  type="date"
                  value={value}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              ) : (
                <input
                  className="rmb-input"
                  inputMode={field.kind === 'decimal' ? 'decimal' : undefined}
                  value={value}
                  maxLength={field.maxLength}
                  placeholder={field.placeholder}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              )}
              {field.kind === 'select' && candidates === null ? (
                <span className="rmb-muted">候选清单「{field.options ?? '?'}」没读到，先手填。</span>
              ) : null}
            </label>
          )
        })}
        {spec.statics.map((item) => (
          <div className="rmb-field" key={item.source}>
            <span>
              {item.label}
              {item.note === undefined ? '' : `（${item.note}）`}
            </span>
            <div className="rmb-static">{staticTextOf(item, options)}</div>
          </div>
        ))}
      </div>
      {problems.map((problem) => (
        <p className="rmb-error" key={problem}>
          {problem}
        </p>
      ))}
      {missing.length === 0 ? null : (
        <p className="rmb-muted">还差必填项：{missing.join('、')}。补齐后才能按「{props.saveLabel}」。</p>
      )}
      {error === null ? null : <p className="rmb-error">{error}</p>}
      {props.onSendDraft === undefined ? null : (
        <div className="rmb-handoff">
          <div className="rmb-handoff-title">把草稿交给助手</div>
          <p className="rmb-muted">
            只发你勾选的项，带「未保存」标识；不勾就不发，整张表单不会自动上传。
          </p>
          <div className="rmb-handoff-fields">
            {spec.fields.map((field) => (
              <label className="rmb-check" key={field.key}>
                <input
                  type="checkbox"
                  checked={picked[field.key] === true}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setSendNote(null)
                    setPicked((current) => ({ ...current, [field.key]: checked }))
                  }}
                />
                <span>{field.label}</span>
              </label>
            ))}
          </div>
          <div className="rmb-action-row">
            <button
              type="button"
              className="rmb-btn"
              disabled={pickedFields.length === 0 || sending}
              onClick={() => void send()}
            >
              {sending ? '发送中…' : `把选中的 ${pickedFields.length} 项发给助手（未保存）`}
            </button>
          </div>
          {sendNote === null ? null : <p className="rmb-muted">{sendNote}</p>}
          {sendError === null ? null : <p className="rmb-error">{sendError}</p>}
        </div>
      )}
      <div className="rmb-action-row">
        <button type="button" className="rmb-btn rmb-btn-primary" disabled={!canSave} onClick={() => void submit()}>
          {busy ? '保存中…' : props.saveLabel}
        </button>
        <button type="button" className="rmb-btn" disabled={busy} onClick={props.onCancel}>
          取消
        </button>
        {spec.note === undefined ? null : <span className="rmb-muted">{spec.note}</span>}
      </div>
    </section>
  )
}

/** 初值：详情给了就用详情；没给的下拉项取第一个候选（与旧表单一致）。 */
function initialValues(
  spec: FormSpec,
  initial: Record<string, string> | undefined,
  options: ApplicationOptions | null,
): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of spec.fields) {
    const given = initial?.[field.key]
    if (typeof given === 'string') {
      values[field.key] = given
      continue
    }
    values[field.key] = optionListOf(field, options)?.[0]?.code ?? ''
  }
  return values
}

/** 候选清单：只认已接入的来源，没接入就返回 null（界面如实说明，不假装有候选）。 */
function optionListOf(
  field: FormFieldSpec,
  options: ApplicationOptions | null,
): Array<{ code: string; name: string }> | null {
  if (field.options !== 'costCenters') return null
  return options?.costCenters ?? null
}

function problemOf(field: FormFieldSpec, options: ApplicationOptions | null, raw: string): string | null {
  const text = raw.trim()
  if (text === '') return field.required ? `${field.label}必填` : null
  if (field.kind === 'date') {
    const instant = new Date(`${text}T00:00:00Z`)
    if (!DATE.test(text) || Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== text) {
      return `${field.label}要写成有效的 yyyy-MM-dd 日期`
    }
    return null
  }
  if (field.kind === 'decimal' && (!DECIMAL.test(text) || Number(text) <= 0)) {
    return `${field.label}要写成十进制数字（最多两位小数），且大于 0`
  }
  const candidates = optionListOf(field, options)
  if (candidates !== null && !candidates.some((candidate) => candidate.code === text)) {
    return `${field.label}要选候选清单里的项`
  }
  return null
}

/**
 * 填入值归一：有候选清单的项只接受候选里的值——编码原样命中，否则按名称精确命中。
 *
 * 助手与员工都可能说名称（「研发中心-平台组」），而下拉项的值是编码；直接塞进去会让
 * 下拉显示成空、保存时又把名称当编码存进草稿，提交那一刻才被拒。命不中就返回 null，
 * 由调用方如实回报，不猜也不硬填。
 */
export function resolveFieldValue(
  field: FormFieldSpec,
  options: ApplicationOptions | null,
  raw: string,
): string | null {
  const candidates = optionListOf(field, options)
  if (candidates === null) return raw
  const byCode = candidates.find((candidate) => candidate.code === raw)
  if (byCode !== undefined) return byCode.code
  const byName = candidates.find((candidate) => candidate.name === raw)
  return byName === undefined ? null : byName.code
}

function labelOf(field: FormFieldSpec, options: ApplicationOptions | null): string {
  const parts: string[] = [field.label]
  if (field.required) parts.push('必填')
  if (field.unit !== undefined) parts.push(field.unit)
  const limit = limitOf(field.limitSource, options)
  if (limit !== null) parts.push(`${field.limitLabel ?? '上限'} ${limit}`)
  return parts.length === 1 ? parts[0] : `${parts[0]}（${parts.slice(1).join('，')}）`
}

function limitOf(source: string | undefined, options: ApplicationOptions | null): number | string | null {
  if (source === undefined || options === null) return null
  const value = (options as unknown as Record<string, unknown>)[source]
  return typeof value === 'number' || typeof value === 'string' ? value : null
}

function staticTextOf(item: FormStaticSpec, options: ApplicationOptions | null): string {
  if (item.source === 'receivingAccount') {
    if (options === null || options.receivingAccountName === null) {
      return '档案里还没有收款账号，先去页面通道补全'
    }
    return `${options.receivingAccountName} · ${options.receivingAccountNo ?? ''}`
  }
  if (item.source === 'invoiceCurrency') return 'CNY（人民币）'
  return `（来源「${item.source}」未接入）`
}
