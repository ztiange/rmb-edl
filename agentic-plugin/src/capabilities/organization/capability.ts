import { defineCapability, defineTool } from '@agentic-ui/sdk'
import type { Infer } from '@agentic-ui/sdk/schema'
import registry from '../../../vendor/organization.ts'
import { registeredSurface } from '../../adapters/surfaces.ts'
import { detail, duties, list } from './resolvers.ts'
import { capabilityId, dutyList, employeeDetail, employeeList } from './schema.ts'

export function createOrganizationCapability() {
  const employeeListTools = {
    resolver: list,
    toAgent: (data: Infer<typeof employeeList>) => data,
  }
  const employeeDetailTools = {
    resolver: detail,
    toAgent: (data: Infer<typeof employeeDetail>) => data,
  }
  const dutyListTools = {
    resolver: duties,
    toAgent: (data: Infer<typeof dutyList>) => data,
  }

  return defineCapability({
    id: capabilityId,
    tools: [
      defineTool({
        ...employeeListTools,
        id: 'rmb_employees',
        description: '分页查询员工摘要，可按工号、姓名和在职状态筛选，仅返回文字。',
      }),
      defineTool({
        ...employeeDetailTools,
        id: 'rmb_employee',
        description: '按完整工号查询一名员工的只读档案，仅返回文字。',
      }),
      defineTool({
        ...dutyListTools,
        id: 'rmb_duties',
        description: '查询财务审批和出纳职责的当前指定结果，仅返回文字。',
      }),
      defineTool({
        ...employeeListTools,
        id: registry.employee.list.tool,
        description: registry.employee.list.description,
        surface: registeredSurface(registry.employee.list, employeeList),
      }),
      defineTool({
        ...employeeDetailTools,
        id: registry.employee.detail.tool,
        description: registry.employee.detail.description,
        surface: registeredSurface(registry.employee.detail, employeeDetail),
      }),
      defineTool({
        ...dutyListTools,
        id: registry.duty.list.tool,
        description: registry.duty.list.description,
        surface: registeredSurface(registry.duty.list, dutyList),
      }),
    ],
  })
}
