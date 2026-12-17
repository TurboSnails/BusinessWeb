import { describe, expect, it } from 'vitest'
import { asEtfFlow, fmtYi, windowFlowSum } from './model'

const rows = [
  { date: '2026-11-26', flow_all: 29776000000, flow_broad: -1234567890.12, index: 3476.88 },
  { date: '2026-11-27', flow_all: null, flow_broad: 0, index: 3606.49 },
]

describe('asEtfFlow 金额口径', () => {
  it('schemaVersion 2 起文件存元原值，按原值换算，展示保留两位小数', () => {
    const data = asEtfFlow({ schemaVersion: 2, series: rows, note: '', updated: '' })!
    expect(data.series.map(r => [r.flow_all, r.flow_broad, r.index])).toEqual([[297.76, -1234567890.12 / 1e8, 3476.88], [null, 0, 3606.49]])
    expect(fmtYi(data.series[0].flow_broad)).toBe('-12.35')
    expect(data.kpi.all.yesterday).toBeNull()
    expect(data.kpi.broad.yesterday).toBe(0)
  })

  it('小额流入先累计再取舍，短窗口不会替代 60 日读数', () => {
    const series = rows.map(r => ({ ...r, flow_all: 400000 }))
    const data = asEtfFlow({ schemaVersion: 2, series })!
    expect(windowFlowSum(data.series, 'flow_all').cum).toBe(0.01)
    expect(data.kpi.all.cum60).toBeNull()
  })

  it('旧文件（没有外壳）本来就是亿元，原样读', () => {
    const data = asEtfFlow({ series: [{ date: '2026-11-26', flow_all: 297.76, flow_broad: -12.35, index: 3476.88 }] })!
    expect(data.series[0].flow_all).toBe(297.76)
    expect(data.series[0].flow_broad).toBe(-12.35)
  })
})

describe('windowFlowSum', () => {
  it('缺数不当 0：缺一日则 cum 为 null，covered 仍计数', () => {
    const series = asEtfFlow({ series: [
      { date: '2026-11-13', flow_all: 1, flow_broad: 1, index: null },
      { date: '2026-11-14', flow_all: null, flow_broad: 2, index: null },
      { date: '2026-11-17', flow_all: 3, flow_broad: 3, index: null },
    ] })!.series
    expect(windowFlowSum(series, 'flow_all')).toEqual({ cum: null, covered: 2, days: 3 })
    expect(windowFlowSum(series, 'flow_broad')).toEqual({ cum: 6, covered: 3, days: 3 })
  })
})
