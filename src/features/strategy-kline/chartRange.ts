// 两张 lightweight-charts 主图（TimingView / TiersChart）共用的区间与缩放逻辑。
import type { IChartApi, Time } from 'lightweight-charts'
import { rangeStart, type RangeKey } from './model'
import type { Day } from './types'

/** 柱距下限：库默认 0.5 会把「全部」钳死（13,552 根日线在 300px 里只露出末尾 543 根）；300px 装 13,552 根约 0.022，取 0.01 留余量 */
export const MIN_BAR_SPACING = 0.01

/** 默认区间：历史不足 3 年就直接「全部」（短前推不再高亮「3 年」） */
export function initialRange(days: Day[]): RangeKey {
  if (days.length < 2) return 'all'
  const start = rangeStart(days[days.length - 1], '3y')
  return start && start > days[0] ? '3y' : 'all'
}

export function applyRange(chart: IChartApi, days: Day[], key: RangeKey): void {
  const ts = chart.timeScale()
  const last = days.at(-1)
  const start = last ? rangeStart(last, key) : null
  if (!last || !start || start <= days[0]) { ts.fitContent(); return }
  ts.setVisibleRange({ from: start as Time, to: last as Time })
}

/** 容器宽度变化（手机旋转、窗口缩放）后按当前区间重新适配；返回取消函数。没有 ResizeObserver（测试）时什么也不做 */
export function refitOnResize(el: Element, refit: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined
  let w = el.clientWidth
  const ro = new ResizeObserver(() => { const n = el.clientWidth; if (n !== w) { w = n; refit() } })
  ro.observe(el)
  return () => ro.disconnect()
}
