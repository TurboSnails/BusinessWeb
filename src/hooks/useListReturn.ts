import { useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

interface ListReturn<T> { key: string; path: string; href: string; view: T }

/** 只在从列表进入详情前记录当前历史条目，不新增历史，也不把旧状态带给新访问。 */
export function useListReturn<T, E extends HTMLElement>() {
  const { key, pathname, search } = useLocation()
  const action = useNavigationType()
  const path = pathname + search
  const root = useRef<E>(null)
  const saved = useMemo(() => {
    if (action !== 'POP' || typeof window === 'undefined') return
    const entry: ListReturn<T> | undefined = window.history.state?.listReturn
    return entry?.key === key && entry.path === path ? entry : undefined
  }, [action, key, path])

  function remember(event: MouseEvent<E>, view: T) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link || link.target || link.hasAttribute('download')) return
    const listReturn = { key, path, href: link.href, view }
    window.history.replaceState({ ...window.history.state, listReturn }, '')
  }

  // 异步加载的索引可能要等下一次渲染才给出原链接。页面滚动仍交给 ScrollManager。
  const restored = useRef<ListReturn<T>>()
  useLayoutEffect(() => {
    if (!saved || restored.current === saved || !root.current) return
    if (document.activeElement !== document.body && document.activeElement !== null) {
      restored.current = saved
      return
    }
    const target = [...root.current.querySelectorAll('a')].find(link => link.href === saved.href)
    if (target) {
      target.focus({ preventScroll: true })
      restored.current = saved
    }
  })
  return { root, view: saved?.view, remember }
}
