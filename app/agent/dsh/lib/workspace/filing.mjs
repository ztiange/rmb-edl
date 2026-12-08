/**
 * 报销填报（`advanceFiling`）编辑器的契约与校验：host 侧的唯一权威。
 *
 * 为什么单独一个模块：选票、配对与明细是**整单替换**的写入，形状比普通表单复杂
 * （一行 = 消费 + 一组已选票据 + 金额），而客户端 bundler 不能与 host 共享运行时模块
 * （见 `scripts/build-client.mjs`）。所以形状归一化与拒绝都放在这里，客户端只负责渲染
 * 与本地预检；业务规则（票据须先选入本单、同一消费不得重复成行、票面勾稽等）仍由后端
 * 领域模型判定，host 不复述一遍——两处各判一次就可能给出不同结论。
 */
import { WorkspaceError } from './contract.mjs'

/** 报销填报的对象类型；后端详情里的 `objectType` 就是它。 */
export const ADVANCE_FILING = 'advanceFiling'

/** 十进制金额：最多两位小数，不带符号与千分位（与 forms.mjs 同一口径）。 */
const DECIMAL = /^\d+(\.\d{1,2})?$/

/** 单张报销单的明细行数与每行配对票据数的上限：防止把整张表塞进一次请求。 */
const MAX_LINES = 200
const MAX_INVOICES_PER_LINE = 50

/**
 * 这条会话绑定的任务办理的是不是报销填报。
 * @param {string|null|undefined} objectType
 * @returns {string} 对象类型
 */
export function requireFilingType(objectType) {
  if (objectType !== ADVANCE_FILING) {
    throw new WorkspaceError(
      409,
      'not-a-filing',
      `这条会话绑定的任务办理的是「${typeof objectType === 'string' && objectType !== '' ? objectType : '(空)'}」，` +
        '不是报销填报：不能用填报编辑器改它',
    )
  }
  return objectType
}

/**
 * 路径里的报销单 id。
 * @param {unknown} value
 * @returns {number} 正整数
 */
export function filingIdOf(value) {
  const id = positiveIdOf(value)
  if (id === null) {
    throw new WorkspaceError(400, 'bad-filing-id', `报销单 id 必须是正整数：${String(value)}`)
  }
  return id
}

/**
 * 路径里的票据 id。
 * @param {unknown} value
 * @returns {number} 正整数
 */
export function invoiceIdOf(value) {
  const id = positiveIdOf(value)
  if (id === null) {
    throw new WorkspaceError(400, 'bad-invoice-id', `票据 id 必须是正整数：${String(value)}`)
  }
  return id
}

/**
 * 清洗整单明细（`PUT /filings/<id>/lines` 的 `lines`）。
 *
 * 语义与后端一致：**整单替换**——没出现在这里的行会被删掉，没被任何行配对的已选票据
 * 仍留在本单（未配对）。所以 `lines` 必须是数组本身，缺省不能当成「空单」。
 * @param {unknown} raw
 * @returns {Array<{ entryId: number, pairedInvoiceIds: number[], reimburseAmount: string|null }>}
 */
export function cleanFilingLines(raw) {
  if (!Array.isArray(raw)) {
    throw new WorkspaceError(400, 'bad-lines', '明细必须是一个数组（整单替换；空单要显式传空数组）')
  }
  if (raw.length > MAX_LINES) {
    throw new WorkspaceError(400, 'bad-lines', `一张报销单最多 ${MAX_LINES} 行明细`)
  }
  return raw.map((item, index) => {
    const row = index + 1
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new WorkspaceError(400, 'bad-line', `第 ${row} 行不是对象`)
    }
    const source = /** @type {Record<string, unknown>} */ (item)
    const entryId = positiveIdOf(source.entryId)
    if (entryId === null) {
      throw new WorkspaceError(400, 'bad-line', `第 ${row} 行没有选消费明细（entryId 必须是正整数）`)
    }
    return {
      entryId,
      pairedInvoiceIds: invoiceIdsOf(source.pairedInvoiceIds, row),
      reimburseAmount: amountOf(source.reimburseAmount, row),
    }
  })
}

/**
 * 作废原因：必填且去空白。
 * @param {unknown} raw
 * @returns {string}
 */
export function cleanReason(raw) {
  const reason = typeof raw === 'string' ? raw.trim() : ''
  if (reason === '') throw new WorkspaceError(400, 'bad-reason', '作废要写原因')
  return reason
}

/**
 * 配对票据 id 列表：缺省按空处理（这一行先不配票）。
 * @param {unknown} raw
 * @param {number} row 行号（报错用）
 * @returns {number[]}
 */
function invoiceIdsOf(raw, row) {
  if (raw === null || raw === undefined) return []
  if (!Array.isArray(raw)) {
    throw new WorkspaceError(400, 'bad-line', `第 ${row} 行的配对票据必须是 id 数组`)
  }
  if (raw.length > MAX_INVOICES_PER_LINE) {
    throw new WorkspaceError(400, 'bad-line', `第 ${row} 行最多配对 ${MAX_INVOICES_PER_LINE} 张票据`)
  }
  return raw.map((value) => {
    const id = positiveIdOf(value)
    if (id === null) {
      throw new WorkspaceError(400, 'bad-line', `第 ${row} 行的配对票据 id 必须是正整数：${String(value)}`)
    }
    return id
  })
}

/**
 * 报销金额：留空 = 沿用消费金额（后端 `FilingLines` 的口径），给了就必须是十进制字符串。
 *
 * 用字符串而不是数字：后端 `LineRequest.reimburseAmount` 是 `BigDecimal`，助手通道的工具
 * 一直按十进制字符串传（见 index.js 的 `reimburseAmount: { type: 'string' }`），这样不会
 * 经过 JS 的浮点。
 * @param {unknown} raw
 * @param {number} row 行号（报错用）
 * @returns {string|null}
 */
function amountOf(raw, row) {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'string') {
    throw new WorkspaceError(400, 'bad-amount', `第 ${row} 行的报销金额要写成十进制字符串（留空则沿用消费金额）`)
  }
  const text = raw.trim()
  if (text === '') return null
  if (!DECIMAL.test(text) || Number(text) <= 0) {
    throw new WorkspaceError(400, 'bad-amount', `第 ${row} 行的报销金额要写成大于零的十进制数（最多两位小数）`)
  }
  return text
}

/**
 * 归一化一个正整数 id（数字或纯数字字符串）。
 * @param {unknown} value
 * @returns {number|null}
 */
function positiveIdOf(value) {
  const text =
    typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!/^\d{1,18}$/.test(text)) return null
  const id = Number(text)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}
