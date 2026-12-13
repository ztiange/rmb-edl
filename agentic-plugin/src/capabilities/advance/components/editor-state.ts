import { useSyncExternalStore } from 'react'
import type { FieldName, RecordData } from '../schema.ts'

type State = {
  generation: number
  changes: Partial<Record<FieldName, string>>
  saved?: RecordData
  busy: boolean
  error: string
}

// DSH 的第一条实时导航有 commandId，刷新快照没有。两者切换时 React 会重挂载。
// 保留同一会话在这一帧内的输入和在途回执，面板真正离开后释放，不使用浏览器存储。
const stores = new Map<string, ReturnType<typeof createStore>>()
function createStore(sessionId: string, generation: number) {
  let state: State = { generation, changes: {}, busy: false, error: '' }
  const listeners = new Set<() => void>()
  const store = {
    get: () => state,
    update(patch: Partial<State>) {
      state = { ...state, ...patch }
      listeners.forEach(notify => notify())
    },
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
        queueMicrotask(() => {
          if (!listeners.size && stores.get(sessionId) === store) stores.delete(sessionId)
        })
      }
    },
  }
  return store
}

export function useEditorState(sessionId: string, generation: number) {
  let store = stores.get(sessionId)
  if (!store) {
    store = createStore(sessionId, generation)
    stores.set(sessionId, store)
  }
  const state = useSyncExternalStore(store.subscribe, store.get, store.get)
  // 提交成功后 SDK 重置表单并推进一代。其他代次不得沿用旧输入或回执。
  const same = state.generation === generation
  return { ...state, changes: same ? state.changes : {},
    saved: same || generation === state.generation + 1 ? state.saved : undefined, store }
}
