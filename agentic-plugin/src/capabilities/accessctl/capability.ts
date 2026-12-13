import { defineCapability, defineTool } from '@agentic-ui/sdk'
import type { Infer } from '@agentic-ui/sdk/schema'
import registry from '../../../vendor/accessctl.ts'
import { registeredSurface } from '../../adapters/surfaces.ts'
import { detail, list } from './resolvers.ts'
import { capabilityId, roleDetail, roleList } from './schema.ts'

export function createAccessctlCapability() {
  const roleListTools = {
    resolver: list,
    toAgent: (data: Infer<typeof roleList>) => data,
  }
  const roleDetailTools = {
    resolver: detail,
    toAgent: (data: Infer<typeof roleDetail>) => ({
      asOf: data.asOf,
      code: data.code,
      name: data.name,
      status: data.status,
      grantCount: data.grants.length,
      memberCount: data.members.length,
    }),
  }

  return defineCapability({
    id: capabilityId,
    tools: [
      defineTool({
        ...roleListTools,
        id: 'rmb_roles',
        description: '分页查询授权角色摘要，可按角色码或名称筛选，仅返回文字。',
      }),
      defineTool({
        ...roleDetailTools,
        id: 'rmb_role',
        description: '按角色码查询角色、授权项和成员总数摘要，仅返回文字。',
      }),
      defineTool({
        ...roleListTools,
        id: registry.role.list.tool,
        description: registry.role.list.description,
        surface: registeredSurface(registry.role.list, roleList),
      }),
      defineTool({
        ...roleDetailTools,
        id: registry.role.detail.tool,
        description: registry.role.detail.description,
        surface: registeredSurface(registry.role.detail, roleDetail),
      }),
    ],
  })
}
