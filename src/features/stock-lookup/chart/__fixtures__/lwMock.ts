// 测试用 lightweight-charts 替身：只记录建图与 setData，不画 canvas。供取数面回归测试使用。
// 可见区间回调与真实库一样在定位之后异步触发，程序定位（区间按钮、网址 range、重建）也会走到工作台的 onRange；
// emitRange 模拟用户拖动后的区间变化。
type Range = { from: number; to: number }
export const lwCalls = {
  charts: 0,
  /** 最近一张图当前的可见区间 */
  range: null as Range | null,
  /** 模拟库回调最近一张图的可见区间变化 */
  emitRange: (_r: Range) => undefined as void,
}

const series = () => ({
  setData: () => undefined,
  priceScale: () => ({ applyOptions: () => undefined }),
  createPriceLine: () => ({}),
  priceToCoordinate: (p: number) => 200 - p,
})

export default {
  CandlestickSeries: { type: 'Candlestick' },
  HistogramSeries: { type: 'Histogram' },
  LineSeries: { type: 'Line' },
  ColorType: { Solid: 'solid' },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
  PriceScaleMode: { Normal: 0, Logarithmic: 1, Percentage: 2, IndexedTo100: 3 },
  TrackingModeExitMode: { OnTouchEnd: 0, OnNextTap: 1 },
  createSeriesMarkers: () => ({ setMarkers: () => undefined, markers: () => [], detach: () => undefined }),
  createChart: () => {
    lwCalls.charts += 1
    let panes = 1
    let range: Range | null = null
    let onRange: ((r: Range | null) => void) | null = null
    const set = (r: Range) => {
      range = r
      lwCalls.range = r
      setTimeout(() => onRange?.(r), 0)
    }
    lwCalls.emitRange = r => { range = r; lwCalls.range = r; onRange?.(r) }
    return {
      addSeries: () => series(),
      addPane: () => { panes += 1; return { setStretchFactor: () => undefined } },
      panes: () => Array.from({ length: panes }, () => ({ setStretchFactor: () => undefined, getHTMLElement: () => null })),
      paneSize: () => ({ height: 280, width: 600 }),
      timeScale: () => ({
        setVisibleLogicalRange: set,
        getVisibleLogicalRange: () => range ?? { from: 0, to: 80 },
        fitContent: () => set({ from: 0, to: 30 }),
        scrollToRealTime: () => undefined,
        subscribeVisibleLogicalRangeChange: (h: (r: Range | null) => void) => { onRange = h },
        unsubscribeVisibleLogicalRangeChange: () => { onRange = null },
        subscribeSizeChange: () => undefined,
        unsubscribeSizeChange: () => undefined,
      }),
      subscribeCrosshairMove: () => undefined,
      unsubscribeCrosshairMove: () => undefined,
      subscribeClick: () => undefined,
      unsubscribeClick: () => undefined,
      clearCrosshairPosition: () => undefined,
      remove: () => undefined,
    }
  },
}
