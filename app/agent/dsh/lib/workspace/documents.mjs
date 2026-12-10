/**
 * 工作区文件读取：把员工工作区里的文件读成模型能用的文本。
 *
 * 两条边界是硬的：
 * 1. **只读工作区目录里的文件。** 路径先 realpath 再判包含关系，符号链接指向区外一律拒绝；
 *    相对路径按工作区根解析。不做「找不到就退到仓库根」这种回落。
 * 2. **能读什么就说什么。** 文本类直接读；xlsx / pdf / docx / pptx 交给随 DSH 运行时自带的
 *    python 包提取；图片与旧版 .xls 不在本工具能力内，直接说明该用哪个入口，不返回空内容冒充读到了。
 *
 * 提取进程用 `ctx.subprocess` 以 argv 直接拉起，没有 shell 层，参数不经过任何拼接。
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WorkspaceError } from './contract.mjs'

/** 直接按 UTF-8 读的文本类扩展名。 */
export const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.log', '.yaml', '.yml', '.xml', '.html', '.htm',
])

/** 图片：内容要看图，交给 DSH 的 read_image（它能把图片真的送进模型）。 */
export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

/** 需要 python 提取的二进制格式。 */
export const BINARY_FORMATS = new Map([
  ['.xlsx', 'xlsx'],
  ['.xlsm', 'xlsx'],
  ['.pdf', 'pdf'],
  ['.docx', 'docx'],
  ['.pptx', 'pptx'],
])

/** 文本类一次最多读多少字节（超出部分不读，并如实标 truncated）。 */
const MAX_TEXT_BYTES = 4 * 1024 * 1024
/** 二进制文件大小上限：再大就不是「读一下」而是「导一份」了。 */
const MAX_FILE_BYTES = 64 * 1024 * 1024
/** 提取进程 stdout / stderr 的保留上限。 */
const STDOUT_MAX_BYTES = 4 * 1024 * 1024
const STDERR_MAX_BYTES = 64 * 1024
/** 终止宽限：提取是纯读，给足时间但不让它挂住一轮对话。 */
const GRACE_MS = 20_000

const DEFAULT_MAX_ROWS = 200
const MAX_MAX_ROWS = 2000
const DEFAULT_MAX_CHARS = 20_000
const MAX_MAX_CHARS = 120_000

/** 随 DSH 运行时自带的 python（带 openpyxl / pypdf / python-docx / python-pptx）。 */
const BUNDLED_PYTHON = path.join(
  homedir(),
  '.dsh',
  'dsh-runtimes',
  'dsh-primary-runtime',
  'dependencies',
  'python',
  'bin',
  'python3',
)

const SCRIPT_PATH = fileURLToPath(new URL('./documents.py', import.meta.url))

/**
 * 解析文档提取用的 python 解释器。
 *
 * 优先用 `RMB_DOC_PYTHON`（部署方自己指一个带依赖的解释器），否则用 DSH 运行时自带的那个；
 * 两个都没有就返回 null，由调用方报「缺运行时」，不去猜系统 python（系统 python 通常没这些包）。
 * @param {Record<string, string | undefined>} [env]
 * @param {{ existsSync: typeof existsSync }} [fs]
 * @returns {string | null}
 */
export function resolveDocPython(env = process.env, fs = { existsSync }) {
  const override = typeof env.RMB_DOC_PYTHON === 'string' ? env.RMB_DOC_PYTHON.trim() : ''
  if (override !== '') return fs.existsSync(override) ? override : null
  return fs.existsSync(BUNDLED_PYTHON) ? BUNDLED_PYTHON : null
}

/**
 * 把模型给的路径落成工作区里的一个真实文件。
 * @param {string} root 工作区根（已 canonical）
 * @param {unknown} input 模型给的路径
 * @param {{ realpathSync: typeof realpathSync, statSync: typeof statSync }} [fs]
 * @returns {{ absolute: string, relative: string, size: number }}
 */
export function resolveWorkspaceFile(root, input, fs = { realpathSync, statSync }) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new WorkspaceError(400, 'bad-path', '请给出要读的文件路径（相对工作区根目录，或工作区内的绝对路径）')
  }
  const candidate = path.isAbsolute(input.trim()) ? input.trim() : path.resolve(root, input.trim())
  let real
  try {
    real = fs.realpathSync(candidate)
  } catch (error) {
    throw new WorkspaceError(404, 'file-not-found', `工作区里没有这个文件：${input.trim()}（${String(error?.message ?? error)}）`)
  }
  if (!isInside(root, real)) {
    throw new WorkspaceError(
      403,
      'file-outside-workspace',
      `只能读工作区目录里的文件：${input.trim()} 解析到工作区之外（工作区：${root}）`,
    )
  }
  const stat = fs.statSync(real)
  if (!stat.isFile()) {
    throw new WorkspaceError(400, 'not-a-file', `这不是一个文件：${input.trim()}`)
  }
  if (stat.size > MAX_FILE_BYTES) {
    throw new WorkspaceError(413, 'file-too-large', `文件太大（${stat.size} 字节，上限 ${MAX_FILE_BYTES}）：请让员工先拆小或指明要读的部分`)
  }
  return { absolute: real, relative: path.relative(root, real), size: stat.size }
}

/**
 * 目标是否落在根目录内（含根本身）。两边都已是 canonical 路径。
 * @param {string} root
 * @param {string} target
 * @returns {boolean}
 */
export function isInside(root, target) {
  if (target === root) return true
  const prefix = root.endsWith(path.sep) ? root : root + path.sep
  return target.startsWith(prefix)
}

/**
 * 读一个工作区文件。
 * @param {{
 *   root: string,
 *   input: unknown,
 *   options?: { sheet?: unknown, pages?: unknown, maxRows?: unknown, maxChars?: unknown },
 *   subprocess?: { spawn: (spec: unknown) => any } | null,
 *   python?: string | null,
 *   signal?: AbortSignal,
 *   scriptPath?: string,
 * }} request
 * @returns {Promise<{ format: string, path: string, text: string, meta: Record<string, unknown>, truncated: boolean, notes: string[] }>}
 */
export async function readWorkspaceFile({ root, input, options = {}, subprocess, python, signal, scriptPath = SCRIPT_PATH }) {
  const file = resolveWorkspaceFile(root, input)
  const extension = path.extname(file.absolute).toLowerCase()
  const maxChars = clampCount(options.maxChars, DEFAULT_MAX_CHARS, MAX_MAX_CHARS)

  if (IMAGE_EXTENSIONS.has(extension)) {
    throw new WorkspaceError(
      400,
      'use-read-image',
      `图片不走本工具：请用 read_image 读取 ${file.relative}（它能把图片真正送进模型）。`,
    )
  }
  if (extension === '.xls') {
    throw new WorkspaceError(
      400,
      'legacy-xls',
      `旧版 .xls 在本机无法解析：${file.relative}。流水请用 rmb_act 的 previewStatements（服务端解析原件），` +
        '或让员工先另存为 .xlsx 再读。',
    )
  }

  const binary = BINARY_FORMATS.get(extension)
  if (binary !== undefined) {
    if (python === null || python === undefined || python === '') {
      throw new WorkspaceError(
        503,
        'doc-runtime-missing',
        '本机没有可用的文档解析运行时（需要带 openpyxl / pypdf / python-docx / python-pptx 的 python3）：' +
          '请在启动时设置 RMB_DOC_PYTHON。',
      )
    }
    if (subprocess === null || subprocess === undefined || typeof subprocess.spawn !== 'function') {
      throw new WorkspaceError(503, 'no-subprocess', '这个组合没有 subprocess 服务：无法拉起文档解析进程')
    }
    const payload = await runExtractor({
      subprocess,
      python,
      scriptPath,
      format: binary,
      absolute: file.absolute,
      root,
      signal,
      options: {
        sheet: textOrNull(options.sheet),
        pages: textOrNull(options.pages),
        maxRows: clampCount(options.maxRows, DEFAULT_MAX_ROWS, MAX_MAX_ROWS),
        maxChars,
      },
    })
    return {
      format: payload.format ?? binary,
      path: file.relative,
      text: typeof payload.text === 'string' ? payload.text : '',
      meta: { ...(payload.meta ?? {}), bytes: file.size },
      truncated: payload.truncated === true,
      notes: Array.isArray(payload.notes) ? payload.notes.filter((note) => typeof note === 'string') : [],
    }
  }

  if (!TEXT_EXTENSIONS.has(extension)) {
    throw new WorkspaceError(
      400,
      'unsupported-format',
      `不支持的格式：${file.relative}。可读：${[...TEXT_EXTENSIONS, ...BINARY_FORMATS.keys()].join(' / ')}；` +
        '图片用 read_image，旧版 .xls 走 rmb_act 的 previewStatements。',
    )
  }

  const { text, truncated: truncatedBytes } = await readTextCapped(file.absolute, MAX_TEXT_BYTES)
  const clipped = text.length > maxChars
  const notes = []
  if (truncatedBytes) notes.push(`文件超过 ${MAX_TEXT_BYTES} 字节，只读了开头部分。`)
  return {
    format: 'text',
    path: file.relative,
    text: clipped ? text.slice(0, maxChars) : text,
    meta: { bytes: file.size, extension },
    truncated: truncatedBytes || clipped,
    notes,
  }
}

/**
 * 拉起 python 提取器并解析它的 JSON 结果。
 * @param {{
 *   subprocess: { spawn: (spec: unknown) => any },
 *   python: string,
 *   scriptPath: string,
 *   format: string,
 *   absolute: string,
 *   root: string,
 *   signal?: AbortSignal,
 *   options: Record<string, unknown>,
 * }} request
 * @returns {Promise<Record<string, any>>}
 */
async function runExtractor({ subprocess, python, scriptPath, format, absolute, root, signal, options }) {
  let handle
  try {
    handle = subprocess.spawn({
      argv: [python, scriptPath, format, absolute, JSON.stringify(options)],
      cwd: root,
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: STDOUT_MAX_BYTES },
        stderr: { maxBytes: STDERR_MAX_BYTES },
      },
      graceMs: GRACE_MS,
      signal,
    })
  } catch (error) {
    throw new WorkspaceError(
      503,
      'doc-runtime-missing',
      `文档解析进程启动失败（${python}）：${String(error?.message ?? error)}`,
    )
  }
  let outcome
  try {
    outcome = await handle.done
  } catch (error) {
    throw new WorkspaceError(502, 'doc-parse-failed', `文档解析进程没能给出结果：${String(error?.message ?? error)}`)
  }
  const stdout = handle.collected?.stdout?.readFrom(0)
  const stderr = handle.collected?.stderr?.readFrom(0)
  if (outcome?.signal !== null && outcome?.signal !== undefined) {
    throw new WorkspaceError(502, 'doc-parse-failed', `文档解析进程被信号 ${outcome.signal} 终止`)
  }
  if (outcome?.exitCode !== 0) {
    throw new WorkspaceError(
      502,
      'doc-parse-failed',
      `文档解析进程退出码 ${outcome?.exitCode}：${tail(stderr?.text)}`,
    )
  }
  if (stdout === undefined) {
    throw new WorkspaceError(502, 'doc-parse-failed', '文档解析进程没有输出')
  }
  let payload
  try {
    payload = JSON.parse(stdout.text)
  } catch (error) {
    throw new WorkspaceError(
      502,
      'doc-parse-failed',
      `文档解析输出不是合法 JSON（${String(error?.message ?? error)}）：${tail(stdout.text)}`,
    )
  }
  if (payload?.ok !== true) {
    const code = typeof payload?.code === 'string' ? payload.code : 'doc-parse-failed'
    throw new WorkspaceError(statusOfExtractorCode(code), code, String(payload?.message ?? '文档解析失败'))
  }
  if (stdout.lossy === true) {
    payload.truncated = true
    payload.notes = [...(Array.isArray(payload.notes) ? payload.notes : []), '提取输出超过保留上限，只保留了尾部。']
  }
  return payload
}

/** 提取器错误码 → HTTP 状态：参数类 400，运行时缺失 503，其余按上游失败 502。 */
function statusOfExtractorCode(code) {
  if (code === 'doc-runtime-missing') return 503
  if (code === 'sheet-not-found' || code === 'bad-pages' || code === 'unsupported-format') return 400
  return 502
}

/**
 * 按字节上限读 UTF-8 文本。
 * @param {string} absolute
 * @param {number} maxBytes
 * @returns {Promise<{ text: string, truncated: boolean }>}
 */
async function readTextCapped(absolute, maxBytes) {
  const handle = await open(absolute, 'r')
  try {
    const stat = await handle.stat()
    const length = Math.min(stat.size, maxBytes)
    const buffer = Buffer.alloc(length)
    await handle.read(buffer, 0, length, 0)
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
    return { text, truncated: stat.size > maxBytes }
  } finally {
    await handle.close()
  }
}

function textOrNull(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** 把模型给的数字夹到 [1, 上限]；不是数字就用缺省。 */
function clampCount(value, fallback, max) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(Math.trunc(n), 1), max)
}

function tail(text, limit = 400) {
  if (typeof text !== 'string' || text === '') return '（无输出）'
  return text.length <= limit ? text : `…${text.slice(-limit)}`
}
