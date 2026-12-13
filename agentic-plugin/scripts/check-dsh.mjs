// 仅用于单人演示实例。检查实际安装的宿主和插件，禁止用待校验的配置伪造宿主身份。
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [profile, toolId] = process.argv.slice(2)
const readOnlyTools = ['rmb_employees', 'rmb_roles', 'rmb_duties', 'rmb_applications', 'rmb_describe', 'rmb_query']
if (!process.env.DSH_HOME || !/^[\w-]+$/.test(profile || '') ||
    !readOnlyTools.includes(toolId)) {
  console.error('设置 DSH_HOME 后执行 npm run check:dsh -- <profile> <只读列表工具>')
  process.exit(2)
}

const installed = createRequire(resolve(process.env.DSH_HOME, 'profiles', profile, 'package.json'))
const host = pathToFileURL(installed.resolve('dsh-agenticui-workspace'))
const { createDemoDomain } = await import(new URL('../compose.ts', host))
const { default: createApplication } = await import(pathToFileURL(installed.resolve('dsh-rmb-edl/application')))
const { accountId: actorId } = await createDemoDomain().identity()
const tool = createApplication().capabilities.flatMap(cap => cap.tools).find(t => t.id === toolId)
if (!tool || tool.surface) throw new Error('已安装的插件中没有指定的只读查询工具。')

const { resolver } = tool
// rmb_query 需要查询文档，预检用最小只读文档验证令牌与端点连通。
const args = toolId === 'rmb_query' ? { query: '{ myRoles { code name status } }' } : {}
const { data } = await resolver.resolve(resolver.input.parse(args), { actorId })
resolver.output.parse(data)
console.log(`通过 ${profile} / ${toolId}，宿主身份、令牌账号及本次查询权限均已验证。`)
