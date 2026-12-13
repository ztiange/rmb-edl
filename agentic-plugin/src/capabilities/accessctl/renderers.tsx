import { defineRenderer } from '@agentic-ui/sdk/client'
import registry from '../../../vendor/accessctl.ts'
import { BusinessPanel } from '../../components/BusinessPanel.tsx'
import { roleDetail, roleList } from './schema.ts'
import { RoleDetail } from './views/RoleDetail.tsx'
import { RoleList } from './views/RoleList.tsx'

export const accessctlRenderers = [
  defineRenderer({
    id: registry.role.list.id,
    schema: roleList,
    examples: [{
      surfaceId: registry.role.list.id,
      queryTool: 'rmb_roles',
      say: '打开访问控制角色列表',
      args: {},
    }],
    component: ({ data }) => <BusinessPanel section="访问控制" className="rmb-accessctl"
      title={registry.role.list.title}>
      <RoleList data={data}/>
    </BusinessPanel>,
  }),
  defineRenderer({
    id: registry.role.detail.id,
    schema: roleDetail,
    examples: [{
      surfaceId: registry.role.detail.id,
      queryTool: 'rmb_role',
      say: '打开 permission-admin 角色详情',
      args: { code: 'permission-admin' },
    }],
    component: ({ data }) => <BusinessPanel section="访问控制" className="rmb-accessctl"
      title={registry.role.detail.title}>
      <RoleDetail data={data}/>
    </BusinessPanel>,
  }),
]
