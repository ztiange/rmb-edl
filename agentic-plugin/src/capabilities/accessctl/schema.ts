import { integer, object, oneOf, rows, string, strings, type Infer } from '@agentic-ui/sdk/schema'
import registry from '../../../vendor/accessctl.ts'

export const capabilityId = 'rmb_accessctl'

const [infoParam, pageParam, sizeParam] = registry.role.list.params
const [codeParam] = registry.role.detail.params

export const roleFilter = object({
  [infoParam.name]: string()
    .describe(infoParam.description)
    .maxLength(120),
  [pageParam.name]: integer().describe(pageParam.description).min(0).default(0),
  [sizeParam.name]: integer().describe(sizeParam.description).min(1).max(100).default(20),
})

export const roleLookup = object({
  [codeParam.name]: string()
    .describe(codeParam.description)
    .maxLength(64)
    .required(),
})

export const roleSummary = object({
  code: string().required(),
  name: string().required(),
  status: oneOf('active', 'disabled').required(),
})

export const roleList = object({
  asOf: string().required(),
  page: integer().min(0).required(),
  size: integer().min(1).required(),
  total: integer().min(0).required(),
  items: rows(roleSummary, 0, 100),
})

export const grant = object({
  resourceCode: string().required(),
  resourceName: string().required(),
  actionCode: string().required(),
  actionName: string().required(),
  status: oneOf('active', 'disabled').required(),
})

export const roleDetail = object({
  asOf: string().required(),
  code: string().required(),
  name: string().required(),
  status: oneOf('active', 'disabled').required(),
  grants: rows(grant, 0, Number.MAX_SAFE_INTEGER),
  members: strings(string()).required(),
})

export type RoleSummary = Infer<typeof roleSummary>
export type RoleDetail = Infer<typeof roleDetail>
export type Grant = Infer<typeof grant>
