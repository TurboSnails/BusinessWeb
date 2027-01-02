import { describe, expect, it } from 'vitest'
import type { ForwardSnapshot } from '../types'
import {
  formatSinceTracking, holdingChanges, holdingTurnover, isBeforePresetSince,
  nextCalendarMonth, realizedPerformance, stockNames,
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
    expect(result.map(change => change.preset)).toEqual(['cn_multi4', 'cn_vqs'])
  })

  it('缺月或从空名单进出时不计算月度目标换手', () => {
    const [first, second] = forwardTwoFixture.snapshots
    expect(holdingChanges([first, { ...second, asof: '2027-01-29' }])).toEqual([])
    const third: ForwardSnapshot = {
      asof: '2027-01-29',
      frozenAt: '2027-01-29T08:00:00Z',
      holdings: { cn_multi4: { code: [], wCap: [] } },
    }
    expect(holdingChanges([third, second])).toEqual([])
  })

  it('已实现月份分别累计各预设和股票池收益', () => {
    const result = realizedPerformance(forwardTwoFixture.snapshots)
    expect(result).toHaveLength(2)
    expect(result[1].presets.find(row => row.preset === 'cn_multi4')?.cumulative?.cap).toBeCloseTo(1.1 * 0.95 - 1)
    expect(result[1].universe.cumulative?.cap).toBeCloseTo(1.01 * 1.01 - 1)
    expect(result[1].universe.cumulative?.fromMonth).toBe('2026-12')
    expect(result[1].periodEnd).toBe('2027-01-31')
  })

  it('缺失的快照和未补记的月度收益均会中断累计', () => {
    const [first, second] = forwardTwoFixture.snapshots
    const third: ForwardSnapshot = {
      ...second,
      asof: '2027-01-29',
      frozenAt: '2027-01-29T08:00:00Z',
      realized: { ...second.realized!, periodEnd: '2027-02-26' },
    }
    for (const snapshots of [[third, first], [third, { ...second, realized: undefined }, first]]) {
      const [, latest] = realizedPerformance(snapshots)
      expect(latest.presets[0].cumulative).toEqual({ fromMonth: '2027-02', cap: -0.05, equal: 0.02 })
      expect(latest.universe.cumulative).toEqual({ fromMonth: '2027-02', cap: 0.01, equal: 0.02 })
    }
  })

  it('成本口径切换时预设和基准均重新累计', () => {
    const [first, second] = forwardTwoFixture.snapshots
    const [, latest] = realizedPerformance([first, { ...second, realized: { ...second.realized!, netOfCost: false } }])
    expect(latest.netOfCost).toBe(false)
    expect(latest.presets[0].cumulative).toEqual({ fromMonth: '2027-01', cap: -0.05, equal: 0.02 })
    expect(latest.universe.cumulative).toEqual({ fromMonth: '2027-01', cap: 0.01, equal: 0.02 })
  })

  it('个别预设断档和新预设加入时分别从有记录的月份起算', () => {
    const [first, second] = forwardTwoFixture.snapshots
    const third: ForwardSnapshot = {
      ...second,
      asof: '2027-01-29',
      frozenAt: '2027-01-29T08:00:00Z',
      realized: {
        ...second.realized!,
        periodEnd: '2027-02-26',
        byPreset: { ...second.realized!.byPreset, cn_pead2: { topCap: 0, topEw: 0 } },
      },
    }
    const [, middle, latest] = realizedPerformance([first, {
      ...second,
      realized: { ...second.realized!, byPreset: { cn_ep_ttm_neutral: { topCap: 0.08, topEw: 0.04 } } },
    }, third])
    expect(middle.presets[0].cumulative?.fromMonth).toBe('2027-01')
    expect(latest.presets).toHaveLength(1)
    expect(latest.presets[0].cumulative).toEqual({ fromMonth: '2027-02', cap: -0.05, equal: 0.02 })
    expect(latest.universe.cumulative?.fromMonth).toBe('2026-12')
  })

  it('按北京时间识别进入观察月才冻结的名单，回填月不进入累计', () => {
    const [first, second] = forwardTwoFixture.snapshots
    const [backfill, next] = realizedPerformance([{ ...first, frozenAt: '2026-11-30T16:00:00Z' }, second])
    expect(backfill.frozenBeforeMonth).toBe(false)
    expect(backfill.presets[0].monthCap).toBeCloseTo(0.1)
    expect(backfill.presets[0].cumulative).toBeNull()
    expect(backfill.universe.cumulative).toBeNull()
    expect(next.presets[0].cumulative?.fromMonth).toBe('2027-01')
    expect(next.universe.cumulative?.fromMonth).toBe('2027-01')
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

  it('以自然月计算观察月，支持跨年', () => {
    expect(nextCalendarMonth('2026-12-30')).toBe('2027-01')
  })
})
