import { randomUUID } from 'node:crypto'
import type { Fields, ReadContext } from '@agentic-ui/sdk'
import type { Infer } from '@agentic-ui/sdk/schema'
import { connectEmployee, type EmployeeConnection } from '../../services/api.ts'
import { application, applications, options, empty, paging, lookup } from './schema.ts'
import { advanceMessage, prepare, project } from './service.ts'

async function read<T>(actor: string, load: (connection: EmployeeConnection) => Promise<T>) {
  try { return await load(await connectEmployee(actor)) }
  catch (error) { throw new Error(advanceMessage(error)) }
}

export const list = {
  input: paging, output: applications,
  resolve: (args: Infer<typeof paging>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => {
    const { page, hasMore, items } = await api.applications(args, randomUUID())
    return { data: applications.parse({ page, hasMore, items: items.map(project) }) }
  }),
}
export const detail = {
  input: lookup, output: application,
  resolve: ({ applicationId }: Infer<typeof lookup>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => {
    const data = project((await api.application(applicationId, randomUUID())).application)
    if (data.id !== applicationId) throw Error('申请编号不匹配')
    return { data }
  }),
}
export const create = {
  input: empty, output: options,
  resolve: (_: Fields, ctx: ReadContext) => {
    if (ctx.entryRef) throw Error('请在普通交互视图中新建申请，不能替换在办任务。')
    return read(ctx.actorId, prepare)
  },
}
