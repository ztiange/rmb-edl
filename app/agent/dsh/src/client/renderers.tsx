/**
 * 业务详情的按对象类型渲染。
 *
 * 为什么不再用「后端事实（原样）」的键值表：那是 P2 阶段用来确认桥通了没有的调试视图，
 * 键名（amount / dutyCode / roundNo）对办理的人没有意义。这里按对象类型给字段配中文名、
 * 格式化金额与时间，并且**只渲染认识的类型**；不认识的类型如实说"没有结构化详情"，
 * 而不是把驼峰键名倒给用户。
 */
import type { ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'

/** 详情事实在原样 JSON 里长这样；用宽松索引取值，缺字段就整行不显示。 */
type Facts = Record<string, unknown>

interface Field {
  label: string
  value: (facts: Facts) => string | null
}

interface Renderer {
  /** 卡片标题 */
  title: string
  fields: Field[]
}

const OUTCOME_LABELS: Record<string, string> = {
  PENDING: '待审批',
  APPROVED: '已批准',
  REJECTED: '已驳回',
  WITHDRAWN: '已撤回',
}

export const ARRANGEMENT_STATUS: Record<string, string> = {
  pending: '待办理',
  declared: '已声明',
  matched: '已匹配',
  settled: '已结清',
}

export const APPLICATION_STATUS: Record<string, string> = {
  draft: '草稿',
  pending: '待审批',
  awaitingFund: '待放款',
  disbursed: '已放款',
  settled: '已结清',
  abandoned: '已作废',
  rejected: '已驳回',
}

/** 金额：两位小数 + 币种；后端给的是十进制字符串，这里只格式化不改口径。 */
function money(facts: Facts): string | null {
  const amount = text(facts.amount)
  if (amount === null) return null
  const currency = text(facts.currency) ?? 'CNY'
  const numeric = Number(amount)
  const shown = Number.isFinite(numeric)
    ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : amount
  return `${shown} ${currency}`
}

/** 时间：ISO → 本地 yyyy-MM-dd HH:mm；解析不了就原样显示，不猜。 */
function time(facts: Facts, key: string): string | null {
  const raw = text(facts[key])
  if (raw === null) return null
  const parsed = Date.parse(raw)
  if (Number.isNaN(parsed)) return raw
  const date = new Date(parsed)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function statusOf(facts: Facts, key: string, labels: Record<string, string>): string | null {
  const raw = text(facts[key])
  if (raw === null) return null
  const label = labels[raw]
  return label === undefined ? raw : label
}

export const DIRECTION_LABELS: Record<string, string> = {
  payment: '付款（公司付出）',
  receipt: '收款（公司收到）',
  refund: '收退款',
}

/** 对象类型 → 渲染规则。键就是后端 TaskDetail.objectType。 */
const RENDERERS: Record<string, Renderer> = {
  advanceApproval: {
    title: '备用金申请审批',
    fields: [
      { label: '申请人', value: (f) => join([text(f.applicantName), text(f.applicantId)]) },
      { label: '事由', value: (f) => text(f.purpose) },
      { label: '金额', value: money },
      { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
      { label: '轮次', value: (f) => (typeof f.roundNo === 'number' ? `第 ${f.roundNo} 轮` : null) },
      { label: '提交时间', value: (f) => time(f, 'submittedAt') },
      { label: '审批状态', value: (f) => statusOf(f, 'outcome', OUTCOME_LABELS) },
      { label: '审批意见', value: (f) => text(f.decisionComment) },
      { label: '办理时间', value: (f) => time(f, 'decidedAt') },
    ],
  },
  advanceBalance: {
    title: '备用金余额处理',
    fields: [
      { label: '事由', value: (f) => text(f.purpose) },
      { label: '金额', value: money },
      { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
      {
        label: '往来余额',
        value: (f) => (text(f.balance) === null ? null : `${f.balance} ${text(f.currency) ?? 'CNY'}`),
      },
      { label: '状态', value: (f) => statusOf(f, 'status', APPLICATION_STATUS) },
      { label: '提交时间', value: (f) => time(f, 'submittedAt') },
    ],
  },
  filingApproval: {
    title: '报销审批',
    fields: [
      { label: '申请人', value: (f) => join([text(f.applicantName), text(f.applicantId)]) },
      { label: '事由', value: (f) => text(f.purpose) },
      { label: '金额', value: money },
      { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
      { label: '轮次', value: (f) => (typeof f.roundNo === 'number' ? `第 ${f.roundNo} 轮` : null) },
      { label: '提交时间', value: (f) => time(f, 'submittedAt') },
      { label: '审批状态', value: (f) => statusOf(f, 'outcome', OUTCOME_LABELS) },
      { label: '审批意见', value: (f) => text(f.decisionComment) },
    ],
  },
  fundArrangement: {
    title: '资金安排',
    fields: [
      { label: '来源', value: (f) => text(f.sourceDescription) },
      { label: '方向', value: (f) => {
        const raw = text(f.fundDirection)
        return raw === null ? null : DIRECTION_LABELS[raw] ?? raw
      } },
      { label: '对手方账号', value: (f) => text(f.counterpartyAccount) },
      { label: '金额', value: money },
      { label: '匹配日', value: (f) => time(f, 'matchingDate') },
      { label: '状态', value: (f) => statusOf(f, 'status', ARRANGEMENT_STATUS) },
      { label: '声明人', value: (f) => text(f.declaredBy) },
      { label: '声明时间', value: (f) => time(f, 'declaredAt') },
    ],
  },
  expenseApplication: {
    title: '备用金申请',
    fields: [
      { label: '事由', value: (f) => text(f.purpose) },
      { label: '金额', value: money },
      { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
      { label: '状态', value: (f) => statusOf(f, 'status', APPLICATION_STATUS) },
      { label: '往来余额', value: (f) => (text(f.balance) === null ? null : `${f.balance} ${text(f.currency) ?? 'CNY'}`) },
      { label: '提交时间', value: (f) => time(f, 'submittedAt') },
    ],
  },
  advanceFiling: {
    title: '备用金报销填报',
    fields: [
      { label: '事由', value: (f) => text(f.purpose) },
      { label: '费用归属', value: (f) => join([text(f.costCenterName), text(f.costCenter)]) },
      { label: '报销合计', value: (f) => (text(f.reimburseTotal) === null ? null : `${f.reimburseTotal} ${text(f.currency) ?? 'CNY'}`) },
      { label: '明细条数', value: (f) => (typeof f.lineCount === 'number' ? String(f.lineCount) : null) },
      { label: '状态', value: (f) => statusOf(f, 'status', APPLICATION_STATUS) },
      { label: '轮次', value: (f) => (typeof f.roundNo === 'number' ? `第 ${f.roundNo} 轮` : null) },
      { label: '提交时间', value: (f) => time(f, 'submittedAt') },
      { label: '驳回原因', value: (f) => text(f.rejectReason) },
    ],
  },
  advanceSettlement: {
    title: '备用金结清',
    fields: [
      { label: '借款人', value: (f) => join([text(f.applicantName), text(f.applicantEmployeeId)]) },
      { label: '事由', value: (f) => text(f.purpose) },
      { label: '应退金额', value: money },
      { label: '公司账户', value: (f) => join([text(f.companyName), text(f.companyAccountNo)]) },
      { label: '申请时间', value: (f) => time(f, 'requestedAt') },
    ],
  },
}

/** 把若干段拼成「主要（次要）」；全空返回 null，让整行消失。 */
function join(parts: Array<string | null>): string | null {
  const main = parts[0] ?? null
  const extra = parts[1] ?? null
  if (main === null) return extra
  return extra === null || extra === main ? main : `${main}（${extra}）`
}

/** 当前可办动作（后端 actions 的两种形状都认）。 */
export interface ActionInfo {
  action: string
  label: string
  requiresConfirmation: boolean
}

export function actionsOf(detail: unknown): ActionInfo[] {
  if (detail === null || typeof detail !== 'object') return []
  const value = (detail as Facts).actions
  const list = Array.isArray(value)
    ? value
    : value !== null && typeof value === 'object' && Array.isArray((value as Facts).actions)
      ? ((value as Facts).actions as unknown[])
      : []
  return list
    .map((entry) => {
      if (entry === null || typeof entry !== 'object') return null
      const item = entry as Facts
      const action = text(item.action)
      if (action === null) return null
      return {
        action,
        label: text(item.label) ?? action,
        requiresConfirmation: item.requiresConfirmation === true,
      }
    })
    .filter((item): item is ActionInfo => item !== null)
}

/** 后端给的动作被阻断时的原因（两种形状）。 */
export function blockedReasonOf(detail: unknown): string | null {
  if (detail === null || typeof detail !== 'object') return null
  const value = (detail as Facts).actions
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const reason = text((value as Facts).blockedReason)
    if (reason !== null) return reason
  }
  return null
}

/**
 * 渲染按对象类型的详情卡片。
 * 不认识的类型不猜字段：只给一句「没有结构化详情」，把判断交回给阻断原因。
 */
export function DetailCard(props: { objectType: string | null; facts: unknown; blockedReason: string | null }): ReactNode {
  const renderer = props.objectType === null ? undefined : RENDERERS[props.objectType]
  const facts = props.facts !== null && typeof props.facts === 'object' ? (props.facts as Facts) : null

  if (renderer === undefined || facts === null) {
    return (
      <section className="rmb-card">
        <h3>办理内容</h3>
        <p className="rmb-muted">
          {props.blockedReason ?? '这个任务类型还没有对应的表单视图；可用助手了解情况，或到页面通道办理。'}
        </p>
      </section>
    )
  }

  const rows = renderer.fields
    .map((field) => ({ label: field.label, value: field.value(facts) }))
    .filter((row): row is { label: string; value: string } => row.value !== null)

  return (
    <section className="rmb-card">
      <h3>{renderer.title}</h3>
      <dl className="rmb-kv">
        {rows.map((row) => (
          <div key={row.label} style={{ display: 'contents' }}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
