import { describe, expect, it } from 'vitest'
import {
  formatSinceTracking, holdingChanges, holdingTurnover, isBeforePresetSince,
  realizedPerformance, stockNames,
} from './calculations'
import { forwardTwoFixture, screenFixture } from './__fixtures__/forward'

describe('前推跟踪计算', () => {
  it('换手是全部代码权重绝对变化的一半', () => {
    expect(holdingTurnover(
      { code: ['A', 'B'], wCap: [0.6, 0.4] },
      { code: ['B', 'C'], wCap: [0.5, 0.5] },
    )).toBeCloseTo(0.6)
  })

  it('相邻快照逐预设给调入口、调出口和换手', () => {
    const result = holdingChanges(forwardTwoFixture.snapshots)
    const multi = result.find(change => change.preset === 'cn_multi4')
    expect(multi?.added).toEqual(['000003'])
    expect(multi?.removed).toEqual(['000001'])
    expect(multi?.turnover).toBeCloseTo(0.5)
    expect(result.find(change => change.preset === 'cn_vqs')?.turnover).toBe(0)
  })

  it('已实现月份分别累计各预设和股票池收益', () => {
    const result = realizedPerformance(forwardTwoFixture.snapshots)
    expect(result).toHaveLength(2)
    expect(result[1].presets.find(row => row.preset === 'cn_multi4')?.cumulativeCap).toBeCloseTo(1.1 * 0.95 - 1)
    expect(result[1].universe.cumulativeCap).toBeCloseTo(1.01 * 1.01 - 1)
    expect(result[1].periodEnd).toBe('2027-01-31')
  })

  it('按代码映射中文名称', () => {
    expect(stockNames(screenFixture).get('000003')).toBe('新增公司')
    expect(stockNames(null).size).toBe(0)
  })

  it('since 晚于快照时给出自某月起跟踪文案', () => {
    expect(formatSinceTracking('2026-12-31')).toBe('自 2026-12 起跟踪')
    expect(isBeforePresetSince('2026-11-26', '2026-12-31')).toBe(true)
    expect(isBeforePresetSince('2026-12-31', '2026-12-31')).toBe(false)
    expect(isBeforePresetSince('2026-12-30', '2026-12-31')).toBe(false)   // 月末退回一天仍属同一期
  })
})
