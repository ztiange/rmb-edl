import { object, string, type Infer } from '@agentic-ui/sdk/schema'

export const capabilityId = 'rmb_query'

export const describeInput = object({
  concept: string()
    .describe('要查看的业务概念名（Employee / Role / Grant / Duty）；留空返回概念清单。')
    .maxLength(40),
})

export const queryInput = object({
  query: string()
    .describe('只读 GraphQL 查询文档。先用 rmb_describe 查看可查询类型、字段与关系。')
    .maxLength(4000)
    .required(),
})

export const describeOutput = object({
  text: string().required(),
})

export const queryOutput = object({
  data: string().required(),
})

export type DescribeArgs = Infer<typeof describeInput>
export type QueryArgs = Infer<typeof queryInput>
