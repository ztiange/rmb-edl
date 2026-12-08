/**
 * 待确认凭据仓：后端生成的 proposalId 只留在 Host 内存，浏览器／模型只拿一次性句柄。
 *
 * 为什么必须这样：proposalId 就是后端的确认能力。把它随摘要返回给浏览器或模型，
 * 等于把「确认」变成任何持有令牌的一方都能自行完成的动作；本仓只暴露不具授权含义的
 * 句柄，重试时由 Host 取出真正的 proposalId 注入助手通道。
 *
 * 句柄一次有效：取出即删除，不区分动作／对象是否对得上——对不上也不能留着再试，
 * 避免拿一个句柄反复试探别的对象。过期时间取后端给的 expiresAt，并且不超过本仓的 TTL。
 */
import { randomBytes } from 'node:crypto'

const HANDLE_PREFIX = 'cfh_'
const HANDLE_BYTES = 12

/**
 * @typedef {{ ok: true, proposalId: string } | { ok: false, reason: 'missing'|'unknown'|'expired'|'mismatch' }} TakeResult
 */

/**
 * @param {{ now?: () => number, ttlMs?: number, random?: (size: number) => Buffer }} [options]
 * @returns {{
 *   stash: (input: { sessionId: string, action: string, objectId?: number, proposalId: string, expiresAt?: string }) => string,
 *   take: (handle: string, expect?: { sessionId?: string, action?: string, objectId?: number }) => TakeResult,
 *   size: () => number,
 * }}
 */
export function createConfirmationVault({ now = () => Date.now(), ttlMs = 120_000, random = randomBytes } = {}) {
  /** @type {Map<string, { proposalId: string, sessionId: string, action: string, objectId: number|undefined, expiresAt: number }>} */
  const entries = new Map()

  function purge() {
    const at = now()
    for (const [handle, entry] of entries) {
      if (entry.expiresAt <= at) entries.delete(handle)
    }
  }

  function stash({ sessionId, action, objectId, proposalId, expiresAt }) {
    purge()
    const handle = HANDLE_PREFIX + random(HANDLE_BYTES).toString('base64url')
    const stated = Date.parse(String(expiresAt ?? ''))
    const expiry = Number.isFinite(stated) ? Math.min(stated, now() + ttlMs) : now() + ttlMs
    entries.set(handle, { proposalId, sessionId, action, objectId, expiresAt: expiry })
    return handle
  }

  /**
   * @param {string} handle
   * @param {{ sessionId?: string, action?: string, objectId?: number }} [expect]
   * @returns {TakeResult}
   */
  function take(handle, expect = {}) {
    const id = typeof handle === 'string' ? handle.trim() : ''
    if (id === '') return { ok: false, reason: 'missing' }
    const entry = entries.get(id)
    if (entry === undefined) return { ok: false, reason: 'unknown' }
    // 取出即作废：即使这次动作／对象对不上，也不让同一个句柄继续被试探
    entries.delete(id)
    if (entry.expiresAt <= now()) return { ok: false, reason: 'expired' }
    if (
      (expect.sessionId !== undefined && entry.sessionId !== expect.sessionId) ||
      (expect.action !== undefined && entry.action !== expect.action) ||
      (expect.objectId !== undefined && entry.objectId !== expect.objectId)
    ) {
      return { ok: false, reason: 'mismatch' }
    }
    return { ok: true, proposalId: entry.proposalId }
  }

  return { stash, take, size: () => entries.size }
}
