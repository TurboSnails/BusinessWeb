import { useLayoutEffect, type RefObject } from 'react'

/** 锚点和目录共用实际吸顶高度。分组页签可能换行，窄屏下也可能不再吸顶。 */
export function useStickyTabOffset(content: RefObject<HTMLElement | null>, count = 1): void {
  useLayoutEffect(() => {
    const page = content.current?.closest<HTMLElement>('main')
    const tabs = page?.querySelector<HTMLElement>(':scope > .page-tabs, :scope > .gtabs')
    if (!page || !tabs) return
    const update = () => {
      const height = getComputedStyle(tabs).position === 'sticky' ? tabs.offsetHeight : 0
      page.style.setProperty('--invest-tab-offset', height + 'px')
    }
    update()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    observer?.observe(tabs)
    window.addEventListener('resize', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
      page.style.removeProperty('--invest-tab-offset')
    }
  }, [content, count])
}
