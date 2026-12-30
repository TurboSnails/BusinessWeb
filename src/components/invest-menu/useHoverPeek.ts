import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'

/** 指针扫过不算，停一下才弹 */
const OPEN = 90
/** 已经弹着，换一个分类 */
const SWITCH = 60
/** 正斜着往弹层里走，路过别的分类先不换 */
const AIMING = 280
const CLOSE = 220

/** 鼠标指到就弹出、离开就收回；触屏和键盘不受影响 */
export function useHoverPeek<T>(openDelay = OPEN): {
  value: T | null
  peek: (next: T | null, e: PointerEvent) => void
  keep: () => void
  leave: () => void
  close: () => void
} {
  const [value, setValue] = useState<T | null>(null)
  const shown = useRef(false)
  const timer = useRef(0)
  const lastX = useRef(0)
  const set = useCallback((next: T | null) => { shown.current = next !== null; setValue(next) }, [])
  const later = useCallback((next: T | null, ms: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(set, ms, next)
  }, [set])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return {
    value,
    peek: useCallback((next, e) => {
      if (e.pointerType !== 'mouse') return
      const aiming = e.clientX - lastX.current > 3
      lastX.current = e.clientX
      later(next, shown.current ? (aiming ? AIMING : SWITCH) : openDelay)
    }, [later, openDelay]),
    keep: useCallback(() => window.clearTimeout(timer.current), []),
    leave: useCallback(() => later(null, CLOSE), [later]),
    close: useCallback(() => { window.clearTimeout(timer.current); set(null) }, [set]),
  }
}
