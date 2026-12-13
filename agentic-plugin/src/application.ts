import { defineApplication } from '@agentic-ui/sdk'
import { createAccessctlCapability } from './capabilities/accessctl/capability.ts'
import { createAdvanceCapability } from './capabilities/advance/capability.ts'
import { createOrganizationCapability } from './capabilities/organization/capability.ts'
import { createQueryCapability } from './capabilities/query/capability.ts'

export default function createApplication() {
  return defineApplication({
    id: 'rmb_edl',
    name: '报销与资金管理',
    description: '查询备用金、员工、流程职责和授权角色，支持组合式事实查询；员工可在备用金表单中核对并保存草稿。',
    capabilities: [
      createAdvanceCapability(),
      createOrganizationCapability(),
      createAccessctlCapability(),
      createQueryCapability(),
    ],
  })
}
