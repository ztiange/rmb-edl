import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  verifyAccount,
  verifyEmployeeIdentity,
  verifyManagementIdentity,
} from '../src/services/identity.ts'

test('账号身份不要求员工身份，管理读取与员工能力分别复核', () => {
  const manager = verifyAccount('manager', {
    accountId: 'manager',
    employeeId: null,
    scopes: ['read', 'management.read'],
  })
  assert.equal(manager.employeeId, null)
  assert.equal(manager.canManage, true)
  assert.equal(manager.canPropose, false)
  assert.equal(verifyManagementIdentity(manager), manager)
  assert.throws(() => verifyEmployeeIdentity(manager), /未关联员工/)
})

test('普通员工令牌没有管理读取，管理令牌也不由账号名特判', () => {
  const employee = verifyAccount('E1001', {
    accountId: 'E1001',
    employeeId: 'E1001',
    scopes: ['read', 'propose'],
  })
  assert.equal(verifyEmployeeIdentity(employee).employeeId, 'E1001')
  assert.throws(() => verifyManagementIdentity(employee), /管理读取/)
})

test('账号不符与缺少基础读取均拒绝', () => {
  assert.throws(() => verifyAccount('manager', {
    accountId: 'other',
    employeeId: null,
    scopes: ['read'],
  }), /账号不符/)
  assert.throws(() => verifyAccount('manager', {
    accountId: 'manager',
    employeeId: null,
    scopes: ['management.read'],
  }), /读取权限/)
})
