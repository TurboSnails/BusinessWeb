import { useEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { openAround, openFold } from './PlainFold'
import { savedScroll } from './ScrollManager'

/** 同一页里的 #锚点 被点到：先把包着目标的折叠块打开，浏览器随后自己滚过去。网址没变（再点同一个）时也管用 */
function openForClick(e: MouseEvent): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href*="#"]') : null
  if (!a || a.target === '_blank' || a.hash.length < 2) return
  if (a.origin !== window.location.origin || a.pathname !== window.location.pathname) return
  let id = a.hash.slice(1)
  try { id = decodeURIComponent(id) } catch { /* 非法 escape 时用原串 */ }
  const el = document.getElementById(id)
  if (!el) return
  openFold(id)
  openAround(el)
}

/**
 * 异步内容渲染后补一次 hash 定位（原生定位时常目标尚未挂载）。
 * 目标在收起的 <details> 里时先打开，否则滚不过去。
 * 同页锚点点击不拦截，只先打开收起的块（openForClick）；hash 变化时再滚，已有的 scroll-margin-top / 返回键行为照旧。
 * 返回 / 前进 / 刷新（POP）时若 ScrollManager 记有该条目的位置，以恢复位置为准，不再跳到锚点；
 * 收起的块仍要打开，否则页面变短，记下的位置也回不去。
 */
export default function ScrollToHash(): null {
  useEffect(() => {
    document.addEventListener('click', openForClick)
    return () => document.removeEventListener('click', openForClick)
  }, [])
  const { pathname, search, hash, key, state } = useLocation()
  const navType = useNavigationType()
  useEffect(() => {
    if (!hash || hash === '#') return
    // 分章 / 全文切换已按小节还原段落位置，避免再次跳到小节顶部。
    if (navType === 'PUSH' && state?.keepReadingPosition) return
    const restoring = navType === 'POP' && savedScroll(key, pathname + search) !== null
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
      if (!restoring) el.scrollIntoView()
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
      if (!done && scroll()) mo?.disconnect()
    })
    // 慢网下目标可能随分包或数据稍后出现；用户已主动滚动时不再抢位置。
    const stop = () => { done = true; mo?.disconnect() }
    window.addEventListener('wheel', stop, { passive: true, once: true })
    window.addEventListener('touchmove', stop, { passive: true, once: true })
    return () => {
      done = true
      mo?.disconnect()
      cancelAnimationFrame(raf)
      window.removeEventListener('wheel', stop)
      window.removeEventListener('touchmove', stop)
    }
  // 只在路径或锚点变化时重跑；key / navType / search 随同一次导航一起变化
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, hash])
  return null
}
