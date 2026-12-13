import { AccessError } from './errors.ts'

export type Me = {
  accountId: string
  employeeId: string | null
  scopes: string[]
}

// 仅从可信的单人实例配置取得令牌，禁止工具参数或表单指定账号。
export function credentialsFor(actorId: string) {
  const account = process.env.RMB_AGENT_ACCOUNT?.trim()
  const actor = process.env.RMB_DSH_ACTOR?.trim() || account
  const token = process.env.RMB_AGENT_TOKEN?.trim()
  if (!account)
    throw new AccessError('本实例未配置 RMB 业务账号，请检查服务端 RMB_AGENT_ACCOUNT。')
  if (actor !== actorId)
    throw new AccessError('DSH 操作者与本实例的绑定不符，请核对服务端 RMB_DSH_ACTOR 与宿主身份。尚未向 RMB 发起查询。')
  if (!token)
    throw new AccessError('本实例未配置助手令牌，请在服务端配置后重启 DSH。')
  return { account, token }
}

export function verifyAccount(account: string, me: Me) {
  if (me.accountId !== account)
    throw new AccessError('助手令牌与绑定账号不符，请核对服务端 RMB_AGENT_ACCOUNT。')
  if (!Array.isArray(me.scopes) || !me.scopes.includes('read'))
    throw new AccessError('助手令牌缺少基础读取权限。')
  return {
    account,
    employeeId: me.employeeId ?? null,
    canPropose: me.scopes.includes('propose'),
    canManage: me.scopes.includes('management.read'),
  }
}

export function verifyEmployeeIdentity<T extends { employeeId: string | null }>(identity: T) {
  if (!identity.employeeId)
    throw new AccessError('当前账号未关联员工身份，不能使用员工业务能力。')
  return { ...identity, employeeId: identity.employeeId }
}

export function verifyManagementIdentity<T extends { canManage: boolean }>(identity: T) {
  if (!identity.canManage)
    throw new AccessError('当前助手令牌缺少管理读取能力，请在助手接入页重新签发。')
  return identity
}
