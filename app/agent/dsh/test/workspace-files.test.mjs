/**
 * 工作区目录配置、工作区文件读取与 bash 人工门的单元测试。
 *
 * 三条边界：
 * 1. 工作区必须显式配置成「已存在的绝对目录」，不配置就报错，不静默退到进程 cwd；
 * 2. 读文件只读工作区内的文件（含符号链接逃逸），读不出来就如实报（缺运行时、扫描件、
 *    旧格式都不冒充读到了）；
 * 3. bash 每次都要人批准，其余工具不被这道门拦。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { shellApprovalDecision } from '../index.js'
import { resolveWorkspaceConfig } from '../lib/workspace/workspace-config.mjs'
import {
  isInside,
  readWorkspaceFile,
  resolveDocPython,
  resolveWorkspaceFile,
} from '../lib/workspace/documents.mjs'

function makeRoot(prefix = 'rmb-wsfiles-') {
  return realpathSync(mkdtempSync(path.join(tmpdir(), prefix)))
}

test('工作区配置：未配置 / 相对路径 / 不存在 / 不是目录都拒绝，配置了就 canonical 化', () => {
  const unset = resolveWorkspaceConfig({})
  assert.equal(unset.configured, false)
  assert.equal(unset.error.code, 'workspace-not-configured')

  const relative = resolveWorkspaceConfig({ RMB_WORKSPACE_DIR: 'workspace' })
  assert.equal(relative.configured, false)
  assert.equal(relative.error.code, 'workspace-path-invalid')

  const missing = resolveWorkspaceConfig({ RMB_WORKSPACE_DIR: '/definitely/not/here-rmb' })
  assert.equal(missing.configured, false)
  assert.equal(missing.error.code, 'workspace-path-invalid')

  const root = makeRoot()
  const file = path.join(root, 'file.txt')
  writeFileSync(file, 'x')
  try {
    const notDir = resolveWorkspaceConfig({ RMB_WORKSPACE_DIR: file })
    assert.equal(notDir.configured, false)
    assert.equal(notDir.error.code, 'workspace-path-invalid')

    const ok = resolveWorkspaceConfig({ RMB_WORKSPACE_DIR: root })
    assert.equal(ok.configured, true)
    assert.equal(ok.path, root)
    assert.equal(ok.error, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('路径包含判定按目录边界，不是字符串前缀', () => {
  assert.equal(isInside('/srv/ws', '/srv/ws/a.txt'), true)
  assert.equal(isInside('/srv/ws', '/srv/ws'), true)
  assert.equal(isInside('/srv/ws', '/srv/ws-evil/a.txt'), false)
  assert.equal(isInside('/srv/ws/', '/srv/ws/a.txt'), true)
})

test('读文件：相对路径按工作区根解析；区外绝对路径与符号链接逃逸都拒', () => {
  const root = makeRoot()
  const outside = makeRoot('rmb-outside-')
  writeFileSync(path.join(root, 'notes.txt'), 'hello')
  writeFileSync(path.join(outside, 'secret.txt'), 'secret')
  symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape.txt'))
  try {
    const inside = resolveWorkspaceFile(root, 'notes.txt')
    assert.equal(inside.relative, 'notes.txt')
    assert.equal(inside.absolute, path.join(root, 'notes.txt'))

    assert.throws(() => resolveWorkspaceFile(root, path.join(outside, 'secret.txt')),
      (error) => error.status === 403 && error.code === 'file-outside-workspace')
    assert.throws(() => resolveWorkspaceFile(root, 'escape.txt'),
      (error) => error.status === 403 && error.code === 'file-outside-workspace')
    assert.throws(() => resolveWorkspaceFile(root, path.relative(root, path.join(outside, 'secret.txt'))),
      (error) => error.status === 403 && error.code === 'file-outside-workspace')
    assert.throws(() => resolveWorkspaceFile(root, 'missing.txt'),
      (error) => error.status === 404 && error.code === 'file-not-found')
    assert.throws(() => resolveWorkspaceFile(root, ''),
      (error) => error.status === 400 && error.code === 'bad-path')
    assert.throws(() => resolveWorkspaceFile(root, '.'),
      (error) => error.status === 400 && error.code === 'not-a-file')
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('文本文件：正常读出，maxChars 截断如实标记', async () => {
  const root = makeRoot()
  writeFileSync(path.join(root, 'data.csv'), 'a,b\n1,2\n')
  try {
    const whole = await readWorkspaceFile({ root, input: 'data.csv' })
    assert.equal(whole.format, 'text')
    assert.equal(whole.text, 'a,b\n1,2\n')
    assert.equal(whole.truncated, false)

    const clipped = await readWorkspaceFile({ root, input: 'data.csv', options: { maxChars: 3 } })
    assert.equal(clipped.text, 'a,b')
    assert.equal(clipped.truncated, true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('图片与旧版 xls 不走本工具，直接说明该用哪个入口', async () => {
  const root = makeRoot()
  writeFileSync(path.join(root, 'invoice.png'), Buffer.from([0x89, 0x50]))
  writeFileSync(path.join(root, 'old.xls'), Buffer.from([0xd0, 0xcf]))
  writeFileSync(path.join(root, 'archive.zip'), Buffer.from([0x50, 0x4b]))
  try {
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'invoice.png' }),
      (error) => error.status === 400 && error.code === 'use-read-image' && error.message.includes('read_image'),
    )
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'old.xls' }),
      (error) => error.status === 400 && error.code === 'legacy-xls' && error.message.includes('previewStatements'),
    )
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'archive.zip' }),
      (error) => error.status === 400 && error.code === 'unsupported-format',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('二进制格式缺解析运行时 / 缺 subprocess：如实报 503，不返回空内容', async () => {
  const root = makeRoot()
  writeFileSync(path.join(root, 'book.xlsx'), Buffer.from([0x50, 0x4b, 0x03, 0x04]))
  try {
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'book.xlsx', python: null, subprocess: { spawn() {} } }),
      (error) => error.status === 503 && error.code === 'doc-runtime-missing',
    )
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'book.xlsx', python: '/usr/bin/python3', subprocess: null }),
      (error) => error.status === 503 && error.code === 'no-subprocess',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('二进制格式走提取器：argv 直拉（无 shell）、结果 JSON 透传、错误码映射', async () => {
  const root = makeRoot()
  writeFileSync(path.join(root, 'book.xlsx'), Buffer.from([0x50, 0x4b, 0x03, 0x04]))
  const spawns = []
  const fakeSubprocess = (payload, { exitCode = 0, stderr = '' } = {}) => ({
    spawn(spec) {
      spawns.push(spec)
      return {
        done: Promise.resolve({ exitCode, signal: null }),
        collected: {
          stdout: { readFrom: () => ({ text: typeof payload === 'string' ? payload : JSON.stringify(payload), nextOffset: 0, lossy: false }) },
          stderr: { readFrom: () => ({ text: stderr, nextOffset: 0, lossy: false }) },
        },
      }
    },
  })
  try {
    const okPayload = { ok: true, format: 'xlsx', text: '金额\t100.00', meta: { sheet: '流水' }, notes: ['缓存值'] }
    const result = await readWorkspaceFile({
      root,
      input: 'book.xlsx',
      python: '/opt/python3',
      subprocess: fakeSubprocess(okPayload),
      options: { sheet: '流水', maxRows: 99_999 },
    })
    assert.equal(result.text, '金额\t100.00')
    assert.deepEqual(result.notes, ['缓存值'])
    assert.equal(result.path, 'book.xlsx')
    assert.equal(spawns.length, 1)
    assert.ok(Array.isArray(spawns[0].argv), 'argv 必须是数组（不经过 shell）')
    assert.equal(spawns[0].argv[0], '/opt/python3')
    assert.equal(spawns[0].cwd, root)
    assert.equal(spawns[0].argv[2], 'xlsx')
    const options = JSON.parse(spawns[0].argv[4])
    assert.equal(options.maxRows, 2000, 'maxRows 夹到上限')

    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'book.xlsx', python: '/opt/python3', subprocess: fakeSubprocess({ ok: false, code: 'sheet-not-found', message: '没有这张表' }) }),
      (error) => error.status === 400 && error.code === 'sheet-not-found',
    )
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'book.xlsx', python: '/opt/python3', subprocess: fakeSubprocess('not json') }),
      (error) => error.status === 502 && error.code === 'doc-parse-failed',
    )
    await assert.rejects(
      () => readWorkspaceFile({ root, input: 'book.xlsx', python: '/opt/python3', subprocess: fakeSubprocess('', { exitCode: 2, stderr: 'ImportError: openpyxl' }) }),
      (error) => error.status === 502 && error.code === 'doc-parse-failed' && error.message.includes('openpyxl'),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('文档解析 python：显式覆盖优先，缺了不猜系统 python', () => {
  const present = { existsSync: () => true }
  const absent = { existsSync: () => false }
  assert.equal(resolveDocPython({ RMB_DOC_PYTHON: '/opt/py' }, present), '/opt/py')
  assert.equal(resolveDocPython({ RMB_DOC_PYTHON: '/opt/py' }, absent), null)
  assert.equal(resolveDocPython({}, absent), null)
  assert.match(resolveDocPython({}, present), /python3$/)
})

test('bash 人工门：bash 一律 ask 并带上命令；其它工具不拦', () => {
  const ask = shellApprovalDecision({ name: 'bash', arguments: { command: '  ls -la  ' } })
  assert.equal(ask.kind, 'ask')
  assert.match(ask.reason, /ls -la/)
  assert.doesNotMatch(ask.reason, /^\s/, '命令应 trim 后再展示')
  for (const lang of ['en', 'zh', 'zh-cn']) {
    assert.equal(ask.displayReason[lang], ask.reason)
  }
  const empty = shellApprovalDecision({ name: 'bash', arguments: {} })
  assert.match(empty.reason, /命令内容为空/)
  assert.equal(shellApprovalDecision({ name: 'read', arguments: { path: 'a' } }), null)
  assert.equal(shellApprovalDecision({ name: 'rmb_read_file', arguments: { path: 'a' } }), null)
  assert.equal(shellApprovalDecision(undefined), null)
})
