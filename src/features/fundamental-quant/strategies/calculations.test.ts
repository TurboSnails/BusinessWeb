import { describe, expect, it } from 'vitest'
import {
  annualReturns, comparisonGroups, cumulativeReturns, drawdownSeries, periodStats,
  relativeDrawdownSeries, splitAt2017, worstDrawdown,
} from './calculations'
import { makeItem, makeStats, testSeries } from '../evidence/__fixtures__/evidence'

const { date } = testSeries

describe('策略回测序列计算', () => {
  it('累计净值和绝对回撤从初始资金 1 开始', () => {
    expect(cumulativeReturns(date.slice(0, 2), [0.1, -0.2]).map(point => point.value)).toEqual([1.1, 0.8800000000000001])
    const result = drawdownSeries(date, [-0.1, 0.2, -0.1])
    expect(result[0].value).toBeCloseTo(-0.1)
    expect(result[1].value).toBeCloseTo(0)
    expect(result[2].value).toBeCloseTo(-0.1)
  })

  it('相对回撤基于相对净值，年化按实际月数计算', () => {
    const dates = date.slice(0, 2)
    const relative = relativeDrawdownSeries(dates, [0.1, -0.1], [0, 0])
    expect(worstDrawdown(relative)).toBeCloseTo(0.99 / 1.1 - 1)
    const result = periodStats(dates, [0.1, -0.1])
    expect(result.annualized).toBeCloseTo(Math.pow(0.99, 6) - 1)
    expect(result.maxDrawdown).toBeCloseTo(-0.1)
  })

  it('2017 年前和 2017 年起分别结算，并从各段期初起算回撤', () => {
    const result = splitAt2017(date, [0.3, -0.2, -0.1])
    expect(result.before.maxDrawdown).toBeCloseTo(-0.2)
    expect(result.since.maxDrawdown).toBeCloseTo(-0.1)
  })

  it('按年分组复利，保留未满全年的区间', () => {
    const result = annualReturns(date, [0.1, 0.1, -0.1], [0.05, 0.05, 0])
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({ firstMonth: '2016-11', lastMonth: '2016-12', months: 2 })
    expect(result[0].top).toBeCloseTo(0.21)
    expect(result[0].universe).toBeCloseTo(0.1025)
    expect(result[1].top).toBeCloseTo(-0.1)
  })

  it('拒绝缺月、缺值、重复月份、无法配对的长度和为零的相对基准', () => {
    expect(cumulativeReturns([date[0], date[2]], [0.1, -0.2])).toEqual([])
    expect(cumulativeReturns([date[0], '2016-11-29'], [0.1, 0.1])).toEqual([])
    expect(cumulativeReturns(date, [0.1, 0.2])).toEqual([])
    expect(periodStats(date, [0.1, null, 0]).maxDrawdown).toBeNull()
    expect(worstDrawdown(relativeDrawdownSeries(date, [0.1, 0, 0], [0, -1, 0]))).toBeNull()
    expect(worstDrawdown(relativeDrawdownSeries(date, [0.1, 0, 0], [0, null, 0]))).toBeNull()
    expect(annualReturns(date, [0.1, null, 0], [0, 0, 0])[0]).toMatchObject({ top: null, universe: 0 })
  })

  it('仅在配置、数据快照、日期及逐月基准均一致时共用基准', () => {
    const base = makeItem('a', '甲')
    const peer = makeItem('b', '乙', { series: { ...testSeries, topCap: [0.2, 0.2, 0] } })
    const shifted = makeItem('c', '丙', { series: { ...testSeries, date: ['2016-12-31', '2017-01-31', '2017-02-28'] } })
    const differentBenchmark = makeItem('d', '丁', { series: { ...testSeries, univCap: [0, 0, 0] } })
    const differentConfig = makeItem('e', '戊', { explore: makeStats({ configHash: 'x' }) })
    const differentSnapshot = makeItem('f', '己', { explore: makeStats({ dataSnapshot: '其他快照' }) })
    expect(comparisonGroups([base, peer, shifted, differentBenchmark, differentConfig, differentSnapshot])
      .map(group => group.map(item => item.key))).toEqual([['a', 'b'], ['c'], ['d'], ['e'], ['f']])
  })
})
