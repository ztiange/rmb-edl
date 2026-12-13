import { boolean, integer, nullable, object, oneOf, rows, string, type Infer } from '@agentic-ui/sdk/schema'
import registry from '../../../vendor/organization.ts'

export const capabilityId = 'rmb_organization'
export const empty = object({})

const [employeeIdParam, nameParam, statusParam, pageParam, sizeParam] = registry.employee.list.params
const [detailEmployeeIdParam] = registry.employee.detail.params

export const employeeFilter = object({
  [employeeIdParam.name]: string()
    .describe(employeeIdParam.description)
    .maxLength(64),
  [nameParam.name]: string()
    .describe(nameParam.description)
    .maxLength(120),
  [statusParam.name]: oneOf('onjob', 'resigned').describe(statusParam.description),
  [pageParam.name]: integer().describe(pageParam.description).min(0).default(0),
  [sizeParam.name]: integer().describe(sizeParam.description).min(1).max(100).default(20),
})

export const employeeLookup = object({
  [detailEmployeeIdParam.name]: string()
    .describe(detailEmployeeIdParam.description)
    .maxLength(64)
    .required(),
})

export const employeeSummary = object({
  employeeId: string().required(),
  name: string().required(),
  status: oneOf('onjob', 'resigned').required(),
  accountBound: boolean().required(),
})

export const employeeList = object({
  asOf: string().required(),
  page: integer().min(0).required(),
  size: integer().min(1).required(),
  total: integer().min(0).required(),
  items: rows(employeeSummary, 0, 100),
})

export const costCenter = object({
  code: string().required(),
  name: string().required(),
})

export const employeeDetail = object({
  asOf: string().required(),
  employeeId: string().required(),
  name: string().required(),
  status: oneOf('onjob', 'resigned').required(),
  accountBound: boolean().required(),
  costCenters: rows(costCenter, 0, Number.MAX_SAFE_INTEGER),
})

export const duty = object({
  code: string().required(),
  label: string().required(),
  assigneeEmployeeId: nullable(string()),
  assigneeName: nullable(string()),
  assignedAt: nullable(string()),
})

export const dutyList = object({
  asOf: string().required(),
  total: integer().min(0).required(),
  items: rows(duty, 0, Number.MAX_SAFE_INTEGER),
})

export type EmployeeSummary = Infer<typeof employeeSummary>
export type EmployeeDetail = Infer<typeof employeeDetail>
export type Duty = Infer<typeof duty>
