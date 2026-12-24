import { useEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { openAround, openFold } from './PlainFold'
import { savedScroll } from './ScrollManager'

/**
 * 异步内容渲染后补一次 hash 定位（原生定位时常目标尚未挂载）。
 * 目标在收起的 <details> 里时先打开，否则滚不过去。
 * 不拦截同页锚点点击：hash 变化时再滚，已有的 scroll-margin-top / 返回键行为照旧。
 * 返回 / 前进 / 刷新（POP）时若 ScrollManager 记有该条目的位置，以恢复位置为准，不再跳到锚点。
 */
export default function ScrollToHash(): null {
  const { pathname, search, hash, key, state } = useLocation()
  const navType = useNavigationType()
  useEffect(() => {
    if (!hash || hash === '#') return
    // 分章 / 全文切换已按小节还原段落位置，避免再次跳到小节顶部。
    if (navType === 'PUSH' && state?.keepReadingPosition) return
    if (navType === 'POP' && savedScroll(key, pathname + search) !== null) return
    let id = hash.slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {
      /* 非法 escape 时用原串 */
    }
    if (!id) return

    let done = false
    const scroll = (): boolean => {
      const el = document.getElementById(id)
      if (!el) return false
      openFold(id)
      openAround(el)
      el.scrollIntoView()
      done = true
      return true
    }

    if (scroll()) return

    const mo = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          if (!done && scroll()) mo?.disconnect()
        })
      : null
    mo?.observe(document.body, { childList: true, subtree: true })
    const raf = requestAnimationFrame(() => {
      if (!done) scroll()
    })
    const timer = window.setTimeout(() => {
      mo?.disconnect()
      if (!done) scroll()
    }, 3000)

    return () => {
      done = true
      mo?.disconnect()
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  // 只在路径或锚点变化时重跑；key / navType / search 随同一次导航一起变化
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, hash])
  return null
}
