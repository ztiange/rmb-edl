/**
 * 把 client 的 TS 源码编成可 require 的 CommonJS，供 store 竞态回归测试使用。
 *
 * 为什么不直接 require lib/client.js：那是给 DSH 模块装载器的自包含 bundle
 * （`window.__ModuleLoader__.load`），不能在 Node 里加载。这里复用同一份
 * tsconfig.client.json，只把 outDir 指到临时目录；编译产物只被本测试进程加载。
 * 每次 `node --test` 的文件是独立进程，所以一个进程编一次就够。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')

/** @type {Map<string, unknown> | undefined} */
let cached

/**
 * renderers.tsx 有 JSX，编译产物会 require `react/jsx-runtime`；仓库只装了类型，
 * store 测试也不会渲染，所以给临时目录一份最小桩，让模块图能加载即可。
 */
function writeReactStub(outDir) {
  const reactDir = path.join(outDir, 'node_modules', 'react')
  mkdirSync(reactDir, { recursive: true })
  writeFileSync(
    path.join(reactDir, 'package.json'),
    JSON.stringify({
      name: 'react',
      version: '0.0.0-stub',
      main: 'index.js',
      exports: { '.': './index.js', './jsx-runtime': './jsx-runtime.js' },
    }),
  )
  writeFileSync(
    path.join(reactDir, 'index.js'),
    'module.exports = { createElement: (...args) => ({ args }), Fragment: Symbol.for("react.fragment") };\n',
  )
  writeFileSync(
    path.join(reactDir, 'jsx-runtime.js'),
    'const Fragment = Symbol.for("react.fragment");\n' +
      'const jsx = (type, props, key) => ({ type, props, key });\n' +
      'module.exports = { Fragment, jsx, jsxs: jsx };\n',
  )
}

/**
 * 编译一次 client 源码，按入口名加载编译产物（同一进程内同名只加载一次）。
 * @param {string} name 编译产物文件名，如 `store.js`
 */
export function loadClientModule(name) {
  const hit = cached?.get(name)
  if (hit !== undefined) return hit
  const outDir = mkdtempSync(path.join(os.tmpdir(), 'rmb-store-'))
  process.on('exit', () => rmSync(outDir, { recursive: true, force: true }))
  try {
    execFileSync(process.execPath, [tsc, '-p', path.join(root, 'tsconfig.client.json'), '--outDir', outDir], {
      cwd: root,
      stdio: 'pipe',
    })
  } catch (error) {
    const stderr = error?.stderr?.toString() ?? ''
    throw new Error(`client TS 编译失败（store 测试无法加载源码）：\n${stderr || error}`)
  }
  writeReactStub(outDir)
  const entry = path.join(outDir, name)
  if (!existsSync(entry)) throw new Error(`编译产物缺少 ${name}`)
  const loaded = createRequire(entry)(entry)
  if (cached === undefined) cached = new Map()
  cached.set(name, loaded)
  return loaded
}

/** @returns {{ WorkbenchStore: new () => any }} */
export function loadStoreModule() {
  return loadClientModule('store.js')
}
