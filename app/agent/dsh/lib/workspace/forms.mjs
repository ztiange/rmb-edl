/**
 * 按对象类型的可编辑表单：字段白名单的**唯一来源**。
 *
 * 为什么单独一个模块：白名单原先散在三处（保存 `materialOf`、导航预填、提案 `proposeDraft`），
 * 各写一遍就可能各漏一个字段；而客户端 bundler 只认 `src/client` 的 tsc 产物
 * （见 `scripts/build-client.mjs`），host 与 client 不能共享运行时模块。所以规格由 host 拥有、
 * 通过 `GET /forms` 交给客户端渲染：客户端不自己发明字段，host 也不接受白名单外的键。
 *
 * 登记原则：**只有后端真有写契约的对象类型才登记**。新增类型要先有后端端点，再加一条规格；
 * 没有规格的类型在界面上如实说明「没有可编辑表单」，不猜字段。
 */
import { WorkspaceError } from './contract.mjs'

/** 十进制金额：最多两位小数，不带符号与千分位。 */
const DECIMAL = /^\d+(\.\d{1,2})?$/
/** 日期：浏览器 date 控件的值，`yyyy-MM-dd`。 */
const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * @typedef {{
 *   key: string,
 *   label: string,
 *   kind: 'text' | 'decimal' | 'select' | 'date',
 *   required: boolean,
 *   maxLength?: number,
 *   placeholder?: string,
 *   options?: string,
 *   unit?: string,
 *   limitSource?: string,
 *   limitLabel?: string,
 * }} FormField
 * @typedef {{ label: string, source: string, note?: string }} FormStatic
 * @typedef {{ objectType: string, title: string, createLabel?: string, creatable: boolean, note?: string, fields: FormField[], statics: FormStatic[] }} FormSpec
 */

/** 备用金申请（UC-01-01）：后端 `MaterialRequest(purpose, costCenter, amount)` 是它唯一的写契约。 */
/** @type {FormSpec} */
const EXPENSE_APPLICATION = {
  objectType: 'expenseApplication',
  title: '备用金申请',
  createLabel: '新建备用金申请',
  creatable: true,
  note: '保存只落草稿；提交审批要在任务里按「提交审批」，由你本人确认。',
  fields: [
    { key: 'purpose', label: '公务事由', kind: 'text', required: true, maxLength: 120, placeholder: '例如：客户拜访差旅' },
    { key: 'costCenter', label: '费用归属', kind: 'select', required: true, options: 'costCenters', maxLength: 64 },
    { key: 'amount', label: '申请金额', kind: 'decimal', required: true, unit: 'CNY', limitSource: 'singleLimit', limitLabel: '单笔上限', placeholder: '例如：3500.00' },
  ],
  /** 只读展示项：来自申请前置事实（员工档案快照），表单不可改。 */
  statics: [{ label: '收款账户', source: 'receivingAccount', note: '来自员工档案，不可改' }],
}

/**
 * 收票（UC-16-01）：后端 `InvoiceRequest(invoiceNo, invoiceCode, issuedAt, faceAmount, faceCurrency,
 * buyerName, buyerTaxpayerNo)` 是它唯一的写契约。收票即验真，被拒后可按票面纠正再验。
 */
/** @type {FormSpec} */
const INVOICE = {
  objectType: 'invoice',
  title: '收票',
  creatable: false,
  note: '按「验真并收票」才落库；被拒会给出原因，纠正票面后可重验。',
  fields: [
    { key: 'invoiceNo', label: '发票号码', kind: 'text', required: true, maxLength: 32, placeholder: '发票右上角的号码' },
    { key: 'invoiceCode', label: '发票代码', kind: 'text', required: false, maxLength: 32, placeholder: '没有就留空' },
    { key: 'issuedAt', label: '开票日期', kind: 'date', required: true },
    { key: 'faceAmount', label: '票面金额', kind: 'decimal', required: true, unit: 'CNY', placeholder: '例如：120.00' },
    { key: 'buyerName', label: '购买方名称', kind: 'text', required: true, maxLength: 120, placeholder: '发票抬头' },
    { key: 'buyerTaxpayerNo', label: '购买方税号', kind: 'text', required: true, maxLength: 32 },
  ],
  statics: [{ label: '币种', source: 'invoiceCurrency', note: '本期只收人民币' }],
}

/**
 * 消费登记（UC-02-01）：后端 `EntryRequest(occurredAt, amount, scene, expenseType, paymentMethod)`；
 * 单据由任务决定（`filingId` 必填），所以这张表单不出现单据字段。
 */
/** @type {FormSpec} */
const EXPENSE_ENTRY = {
  objectType: 'expenseEntry',
  title: '登记消费',
  creatable: false,
  note: '按「登记消费」才落库；草稿报销单征召后不可改、不可作废。',
  fields: [
    { key: 'occurredAt', label: '发生日期', kind: 'date', required: true },
    { key: 'amount', label: '消费金额', kind: 'decimal', required: true, unit: 'CNY', placeholder: '例如：88.50' },
    { key: 'scene', label: '消费场景', kind: 'text', required: true, maxLength: 32, placeholder: '例如：差旅、餐饮' },
    { key: 'expenseType', label: '费用类型', kind: 'text', required: true, maxLength: 32, placeholder: '例如：travel / meal' },
    { key: 'paymentMethod', label: '支付方式', kind: 'text', required: true, maxLength: 32, placeholder: '例如：card / cash' },
  ],
  statics: [],
}

/** @type {Record<string, FormSpec>} */
const SPECS = { expenseApplication: EXPENSE_APPLICATION, invoice: INVOICE, expenseEntry: EXPENSE_ENTRY }

/**
 * 取某个对象类型的表单规格；没登记就是没有可编辑表单。
 * @param {string|null|undefined} objectType
 * @returns {FormSpec|null}
 */
export function formSpecOf(objectType) {
  const key = typeof objectType === 'string' ? objectType.trim() : ''
  return Object.prototype.hasOwnProperty.call(SPECS, key) ? SPECS[key] : null
}

/**
 * 取规格，没有就拒绝——所有写入口都走这里，模型与浏览器都不能替某个类型发明字段。
 * @param {string|null|undefined} objectType
 * @returns {FormSpec}
 */
export function requireFormSpec(objectType) {
  const spec = formSpecOf(objectType)
  if (spec === null) {
    throw new WorkspaceError(
      409,
      'no-editable-form',
      `对象类型「${typeof objectType === 'string' && objectType !== '' ? objectType : '(空)'}」没有可编辑表单：` +
        '工作台只对后端已有写契约的类型开放表单',
    )
  }
  return spec
}

/** 交给客户端渲染的规格清单（纯数据）。 */
export function formSpecs() {
  return Object.values(SPECS)
}

/** 能在工作台里新建的类型（左侧「新建」入口由此生成）。 */
export function creatableFormSpecs() {
  return formSpecs().filter((spec) => spec.creatable)
}

/**
 * 清洗「部分字段」（助手提案 / 导航预填）：只保留白名单里的键。
 * - 没给或空白 → 不出现（不改这一项）；
 * - 超长 → 截断到 `maxLength`（预填只是建议，不因为长度把人挡在门外）；
 * - 格式不合法（如金额不是十进制）→ 丢掉这一项。
 * @param {string|null|undefined} objectType
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
export function cleanFields(objectType, raw) {
  const spec = requireFormSpec(objectType)
  /** @type {Record<string, string>} */
  const clean = {}
  if (raw === null || typeof raw !== 'object') return clean
  const source = /** @type {Record<string, unknown>} */ (raw)
  for (const field of spec.fields) {
    const value = source[field.key]
    if (typeof value !== 'string') continue
    const text = value.trim()
    if (text === '') continue
    if (field.kind === 'decimal' && !DECIMAL.test(text)) continue
    if (field.kind === 'date' && !DATE.test(text)) continue
    clean[field.key] = field.maxLength === undefined ? text : text.slice(0, field.maxLength)
  }
  return clean
}

/**
 * 清洗「整份材料」（保存草稿 / 改稿 / 修订）：必填项缺一不可，格式不合法直接拒绝。
 * @param {string|null|undefined} objectType
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
export function cleanMaterial(objectType, raw) {
  const spec = requireFormSpec(objectType)
  const source = raw !== null && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {}
  /** @type {Record<string, string>} */
  const material = {}
  for (const field of spec.fields) {
    const value = source[field.key]
    const text = typeof value === 'string' ? value.trim() : ''
    if (text === '') {
      if (field.required) throw new WorkspaceError(400, 'bad-material', `${field.label}必填`)
      continue
    }
    if (field.kind === 'decimal' && !DECIMAL.test(text)) {
      throw new WorkspaceError(400, 'bad-material', `${field.label}是十进制数（最多两位小数）`)
    }
    if (field.kind === 'date' && !DATE.test(text)) {
      throw new WorkspaceError(400, 'bad-material', `${field.label}要写成 yyyy-MM-dd`)
    }
    material[field.key] = text
  }
  return material
}
