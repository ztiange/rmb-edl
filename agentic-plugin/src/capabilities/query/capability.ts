import { defineCapability, defineTool } from '@agentic-ui/sdk'
import { describe, query } from './resolvers.ts'
import { capabilityId } from './schema.ts'

export function createQueryCapability() {
  return defineCapability({
    id: capabilityId,
    tools: [
      defineTool({
        resolver: describe,
        toAgent: data => data,
        id: 'rmb_describe',
        description: '查看可查询的业务概念、字段、关系与口径；组合式提问前先查目录。仅返回文字。',
      }),
      defineTool({
        resolver: query,
        toAgent: data => data,
        id: 'rmb_query',
        description: '执行只读 GraphQL 查询，回答员工/角色/授权项/职责的组合式事实问题。仅返回文字，不写业务。',
      }),
    ],
  })
}
