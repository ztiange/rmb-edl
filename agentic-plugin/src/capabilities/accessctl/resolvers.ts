import { randomUUID } from 'node:crypto'
import type { Infer } from '@agentic-ui/sdk/schema'
import type { ReadContext } from '@agentic-ui/sdk'
import { connectManagement, type ManagementConnection } from '../../services/api.ts'
import { AccessError } from '../../services/errors.ts'
import { roleDetail, roleFilter, roleList, roleLookup } from './schema.ts'
import { accessctlMessage, projectRoleDetail, projectRoleList } from './service.ts'

async function read<T>(actor: string, load: (connection: ManagementConnection) => Promise<T>) {
  try {
    return await load(await connectManagement(actor))
  } catch (error) {
    throw new Error(accessctlMessage(error))
  }
}

export const list = {
  input: roleFilter,
  output: roleList,
  resolve: (args: Infer<typeof roleFilter>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => ({
    data: projectRoleList(await api.roles(args, randomUUID())),
  })),
}

export const detail = {
  input: roleLookup,
  output: roleDetail,
  resolve: ({ code }: Infer<typeof roleLookup>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => {
    const source = await api.role(code, randomUUID())
    const data = projectRoleDetail({ ...source.role, asOf: source.asOf })
    if (data.code !== code)
      throw new AccessError('角色码与请求不符，拒绝展示。')
    return { data }
  }),
}
