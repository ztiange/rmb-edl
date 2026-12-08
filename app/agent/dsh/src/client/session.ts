/**
 * 会话引用：retain / 换代 / 释放。
 *
 * 为什么不写成一行 `useEffect(() => { const ref = retain(id); return () => ref.release() })`：
 * cleanup 与下一次渲染之间，旧的 Provider 子树还挂在树上，它会在渲染时读
 * `reference.binding`；先 release 会直接抛
 * `Session reference "session-…" is released`（真实组合里实测到）。
 * 所以换会话时把上一代引用先「退下来」，等新的一代提交之后的那次 effect 再释放。
 *
 * 卸载（插件销毁 / 页面 HMR）时延迟一拍释放，避免与 StrictMode 的重挂载抢同一个引用。
 */
import { useEffect, useRef, useState } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'

export type SessionRef = ReturnType<ClientContext['sessions']['retain']>
type RetainSource = Parameters<ClientContext['sessions']['retain']>[1]['source']

/** 本插件的引用来源；与 DSH 自带来源区分，便于排查引用泄漏。 */
export const REFERENCE_SOURCE = 'rmbWorkbench' as RetainSource

/**
 * 跟随会话 id 维护一个活引用。
 *
 * `ctx` 传**值**而不是 getter：effect 的依赖里放一个每次渲染都新建的函数，会让 effect
 * 每轮渲染都重跑一次——retain 出一个新引用、setState、再渲染，实测在没有任何交互时
 * 也把主线程占满（3 秒窗口里脚本时间约 2.9 秒）。client context 在 apply 期间就位、
 * 之后同一个对象不变，所以直接按值比较即可。
 * @param ctx client context；还没就绪时为 null
 * @param sessionId 当前要显示的会话；null 表示没有
 * @param onError 引用拿不到时的回调
 * @returns 可直接交给 `SessionProvider` 的引用
 */
export function useSessionReference(
  ctx: ClientContext | null,
  sessionId: string | null,
  onError: (message: string) => void,
): SessionRef | null {
  const [reference, setReference] = useState<SessionRef | null>(null)
  const live = useRef<SessionRef | null>(null)
  /** 本次提交刚退下来的引用，下一次提交后才释放。 */
  const stepping = useRef<SessionRef[]>([])
  /** 上一轮退下来、已经可以释放的引用。 */
  const drainable = useRef<SessionRef[]>([])

  useEffect(() => {
    const client = ctx
    if (!client || sessionId === null) {
      const previous = live.current
      live.current = null
      if (previous !== null) stepping.current.push(previous)
      setReference(null)
      return
    }
    let next: SessionRef
    try {
      next = client.sessions.retain(sessionId as never, { source: REFERENCE_SOURCE })
    } catch (error) {
      onError(`会话 ${sessionId} 无法打开：${error instanceof Error ? error.message : String(error)}`)
      setReference(null)
      return
    }
    const previous = live.current
    live.current = next
    setReference(next)
    if (previous !== null) stepping.current.push(previous)
    if (client.sessions.list.getSnapshot().byId[sessionId] === undefined) {
      // host 建的会话在客户端目录里可能还没有：拉一次，让原生历史与标题跟上
      void client.sessions.refresh().catch(() => {})
    }
  }, [sessionId, ctx, onError])

  // 每次提交后释放上一轮退下来的引用：此时它的替代者（或 null）已经渲染完成。
  // 再延后一个宏任务：宿主推来的刷新可能正好在对话子树收尾的那一拍落地，
  // 同步 release 会被还没卸干净的子树读到（实测：SSE 刷新时抛 "Session reference … is released"）。
  useEffect(() => {
    const ready = drainable.current.splice(0)
    drainable.current = stepping.current
    stepping.current = []
    if (ready.length === 0) return
    setTimeout(() => {
      for (const ref of ready) releaseQuietly(ref)
    }, 0)
  })

  // 卸载：延迟一拍，避开 StrictMode 的重挂载窗口
  useEffect(
    () => () => {
      const final = live.current
      live.current = null
      if (final === null) return
      setTimeout(() => releaseQuietly(final), 0)
    },
    [],
  )

  return reference
}

function releaseQuietly(reference: SessionRef): void {
  try {
    reference.release()
  } catch {
    // 已经释放过：重复释放不是错误，也不需要惊动用户
  }
}
