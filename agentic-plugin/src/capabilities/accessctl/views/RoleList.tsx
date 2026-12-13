import type { Infer } from '@agentic-ui/sdk/client'
import type { roleList } from '../schema.ts'

type RoleListData = Infer<typeof roleList>

export function RoleList({ data }: { data: RoleListData }) {
  return <>
    {data.items.length === 0
      ? <div className="empty">没有符合当前筛选条件的角色。</div>
      : <table className="fact-table">
          <thead><tr><th>角色码</th><th>名称</th><th>状态</th></tr></thead>
          <tbody>{data.items.map(role => <tr key={role.code}>
            <td>{role.code}</td>
            <td><strong>{role.name}</strong></td>
            <td><span className={`badge${role.status === 'disabled' ? ' muted' : ''}`}>
              {role.status === 'active' ? '启用' : '停用'}
            </span></td>
          </tr>)}</tbody>
        </table>}
    <p className="meta"><small>
      第 {data.page + 1} 页，共 {data.total} 个角色，本页 {data.items.length} 个。
      角色码命中多个时请指定完整角色码再打开详情。
    </small></p>
  </>
}
