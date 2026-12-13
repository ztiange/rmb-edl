import { defineCapability, defineTool } from '@agentic-ui/sdk'
import type { Infer } from '@agentic-ui/sdk/schema'
import registry from '../../../vendor/advance.ts'
import { registeredSurface } from '../../adapters/surfaces.ts'
import { save } from './actions.ts'
import { create, detail, list } from './resolvers.ts'
import { capabilityId, application, applications, options, fields, names } from './schema.ts'

export function createAdvanceCapability() {
  // 纯查询和打开界面的工具必须引用同一个 Resolver 实例。
  const listTools = { resolver: list, toAgent: (data: Infer<typeof applications>) => data }
  const detailTools = { resolver: detail, toAgent: (data: Infer<typeof application>) => data }
  return defineCapability({
    id: capabilityId,
    tools: [
      defineTool({ ...listTools, id: 'rmb_applications', description: '分页查询我的备用金申请，仅返回文字。' }),
      defineTool({ ...detailTools, id: 'rmb_application', description: '按申请编号查询我的备用金申请，仅返回文字。' }),
      defineTool({
        ...listTools, id: registry.list.tool, description: registry.list.description,
        surface: registeredSurface(registry.list, applications),
      }),
      defineTool({
        ...detailTools, id: registry.detail.tool, description: registry.detail.description,
        surface: registeredSurface(registry.detail, application),
      }),
      defineTool({
        id: registry.create.tool, description: registry.create.description, resolver: create,
        toAgent: ({ costCenters, singleLimit, canSave }) => ({ costCenters, singleLimit, canSave }),
        surface: {
          ...registeredSurface(registry.create, options),
          fields, agentFields: names, actions: [save],
        },
      }),
    ],
  })
}
