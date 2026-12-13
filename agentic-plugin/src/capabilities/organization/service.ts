import { apiMessage } from '../../services/errors.ts'
import {
  duty,
  employeeDetail,
  employeeList,
  employeeSummary,
  type EmployeeDetail as EmployeeDetailData,
  type EmployeeSummary as EmployeeSummaryData,
} from './schema.ts'

export function organizationMessage(error: unknown) {
  return apiMessage(error, {
    missing: '找不到所查询的员工或职责事实。',
    invalid: '筛选或分页参数无效，请调整后重新查询。',
  })
}

export function projectEmployeeSummary(raw: Record<string, unknown>): EmployeeSummaryData {
  const { employeeId, name, status, accountBound } = raw
  return employeeSummary.parse({ employeeId, name, status, accountBound })
}

export function projectEmployeeList(source: {
  asOf: string
  page: number
  size: number
  total: number
  items: Record<string, unknown>[]
}) {
  return employeeList.parse({ ...source, items: source.items.map(projectEmployeeSummary) })
}

export function projectEmployeeDetail(raw: {
  asOf: string
  employeeId: string
  name: string
  status: string
  accountBound: boolean
  costCenters: Record<string, unknown>[]
}): EmployeeDetailData {
  const { asOf, employeeId, name, status, accountBound, costCenters } = raw
  return employeeDetail.parse({ asOf, employeeId, name, status, accountBound, costCenters })
}

export function projectDutyList(source: {
  asOf: string
  total: number
  items: Record<string, unknown>[]
}) {
  return {
    ...source,
    items: source.items.map(item => duty.parse(item)),
  }
}
