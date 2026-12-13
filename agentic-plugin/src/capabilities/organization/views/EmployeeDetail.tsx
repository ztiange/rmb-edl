import type { Infer } from '@agentic-ui/sdk/client'
import type { employeeDetail } from '../schema.ts'

type EmployeeDetailData = Infer<typeof employeeDetail>

export function EmployeeDetail({ data }: { data: EmployeeDetailData }) {
  return <>
    <dl className="fact-grid">
      <div className="fact"><dt>员工</dt><dd>{data.name}</dd></div>
      <div className="fact"><dt>工号</dt><dd>{data.employeeId}</dd></div>
      <div className="fact"><dt>档案状态</dt><dd>{data.status === 'onjob' ? '在职' : '离职'}</dd></div>
      <div className="fact"><dt>账号关联</dt><dd>{data.accountBound ? '已绑定' : '未绑定'}</dd></div>
    </dl>
    <section>
      <strong>可选费用归属</strong>
      {data.costCenters.length === 0
        ? <p>暂无可选费用归属。</p>
        : <table className="fact-table">
            <thead><tr><th>编码</th><th>名称</th></tr></thead>
            <tbody>{data.costCenters.map(item =>
              <tr key={item.code}><td>{item.code}</td><td>{item.name}</td></tr>)}</tbody>
          </table>}
    </section>
    <p><small>读取时间 {data.asOf}。账号关联只表示流程身份绑定，不代表账号当前可登录。</small></p>
  </>
}
