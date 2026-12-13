import { randomUUID } from 'node:crypto'
import { createAgentClient } from '../../vendor/api.mjs'
import {
  credentialsFor,
  verifyAccount,
  verifyEmployeeIdentity,
  verifyManagementIdentity,
} from './identity.ts'

export async function connectAccount(actorId: string) {
  const { account, token } = credentialsFor(actorId)
  const api = createAgentClient({ token })
  const identity = verifyAccount(account, await api.me(randomUUID()))
  return { api, ...identity }
}

// 模块加载和 SDK 构建时不取令牌。每次读取或执行动作时复核当前身份。
export async function connectEmployee(actorId: string) {
  return verifyEmployeeIdentity(await connectAccount(actorId))
}

export async function connectManagement(actorId: string) {
  return verifyManagementIdentity(await connectAccount(actorId))
}

export type AccountConnection = Awaited<ReturnType<typeof connectAccount>>
export type EmployeeConnection = Awaited<ReturnType<typeof connectEmployee>>
export type ManagementConnection = Awaited<ReturnType<typeof connectManagement>>
