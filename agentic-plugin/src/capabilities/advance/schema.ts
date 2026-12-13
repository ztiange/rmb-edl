import { textForm } from '../../adapters/forms.ts'
import { object, integer, string, nullable, rows, boolean, type Infer } from '@agentic-ui/sdk/schema'
import registry from '../../../vendor/advance.ts'

export const capabilityId = 'rmb_advance'
export const saveId = 'rmb_create_advance_draft'
export const empty = object({})
const [page, size] = registry.list.params
const [applicationId] = registry.detail.params
export const paging = object({
  [page.name]: integer().describe(page.description).min(0).default(0),
  [size.name]: integer().describe(size.description).min(1).max(200).default(20),
})
export const lookup = object({
  [applicationId.name]: integer().describe(applicationId.description).min(1).required(),
})
export const application = object({
  id: integer().min(1).required(), purpose: nullable(string()), costCenterName: nullable(string()),
  status: string().required(), amount: nullable(string()), currency: nullable(string()),
})
export const applications = object({
  page: integer().min(0).required(), hasMore: boolean().required(), items: rows(application, 0, 200),
})
export const options = object({
  employeeName: string().required(), accountSuffix: nullable(string()), singleLimit: nullable(string()),
  costCenters: rows(object({ code: string().required(), name: string().required() }), 0, Number.MAX_SAFE_INTEGER),
  canSave: boolean().required(),
})
export type Options = Infer<typeof options>
export type RecordData = Infer<typeof application>
export type FieldName = typeof registry.fields[number]['key']
export const { fields, names } = textForm(registry.fields)
