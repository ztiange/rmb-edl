import { createHash, randomUUID } from 'node:crypto'
import type { EmployeeConnection } from '../../services/api.ts'
import { AccessError, apiMessage } from '../../services/errors.ts'
import { application, options, names, saveId, type RecordData } from './schema.ts'

export function advanceMessage(error: unknown) {
  return apiMessage(error, {
    missing: '找不到这笔备用金申请。',
    invalid: '业务校验未通过，请核对申请资料及费用归属。',
  })
}

export function project(item: RecordData) {
  const { id, purpose, costCenterName, status, amount, currency } = item
  return application.parse({ id, purpose, costCenterName, status, amount, currency })
}

export async function prepare({ api, account, employeeId, canPropose: canSave }: EmployeeConnection) {
  const source = await api.options(randomUUID())
  if (source.employeeId !== employeeId) throw new AccessError('员工身份已变化，请重新登录。')
  const { employeeName, receivingAccountNo, singleLimit, costCenters } = source
  const data = options.parse({
    employeeName, singleLimit, costCenters, canSave,
    accountSuffix: receivingAccountNo ? '•••• ' + receivingAccountNo.slice(-4) : null,
  })
  // 创建前只有表单依据的快照，不能拿每次查询都变化的 asOf 当作业务版本。
  const targetRef = JSON.stringify([api.base, account, employeeId, 'application.new'])
  const revision = createHash('sha256').update(JSON.stringify([data, receivingAccountNo, source.receivingAccountName])).digest('hex')
  return { data, binding: { targetRef, revision, offers: canSave ? [{ actionId: saveId, writable: names }] : [] } }
}
