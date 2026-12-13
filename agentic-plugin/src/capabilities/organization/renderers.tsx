import { defineRenderer } from '@agentic-ui/sdk/client'
import registry from '../../../vendor/organization.ts'
import { BusinessPanel } from '../../components/BusinessPanel.tsx'
import { dutyList, employeeDetail, employeeList } from './schema.ts'
import { DutyList } from './views/DutyList.tsx'
import { EmployeeDetail } from './views/EmployeeDetail.tsx'
import { EmployeeList } from './views/EmployeeList.tsx'

export const organizationRenderers = [
  defineRenderer({
    id: registry.employee.list.id,
    schema: employeeList,
    examples: [{
      surfaceId: registry.employee.list.id,
      queryTool: 'rmb_employees',
      say: '打开姓张的在职员工列表',
      args: { name: '张', status: 'onjob' },
    }],
    component: ({ data }) => <BusinessPanel section="组织管理" className="rmb-organization"
      title={registry.employee.list.title}>
      <EmployeeList data={data}/>
    </BusinessPanel>,
  }),
  defineRenderer({
    id: registry.employee.detail.id,
    schema: employeeDetail,
    examples: [{
      surfaceId: registry.employee.detail.id,
      queryTool: 'rmb_employee',
      say: '打开工号 E1001 的员工详情',
      args: { employeeId: 'E1001' },
    }],
    component: ({ data }) => <BusinessPanel section="组织管理" className="rmb-organization"
      title={registry.employee.detail.title}>
      <EmployeeDetail data={data}/>
    </BusinessPanel>,
  }),
  defineRenderer({
    id: registry.duty.list.id,
    schema: dutyList,
    examples: [{
      surfaceId: registry.duty.list.id,
      queryTool: 'rmb_duties',
      say: '打开流程职责列表',
      args: {},
    }],
    component: ({ data }) => <BusinessPanel section="组织管理" className="rmb-organization"
      title={registry.duty.list.title}>
      <DutyList data={data}/>
    </BusinessPanel>,
  }),
]
