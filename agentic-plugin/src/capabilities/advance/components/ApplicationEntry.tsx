import type { RecordData } from '../schema.ts'

const status: Record<string, string> = {
  draft: '草稿', pending: '待审批', awaitingFund: '待放款', disbursed: '已放款',
  settled: '已结清', abandoned: '已作废', rejected: '已驳回',
}
export function ApplicationEntry({ item }: { item: RecordData }) {
  return <div className="entry">
    <div className="line"><small>#{item.id}　{item.costCenterName ?? '未指定费用归属'}</small>
      <strong>{status[item.status] ?? item.status}</strong></div>
    <div className="line"><b>{item.purpose ?? '未填写事由'}</b><b>{item.amount ?? '—'} {item.currency}</b></div>
  </div>
}
