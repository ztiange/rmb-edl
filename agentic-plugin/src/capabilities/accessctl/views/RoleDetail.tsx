import type { Infer } from '@agentic-ui/sdk/client'
import type { roleDetail } from '../schema.ts'

type RoleDetailData = Infer<typeof roleDetail>

export function RoleDetail({ data }: { data: RoleDetailData }) {
  return <>
    <dl className="fact-grid">
      <div className="fact"><dt>角色码</dt><dd>{data.code}</dd></div>
      <div className="fact"><dt>角色名称</dt><dd>{data.name}</dd></div>
      <div className="fact"><dt>角色状态</dt><dd>{data.status === 'active' ? '启用' : '停用'}</dd></div>
      <div className="fact"><dt>成员账号数</dt><dd>{data.members.length}</dd></div>
    </dl>
    <section>
      <strong>授权项</strong>
      {data.grants.length === 0
        ? <p>该角色没有授权项。</p>
        : <table className="fact-table">
            <thead><tr><th>资源</th><th>动作</th><th>授权状态</th></tr></thead>
            <tbody>{data.grants.map(item => <tr key={`${item.resourceCode}.${item.actionCode}`}>
              <td>{item.resourceName}<br/><small>{item.resourceCode}</small></td>
              <td>{item.actionName}<br/><small>{item.actionCode}</small></td>
              <td><span className={`badge${item.status === 'disabled' ? ' muted' : ''}`}>
                {item.status === 'active' ? '启用' : '停用'}
              </span></td>
            </tr>)}</tbody>
          </table>}
    </section>
    <section>
      <strong>成员账号</strong>
      {data.members.length === 0
        ? <p>暂无成员。</p>
        : <p>{data.members.join('、')}</p>}
    </section>
    <p><small>
      读取时间 {data.asOf}。角色、授权项和成员是配置事实，不能单独证明任一账号当前具备有效权限。
    </small></p>
  </>
}
