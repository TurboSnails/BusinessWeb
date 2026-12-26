import { useEffect, useState, type RefObject } from 'react'

/**
 * 元素第一次接近视口时返回 true（之后保持 true）。
 * 收起的折叠区内容没有布局盒，观察器不会报告相交，因此展开前不会触发。
 * 环境不支持 IntersectionObserver 时直接视为可见。
 */
export function useNearViewport(ref: RefObject<Element | null>, rootMargin = '600px 0px', enabled = true): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (near) return
    const element = ref.current
    if (enabled && !element) {
      setNear(true)
      return
    }
    const reveal = () => setNear(true)
    const find = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && ['f', 'p'].includes(event.key.toLowerCase())) reveal()
    }
    window.addEventListener('beforeprint', reveal)
    window.addEventListener('keydown', find)
    document.addEventListener('beforematch', reveal)
    const observer = enabled && element && typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNear(true)
        observer?.disconnect()
      }
    }, { rootMargin }) : null
    if (element) observer?.observe(element)
    return () => {
      observer?.disconnect()
      document.removeEventListener('beforematch', reveal)
      window.removeEventListener('beforeprint', reveal)
      window.removeEventListener('keydown', find)
    }
  }, [near, ref, rootMargin, enabled])
  return near
}
