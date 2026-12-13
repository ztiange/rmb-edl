import { randomUUID } from 'node:crypto'
import type { Infer } from '@agentic-ui/sdk/schema'
import type { ReadContext } from '@agentic-ui/sdk'
import { connectManagement, type ManagementConnection } from '../../services/api.ts'
import { AccessError } from '../../services/errors.ts'
import {
  dutyList,
  empty,
  employeeDetail,
  employeeFilter,
  employeeList,
  employeeLookup,
} from './schema.ts'
import {
  organizationMessage,
  projectDutyList,
  projectEmployeeDetail,
  projectEmployeeList,
} from './service.ts'

async function read<T>(actor: string, load: (connection: ManagementConnection) => Promise<T>) {
  try {
    return await load(await connectManagement(actor))
  } catch (error) {
    throw new Error(organizationMessage(error))
  }
}

export const list = {
  input: employeeFilter,
  output: employeeList,
  resolve: (args: Infer<typeof employeeFilter>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => ({
    data: projectEmployeeList(await api.employees(args, randomUUID())),
  })),
}

export const detail = {
  input: employeeLookup,
  output: employeeDetail,
  resolve: ({ employeeId }: Infer<typeof employeeLookup>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => {
    const source = await api.employee(employeeId, randomUUID())
    const data = projectEmployeeDetail({ ...source.employee, asOf: source.asOf })
    if (data.employeeId !== employeeId)
      throw new AccessError('员工工号与请求不符，拒绝展示。')
    return { data }
  }),
}

export const duties = {
  input: empty,
  output: dutyList,
  resolve: (_args: Record<string, never>, ctx: ReadContext) => read(ctx.actorId, async ({ api }) => ({
    data: projectDutyList(await api.duties(randomUUID())),
  })),
}
