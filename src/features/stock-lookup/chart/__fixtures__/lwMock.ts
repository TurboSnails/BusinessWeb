// 测试用 lightweight-charts 替身：只记录建图与 setData，不画 canvas。供取数面回归测试使用。
export const lwCalls = { charts: 0 }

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
    let range: { from: number; to: number } | null = null
    return {
      addSeries: () => series(),
      addPane: () => { panes += 1; return { setStretchFactor: () => undefined } },
      panes: () => Array.from({ length: panes }, () => ({ setStretchFactor: () => undefined, getHTMLElement: () => null })),
      paneSize: () => ({ height: 280, width: 600 }),
      timeScale: () => ({
        setVisibleLogicalRange: (r: { from: number; to: number }) => { range = r },
        getVisibleLogicalRange: () => range ?? { from: 0, to: 80 },
        fitContent: () => undefined,
        scrollToRealTime: () => undefined,
        subscribeVisibleLogicalRangeChange: () => undefined,
        unsubscribeVisibleLogicalRangeChange: () => undefined,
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
