import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** 打开锚点目标外面所有折叠的 <details>（「细节」区与其他折叠块），返回目标元素 */
export function revealHash(hash: string): HTMLElement | null {
  let id = hash.replace(/^#/, '')
  try {
    id = decodeURIComponent(id)
  } catch {
    /* 非法 escape 时用原串 */
  }
  if (!id) return null
  const el = document.getElementById(id)
  if (!el) return null
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p instanceof HTMLDetailsElement && !p.open) p.open = true
  }
  return el
}

/**
 * 旧链接（如 #cs-rules、#cs-research、#cs-matrix）指向「细节」里的一节时：自动展开再滚过去。
 * 进页带 hash、页内点锚点（路由 hash 变化或原生 hashchange）都会触发；内容未就绪时等 ready。
 */
export function useHashReveal(ready: boolean): void {
  const { hash } = useLocation()

  useEffect(() => {
    if (!ready) return
    let raf = 0
    const run = (value: string): void => {
      if (!value || value === '#') return
      const el = revealHash(value)
      if (!el) return
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => el.scrollIntoView?.())
    }
    run(hash)
    const onHashChange = (): void => run(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [hash, ready])
}
