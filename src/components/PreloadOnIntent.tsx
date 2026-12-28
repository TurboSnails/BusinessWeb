import { isValidElement, useEffect, type ReactElement, type ReactNode } from 'react'
import { createRoutesFromElements, matchRoutes } from 'react-router-dom'
import type { LazyPage } from '../utils/lazyPage'

/** 停留这么久才算想点，扫过一排链接不会每个都取 */
const DWELL = 70
const base = import.meta.env.BASE_URL.replace(/\/$/, '')

/** 链接指向站内哪一页；外站、新窗口、同一页的锚点都不算 */
export function pagePath(a: HTMLAnchorElement): string | null {
  if (a.origin !== location.origin || (a.target && a.target !== '_self') || a.hasAttribute('download')) return null
  if (a.pathname === location.pathname || !`${a.pathname}/`.startsWith(`${base}/`)) return null
  return a.pathname.slice(base.length) || '/'
}

/** 指针停在链接上、手指按下链接时，先把那一页的程序取回来，点开就不用等「加载中」 */
export default function PreloadOnIntent({ routes }: { routes: ReactNode }): null {
  useEffect(() => {
    // 省流量模式不提前取
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
    const table = createRoutesFromElements(routes)
    let timer = 0
    const warm = (a: HTMLAnchorElement): void => {
      const path = pagePath(a)
      const element = path && matchRoutes(table, path)?.at(-1)?.route.element
      if (isValidElement(element)) void ((element as ReactElement).type as Partial<LazyPage<any>>).preload?.()
    }
    const link = (e: Event): HTMLAnchorElement | null => (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]') ?? null
    const over = (e: PointerEvent): void => {
      window.clearTimeout(timer)
      const a = e.pointerType === 'mouse' && link(e)
      if (a) timer = window.setTimeout(warm, DWELL, a)
    }
    const touch = (e: Event): void => { const a = link(e); if (a) warm(a) }
    document.addEventListener('pointerover', over, { passive: true })
    document.addEventListener('touchstart', touch, { passive: true })
    document.addEventListener('focusin', touch)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerover', over)
      document.removeEventListener('touchstart', touch)
      document.removeEventListener('focusin', touch)
    }
  }, [routes])
  return null
}
