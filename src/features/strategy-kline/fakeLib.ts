// 测试用的 lightweight-charts 替身：记录建了哪些序列、挂了哪些图元、调了哪些可视范围。
export const chartCalls = {
  created: 0, removed: 0, series: [] as string[], primitives: [] as unknown[], visibleRange: [] as unknown[], logicalRange: [] as unknown[], fit: 0,
}

export const fakeLib = (() => {
  const series = (kind: string) => ({
    setData: () => undefined,
    attachPrimitive: (p: unknown) => { chartCalls.primitives.push(p) },
    kind,
  })
  return {
    ColorType: { Solid: 'solid' },
    LineType: { Simple: 0, WithSteps: 1 },
    LineSeries: 'line', CandlestickSeries: 'candle', HistogramSeries: 'hist',
    createChart: () => {
      chartCalls.created += 1
      return {
        addSeries: (k: string) => { chartCalls.series.push(k); return series(k) },
        priceScale: () => ({ applyOptions: () => undefined }),
        panes: () => [{ setStretchFactor: () => undefined }, { setStretchFactor: () => undefined }],
        timeScale: () => ({
          fitContent: () => { chartCalls.fit += 1 },
          setVisibleRange: (r: unknown) => { chartCalls.visibleRange.push(r) },
          setVisibleLogicalRange: (r: unknown) => { chartCalls.logicalRange.push(r) },
          getVisibleLogicalRange: () => ({ from: 0, to: 100 }),
          timeToCoordinate: () => 10,
        }),
        subscribeCrosshairMove: () => undefined,
        remove: () => { chartCalls.removed += 1 },
      }
    },
  }
})()
