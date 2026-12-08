/**
 * 流水匹配（UC-13-02）与结清/退款落锤的契约与校验：host 侧的唯一权威。
 *
 * 为什么单独一个模块：匹配一次写的是一个**流水组**（`statementIds` 数组），并且允许
 * 「同方向流入 − 反方向流出」的净额组合，形状与普通表单不同；客户端 bundler 不能与 host
 * 共享运行时模块，所以数组形状的归一化与拒绝放在这里。**净额是否等于安排金额、流水是否
 * 可用、组内是否冲突，全部由后端领域模型判定**——host 只挡「拼不出来的输入」，不复述业务。
 */
import { WorkspaceError } from './contract.mjs'

/** 资金安排的对象类型；后端详情里的 `objectType` 就是它。 */
export const FUND_ARRANGEMENT = 'fundArrangement'

/** 一次人工匹配最多选多少笔流水：防止把整张流水表塞进一次请求。 */
const MAX_STATEMENTS = 100

/**
 * 这条会话绑定的任务办理的是不是资金安排。
 * @param {string|null|undefined} objectType
 * @returns {string} 对象类型
 */
export function requireArrangementType(objectType) {
  if (objectType !== FUND_ARRANGEMENT) {
    throw new WorkspaceError(
      409,
      'not-an-arrangement',
      `这条会话绑定的任务办理的是「${typeof objectType === 'string' && objectType !== '' ? objectType : '(空)'}」，` +
        '不是资金安排：不能用流水匹配',
    )
  }
  return objectType
}

/**
 * 路径里的资金安排 id。
 * @param {unknown} value
 * @returns {number} 正整数
 */
export function arrangementIdOf(value) {
  const id = positiveIdOf(value)
  if (id === null) {
    throw new WorkspaceError(400, 'bad-arrangement-id', `资金安排 id 必须是正整数：${String(value)}`)
  }
  return id
}

/**
 * 人工匹配选中的流水 id 列表：必须是非空数组，去重后按选择顺序保留。
 *
 * 空数组是「没有选」——人工匹配至少一笔，空选要挡在 host，不把 400 留给后端；
 * 去重是因为勾选框重复提交同一个 id 是客户端状态问题，不该让后端按「组内有重复」拒。
 * @param {unknown} raw
 * @returns {number[]}
 */
export function statementIdsOf(raw) {
  if (!Array.isArray(raw)) {
    throw new WorkspaceError(400, 'bad-statements', '人工匹配要传选中的流水 id 数组')
  }
  if (raw.length === 0) {
    throw new WorkspaceError(400, 'bad-statements', '人工匹配至少选一笔流水；一笔都不选只能走自动匹配')
  }
  if (raw.length > MAX_STATEMENTS) {
    throw new WorkspaceError(400, 'bad-statements', `一次最多匹配 ${MAX_STATEMENTS} 笔流水`)
  }
  const ids = raw.map((value) => {
    const id = positiveIdOf(value)
    if (id === null) {
      throw new WorkspaceError(400, 'bad-statements', `流水 id 必须是正整数：${String(value)}`)
    }
    return id
  })
  return [...new Set(ids)]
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
