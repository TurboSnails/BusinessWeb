import { describe, expect, it } from 'vitest'
import { annualReturns, cumulativeReturns, drawdownSeries, periodStats, relativeDrawdownSeries, splitAt2017 } from './calculations'
import { makeItem, testSeries } from '../evidence/__fixtures__/evidence'

describe('策略回测序列计算', () => {
  it('累计净值和绝对回撤从初始资金 1 开始', () => {
    expect(cumulativeReturns(['a', 'b'], [0.1, -0.2]).map(point => point.value)).toEqual([1.1, 0.8800000000000001])
    const result = drawdownSeries(['a', 'b', 'c'], [-0.1, 0.2, -0.1])
    expect(result[0].value).toBeCloseTo(-0.1)
    expect(result[1].value).toBeCloseTo(0)
    expect(result[2].value).toBeCloseTo(-0.1)
  })

  it('超额回撤基于相对净值，年化按实际月数计算', () => {
    const relative = relativeDrawdownSeries(['a', 'b'], [0.1, -0.1], [0, 0])
    expect(relative[1].value).toBeCloseTo(0.99 / 1.1 - 1)
    const result = periodStats(['a', 'b'], [0.1, -0.1], [0, 0])
    expect(result.months).toBe(2)
    expect(result.annualized).toBeCloseTo(Math.pow(0.99, 6) - 1)
    expect(result.maxDrawdown).toBeCloseTo(-0.1)
    expect(result.excessDrawdown).toBeCloseTo(0.99 / 1.1 - 1)
  })

  it('2017 年前和 2017 年起分段不混用月份', () => {
    const item = makeItem('test', '测试', { kind: 'preset', series: testSeries })
    const result = splitAt2017(item)
    expect(result.before.months).toBe(2)
    expect(result.since.months).toBe(1)
  })

  it('按年收益先按月复利', () => {
    const result = annualReturns(['2016-11-30', '2016-12-31', '2017-01-31'], [0.1, 0.1, -0.1], [0.05, 0.05, 0])
    expect(result).toHaveLength(2)
    expect(result[0].top).toBeCloseTo(0.21)
    expect(result[0].universe).toBeCloseTo(0.1025)
    expect(result[1].top).toBeCloseTo(-0.1)
  })
})
