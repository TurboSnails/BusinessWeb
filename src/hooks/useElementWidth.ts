import { useCallback, useEffect, useState } from 'react'

/**
 * 元素内容宽度（像素），随容器尺寸变化更新；没有 ResizeObserver 或量不到（测试环境）时用 fallback。
 * 图表按这个宽度设 viewBox，文字就以真实像素显示，不会随容器整体缩放变大变小。
 */
export function useElementWidth<T extends Element = HTMLElement>(fallback: number): [(node: T | null) => void, number] {
  const [width, setWidth] = useState(fallback)
  const [node, setNode] = useState<T | null>(null)
  const ref = useCallback((el: T | null) => setNode(el), [])
  useEffect(() => {
    if (!node) return
    const measure = (): void => {
      const w = Math.floor(node.clientWidth)
      if (w > 0) setWidth(w)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    return () => ro.disconnect()
  }, [node])
  return [ref, width]
}

/**
 * 按实际宽度设 viewBox 后，固定高度在很宽的容器里会把曲线压扁：高度随宽度适度增长。
 * 窄屏保持 base，宽屏按 ratio 增长，最多到 max（默认 base 的 2 倍）。
 */
export function responsiveHeight(width: number, base: number, ratio = 0.24, max = base * 2): number {
  return Math.round(Math.min(max, Math.max(base, width * ratio)))
}
