import test from 'node:test'
import assert from 'node:assert/strict'
import { createConfirmationVault } from '../lib/workspace/confirmations.mjs'

/** 每次给不同的随机字节，句柄才可区分；返回 base64url 稳定的 16 字符。 */
function counterRandom() {
  let n = 0
  return () => Buffer.from(String(++n).padStart(8, '0'))
}

test('句柄一次性：取出换回后端凭据，再取即失效', () => {
  const vault = createConfirmationVault({ now: () => 1_000, random: counterRandom() })
  const handle = vault.stash({ sessionId: 's1', action: 'approve', objectId: 7, proposalId: 'cfm_1' })

  assert.match(handle, /^cfh_/)
  const taken = vault.take(handle, { sessionId: 's1', action: 'approve', objectId: 7 })
  assert.deepEqual(taken, { ok: true, proposalId: 'cfm_1' })

  // 第二次：句柄已经用过
  assert.deepEqual(vault.take(handle, { sessionId: 's1', action: 'approve', objectId: 7 }), {
    ok: false,
    reason: 'unknown',
  })
})

test('作用对象或动作对不上：拒绝且句柄同样作废，不给反复试探的机会', () => {
  const vault = createConfirmationVault({ now: () => 1_000, random: counterRandom() })
  const handle = vault.stash({ sessionId: 's1', action: 'approve', objectId: 7, proposalId: 'cfm_2' })

  assert.deepEqual(vault.take(handle, { sessionId: 's1', action: 'reject', objectId: 7 }), {
    ok: false,
    reason: 'mismatch',
  })
  assert.deepEqual(vault.take(handle, { sessionId: 's1', action: 'approve', objectId: 7 }), {
    ok: false,
    reason: 'unknown',
  })
})

test('过期时间取后端 expiresAt 与本仓 TTL 的更早者', () => {
  const clock = { at: 10_000 }
  const vault = createConfirmationVault({ now: () => clock.at, ttlMs: 5_000, random: counterRandom() })
  // 后端给得很晚：只到 TTL（15_000）
  const longLived = vault.stash({
    sessionId: 's1',
    action: 'approve',
    objectId: 1,
    proposalId: 'cfm_3',
    expiresAt: new Date(99_000).toISOString(),
  })
  // 后端给得很早：只到 12_000
  const shortLived = vault.stash({
    sessionId: 's1',
    action: 'approve',
    objectId: 2,
    proposalId: 'cfm_4',
    expiresAt: new Date(12_000).toISOString(),
  })

  clock.at = 12_500
  assert.deepEqual(vault.take(shortLived, { objectId: 2 }), { ok: false, reason: 'expired' })
  assert.deepEqual(vault.take(longLived, { objectId: 1 }), { ok: true, proposalId: 'cfm_3' })
})

test('过期条目在下一次操作时清掉，不无限堆积', () => {
  const clock = { at: 0 }
  const vault = createConfirmationVault({ now: () => clock.at, ttlMs: 100, random: counterRandom() })
  vault.stash({ sessionId: 's', action: 'approve', objectId: 1, proposalId: 'a' })
  vault.stash({ sessionId: 's', action: 'approve', objectId: 2, proposalId: 'b' })
  assert.equal(vault.size(), 2)

  clock.at = 101
  vault.stash({ sessionId: 's', action: 'approve', objectId: 3, proposalId: 'c' })
  assert.equal(vault.size(), 1)
})

test('空句柄按缺失处理，不消耗任何条目', () => {
  const vault = createConfirmationVault({ now: () => 0, random: counterRandom() })
  const handle = vault.stash({ sessionId: 's', action: 'approve', objectId: 1, proposalId: 'a' })
  assert.deepEqual(vault.take('', {}), { ok: false, reason: 'missing' })
  assert.deepEqual(vault.take(handle, { objectId: 1 }), { ok: true, proposalId: 'a' })
})
