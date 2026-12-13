import type { Infer } from '@agentic-ui/sdk/client'
import type { dutyList } from '../schema.ts'

type DutyListData = Infer<typeof dutyList>

export function DutyList({ data }: { data: DutyListData }) {
  return <>
    <table className="fact-table">
      <thead><tr><th>流程职责</th><th>当前指定</th><th>时间</th></tr></thead>
      <tbody>{data.items.map(item => <tr key={item.code}>
        <td><strong>{item.label}</strong><br/><small>{item.code}</small></td>
        <td>{item.assigneeEmployeeId
          ? <>{item.assigneeName}<br/><small>{item.assigneeEmployeeId}</small></>
          : <span className="badge muted">未指定</span>}</td>
        <td>{item.assignedAt ?? '—'}</td>
      </tr>)}</tbody>
    </table>
    <p className="meta"><small>读取时间 {data.asOf}。职责指定不表示该员工已拥有相应业务动作权限。</small></p>
  </>
}
