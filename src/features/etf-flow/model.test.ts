import { describe, expect, it } from 'vitest'
import { asEtfFlow } from './model'

const rows = [
  { date: '2026-11-26', flow_all: 29776000000, flow_broad: -1234567890.12, index: 3476.88 },
  { date: '2026-11-27', flow_all: null, flow_broad: 0, index: 3606.49 },
]

describe('asEtfFlow 金额口径', () => {
  it('schemaVersion 2 起文件存元原值，读入换成亿元（两位小数）', () => {
    const data = asEtfFlow({ schemaVersion: 2, series: rows, note: '', updated: '' })!
    expect(data.series.map(r => [r.flow_all, r.flow_broad, r.index])).toEqual([[297.76, -12.35, 3476.88], [null, 0, 3606.49]])
    expect(data.kpi.all.yesterday).toBeNull()
    expect(data.kpi.broad.yesterday).toBe(0)
  })

  it('旧文件（没有外壳）本来就是亿元，原样读', () => {
    const data = asEtfFlow({ series: [{ date: '2026-11-26', flow_all: 297.76, flow_broad: -12.35, index: 3476.88 }] })!
    expect(data.series[0].flow_all).toBe(297.76)
    expect(data.series[0].flow_broad).toBe(-12.35)
  })
})
