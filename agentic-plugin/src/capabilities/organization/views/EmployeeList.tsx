import type { Infer } from '@agentic-ui/sdk/client'
import type { employeeList } from '../schema.ts'

type EmployeeListData = Infer<typeof employeeList>

const statusText = {
  onjob: '在职',
  resigned: '离职',
}

export function EmployeeList({ data }: { data: EmployeeListData }) {
  return <>
    {data.items.length === 0
      ? <div className="empty">没有符合当前筛选条件的员工。</div>
      : <table className="fact-table">
          <thead><tr><th>员工</th><th>工号</th><th>状态</th><th>账号关联</th></tr></thead>
          <tbody>
            {data.items.map(employee => <tr key={employee.employeeId}>
              <td><strong>{employee.name}</strong></td>
              <td>{employee.employeeId}</td>
              <td><span className={`badge${employee.status === 'resigned' ? ' muted' : ''}`}>
                {statusText[employee.status]}
              </span></td>
              <td>{employee.accountBound ? '已绑定' : '未绑定'}</td>
            </tr>)}
          </tbody>
        </table>}
    <p className="meta"><small>
      第 {data.page + 1} 页，共 {data.total} 人，本页 {data.items.length} 人。
      如需下一页或查看某人详情，请在会话中指定页码或工号。
    </small></p>
  </>
}
