// 画布图表跟随昼夜的共用工具：canvas / WebGL 不认 CSS 变量，要读出当前值；换昼夜时再读一次重新上色。
import { useEffect, useRef, type MutableRefObject } from 'react'
import { useThemeName } from './useSky'

/** 读 CSS 变量的当前值（默认从 :root 读；组件内局部变量传对应元素）。读不到时退回中性灰 */
export function token(name: string, el?: Element | null): string {
  try {
    const v = getComputedStyle(el ?? document.documentElement).getPropertyValue(name).trim()
    if (v) return v
  } catch { /* SSR */ }
  return 'gray'
}

/** 昼夜切换时调用图表登记的上色函数：只换颜色不重建，缩放和平移位置保留。首次挂载不调用（建图时已取当前色） */
export function useRepaintOnTheme(repaint: MutableRefObject<(() => void) | null>): void {
  const theme = useThemeName()
  const painted = useRef(theme)
  useEffect(() => {
    if (painted.current === theme) return
    painted.current = theme
    repaint.current?.()
  }, [theme, repaint])
}
