import { randomUUID } from 'node:crypto'
import type { ReadContext } from '@agentic-ui/sdk'
import { connectAccount } from '../../services/api.ts'
import { apiMessage } from '../../services/errors.ts'
import { AgentApiError } from '../../../vendor/api.mjs'
import { describeConcept } from './catalog.ts'
import { describeInput, describeOutput, queryInput, queryOutput, type DescribeArgs, type QueryArgs } from './schema.ts'

// 泛化查询只读：describe 不发业务请求；query 经 GraphQL 端点，授权由后端裁决。
export const describe = {
  input: describeInput,
  output: describeOutput,
  resolve: ({ concept }: DescribeArgs, _ctx: ReadContext) =>
    Promise.resolve({ data: describeOutput.parse({ text: describeConcept(concept) }) }),
}

export const query = {
  input: queryInput,
  output: queryOutput,
  resolve: async ({ query: document }: QueryArgs, ctx: ReadContext) => {
    try {
      const { api } = await connectAccount(ctx.actorId)
      const data = await api.graphql(document, undefined, randomUUID())
      return { data: queryOutput.parse({ data: JSON.stringify(data) }) }
    } catch (error) {
      // GraphQL 业务拒绝（HTTP 200 + errors）已由客户端映射为稳定错误码，原文可进入工具结果。
      if (error instanceof AgentApiError && error.status === 200)
        throw new Error(error.message)
      throw new Error(apiMessage(error, {
        missing: '找不到所查询的事实。',
        invalid: '查询文档或参数无效，请先用 rmb_describe 核对可查询字段。',
      }))
    }
  },
}
