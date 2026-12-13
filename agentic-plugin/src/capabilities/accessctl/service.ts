import { apiMessage } from '../../services/errors.ts'
import {
  grant,
  roleDetail,
  roleList,
  roleSummary,
  type RoleDetail as RoleDetailData,
  type RoleSummary as RoleSummaryData,
} from './schema.ts'

export function accessctlMessage(error: unknown) {
  return apiMessage(error, {
    missing: '找不到所查询的角色。',
    invalid: '角色筛选或分页参数无效，请调整后重新查询。',
  })
}

export function projectRoleSummary(raw: Record<string, unknown>): RoleSummaryData {
  const { code, name, status } = raw
  return roleSummary.parse({ code, name, status })
}

export function projectRoleList(source: {
  asOf: string
  page: number
  size: number
  total: number
  items: Record<string, unknown>[]
}) {
  return roleList.parse({ ...source, items: source.items.map(projectRoleSummary) })
}

export function projectRoleDetail(source: {
  asOf: string
  code: string
  name: string
  status: string
  grants: Record<string, unknown>[]
  members: unknown[]
}): RoleDetailData {
  const { asOf, code, name, status, grants: rawGrants, members } = source
  return roleDetail.parse({
    asOf,
    code,
    name,
    status,
    grants: rawGrants.map(item => grant.parse(item)),
    members,
  })
}
