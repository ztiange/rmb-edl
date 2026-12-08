/**
 * 业务工具在会话里的卡片。
 *
 * 注册进 `tool.call.toolview`（按 wire 工具名键控）后，这里会替换通用工具行。
 * 目的不是重画工具输出，而是让「查询结果」旁边就有可点击入口：点一下就在工作台
 * 打开同一个列表页或同一笔申请详情，参数直接取工具结果的 page/size/id，
 * 不从回答文字里反解析，也不重新发明一份查询。
 *
 * 入口是员工主动点的本地导航（与从菜单进入等价）；它不改绑定、不写业务。
 */
import type { ReactNode } from 'react'
import type { ToolCallOwnerProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { APPLICATION_STATUS } from './renderers'
import { workbench } from './store'

interface ApplicationFactsLike {
  id: number
  purpose?: string | null
  amount?: string | null
  currency?: string | null
  status?: string | null
}

interface ApplicationsData {
  page?: number
  size?: number
  hasMore?: boolean
  items?: unknown[]
}

interface ApplicationDetailData {
  application?: ApplicationFactsLike
}

interface ToolValue {
  status?: string
  data?: unknown
  message?: string
}

function resultValue(block: { content?: readonly unknown[] }): ToolValue | null {
  const content = block.content ?? []
  for (const item of content) {
    if (item === null || typeof item !== 'object') continue
    const blockItem = item as { type?: unknown; text?: unknown }
    if (blockItem.type !== 'text' || typeof blockItem.text !== 'string') continue
    try {
      const parsed = JSON.parse(blockItem.text) as ToolValue
      return parsed !== null && typeof parsed === 'object' ? parsed : null
    } catch {
      return null
    }
  }
  return null
}

function rawText(block: { content?: readonly unknown[] }): string {
  const content = block.content ?? []
  return content
    .map((item) => {
      if (item === null || typeof item !== 'object') return ''
      const blockItem = item as { type?: unknown; text?: unknown }
      return blockItem.type === 'text' && typeof blockItem.text === 'string' ? blockItem.text : ''
    })
    .filter((text) => text !== '')
    .join('\n')
}

function asApplication(value: unknown): ApplicationFactsLike | null {
  if (value === null || typeof value !== 'object') return null
  const facts = value as ApplicationFactsLike
  return typeof facts.id === 'number' ? facts : null
}

function applicationsOf(value: ToolValue): ApplicationsData {
  const data = value.data !== null && typeof value.data === 'object' ? (value.data as ApplicationsData) : {}
  return data
}

function amountText(facts: ApplicationFactsLike): string {
  const amount = typeof facts.amount === 'string' ? facts.amount.trim() : ''
  if (amount === '') return '金额未知'
  const currency = typeof facts.currency === 'string' && facts.currency.trim() !== '' ? facts.currency : 'CNY'
  return `${amount} ${currency}`
}

function statusText(facts: ApplicationFactsLike): string {
  const raw = typeof facts.status === 'string' ? facts.status.trim() : ''
  if (raw === '') return '状态未知'
  return APPLICATION_STATUS[raw] ?? raw
}

function purposeText(facts: ApplicationFactsLike): string {
  return typeof facts.purpose === 'string' && facts.purpose.trim() !== ''
    ? facts.purpose.trim()
    : `申请 #${facts.id}`
}

function Failure({ value, raw }: { value: ToolValue | null; raw: string }): ReactNode {
  return (
    <>
      <p className="rmb-error">{value?.message ?? '工具没有返回可读结果'}</p>
      {raw === '' ? null : (
        <details>
          <summary>原始结果</summary>
          <pre className="rmb-tool-raw">{raw}</pre>
        </details>
      )}
    </>
  )
}

export function ApplicationListToolView(props: ToolCallOwnerProps): ReactNode {
  if (props.phase === 'preparing') {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请</strong>
          <span className="rmb-muted">正在准备查询…</span>
        </header>
      </section>
    )
  }
  if (props.phase === 'start') {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请</strong>
          <span className="rmb-muted">正在读取本人申请…</span>
        </header>
      </section>
    )
  }

  const raw = rawText(props.block)
  const value = resultValue(props.block)
  if (value === null || value.status !== 'ok') {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请</strong>
          <span className="rmb-muted">读取失败</span>
        </header>
        <Failure value={value} raw={raw} />
      </section>
    )
  }

  const data = applicationsOf(value)
  const page = Number.isSafeInteger(data.page) && Number(data.page) >= 0 ? Number(data.page) : 0
  const size = Number.isSafeInteger(data.size) && Number(data.size) > 0 ? Number(data.size) : 20
  const items = Array.isArray(data.items)
    ? data.items.map(asApplication).filter((facts): facts is ApplicationFactsLike => facts !== null)
    : []
  return (
    <section className="rmb-tool-card">
      <header className="rmb-tool-head">
        <strong>备用金申请</strong>
        <span className="rmb-muted">
          第 {page + 1} 页 · 本页 {items.length} 条 · {data.hasMore === true ? '还有下一页' : '已到最后一页'}
        </span>
      </header>
      {items.length === 0 ? <p className="rmb-muted">这一页没有申请。</p> : null}
      {items.length > 0 ? (
        <div className="rmb-tool-list">
          {items.map((facts) => (
            <button
              key={facts.id}
              type="button"
              className="rmb-tool-item"
              onClick={() => void workbench.openApplication(facts.id)}
            >
              <span>
                {purposeText(facts)} · #{facts.id}
              </span>
              <span>
                {amountText(facts)} · {statusText(facts)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="rmb-action-row">
        <button type="button" className="rmb-btn" onClick={() => void workbench.openApplications(page, size)}>
          在工作台打开这一页
        </button>
        <span className="rmb-muted">按工具结果的 page/size 打开；不改变申请。</span>
      </div>
    </section>
  )
}

export function ApplicationDetailToolView(props: ToolCallOwnerProps): ReactNode {
  if (props.phase === 'preparing') {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请详情</strong>
          <span className="rmb-muted">正在准备读取…</span>
        </header>
      </section>
    )
  }
  if (props.phase === 'start') {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请详情</strong>
          <span className="rmb-muted">正在读取…</span>
        </header>
      </section>
    )
  }

  const raw = rawText(props.block)
  const value = resultValue(props.block)
  if (value === null || value.status !== 'ok') {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请详情</strong>
          <span className="rmb-muted">读取失败</span>
        </header>
        <Failure value={value} raw={raw} />
      </section>
    )
  }

  const data = value.data !== null && typeof value.data === 'object' ? (value.data as ApplicationDetailData) : {}
  const facts = asApplication(data.application)
  if (facts === null) {
    return (
      <section className="rmb-tool-card">
        <header className="rmb-tool-head">
          <strong>备用金申请详情</strong>
          <span className="rmb-muted">结果里没有申请对象</span>
        </header>
      </section>
    )
  }
  return (
    <section className="rmb-tool-card">
      <header className="rmb-tool-head">
        <strong>备用金申请 #{facts.id}</strong>
        <span className="rmb-muted">
          {amountText(facts)} · {statusText(facts)}
        </span>
      </header>
      <p>{purposeText(facts)}</p>
      <div className="rmb-action-row">
        <button type="button" className="rmb-btn" onClick={() => void workbench.openApplication(facts.id)}>
          在工作台打开这笔申请
        </button>
        <span className="rmb-muted">按申请 id 打开；不改变申请。</span>
      </div>
    </section>
  )
}
