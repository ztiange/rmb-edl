import type { Schema } from '@agentic-ui/sdk/schema'

type Registration = { id: string, title: string, tool: string, description: string, kind: 'view' | 'form' }

// 服务端界面与浏览器渲染器共用登记 ID。
export function registeredSurface<K extends Registration['kind'], D extends Record<string, unknown>>(
  entry: Registration & { kind: K }, dataSchema: Schema<D>,
) {
  const { id, kind, title } = entry
  return { kind, id, title, rendererId: id, dataSchema }
}
