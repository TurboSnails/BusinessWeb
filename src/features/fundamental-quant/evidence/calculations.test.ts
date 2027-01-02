import { describe, expect, it } from 'vitest'
import { annualExcess, cumulativeReturns, evidenceConclusion, relativeExcessDrawdown, rollingMean } from './calculations'
import { makeItem, makeStats } from './__fixtures__/evidence'

describe('因子证据序列计算', () => {
  it('累计净值按月复利', () => {
    expect(cumulativeReturns(['2016-11-30', '2016-12-31'], [0.1, -0.05]).map(point => point.value))
      .toEqual([1.1, 1.045])
  })

  it('相对超额回撤用组合净值与基准净值之比计算，并包含初始净值高点', () => {
    const points = relativeExcessDrawdown(['a', 'b'], [0.1, -0.2], [0, 0])
    expect(points[0].value).toBe(0)
    expect(points[1].value).toBeCloseTo(0.88 / 1.1 - 1)
  })

  it('滚动 RankIC 满 12 个月才出第一个值', () => {
    const values = Array.from({ length: 13 }, (_, index) => index + 1)
    const result = rollingMean(values.map(String), values)
    expect(result.slice(0, 11)).toEqual(Array(11).fill(null))
    expect(result[11]).toBe(6.5)
    expect(result[12]).toBe(7.5)
  })

  it('滚动窗口跳过空值，但有效值不足 6 个时仍为空', () => {
    const dates = Array.from({ length: 12 }, (_, index) => String(index))
    expect(rollingMean(dates, [null, null, null, null, null, null, null, 1, 1, 1, 1, 1])[11]).toBeNull()
    expect(rollingMean(dates, [null, null, null, null, null, null, 1, 2, 3, 4, 5, 6])[11]).toBe(3.5)
  })

  it('按年先复利再计算组合减基准', () => {
    const result = annualExcess(['2016-11-30', '2016-12-31', '2017-01-31'], [0.1, 0.1, 0.2], [0.05, 0.05, 0.1])
    expect(result.map(item => item.year)).toEqual(['2016', '2017'])
    expect(result[0]).toMatchObject({ firstMonth: '2016-11', lastMonth: '2016-12', months: 2 })
    expect(result[0].top).toBeCloseTo(0.21)
    expect(result[0].universe).toBeCloseTo(0.1025)
    expect(result[0].excess).toBeCloseTo(0.1075)
    expect(result[1].excess).toBeCloseTo(0.1)
  })

  it('读者结论由实际 t 值和判定生成，缺失主口径 t 不当作显著', () => {
    const text = evidenceConclusion([
      makeItem('a', '价值甲', { explore: makeStats({ rankIcT: 4.2, tmuCapT: null }) }),
      makeItem('b', '惊喜乙', { group: '盈余惊喜', verdict: 'lockbox_pending' }),
    ])
    expect(text).toContain('4.2–4.2')
    expect(text).toContain('1 个单因子的 |t| < 2，另有 1 个缺少 t 值')
    expect(text).toContain('锁箱待确认')
  })

  it('结论直接列出主口径达标因子名、个数和未达标个数', () => {
    const text = evidenceConclusion([
      makeItem('a', '价值甲', { explore: makeStats({ tmuCapT: 1.9 }) }),
      makeItem('b', '盈余惊喜', { group: '盈余惊喜', explore: makeStats({ tmuCapT: 2.615 }) }),
      makeItem('c', '营收惊喜', { group: '盈余惊喜', explore: makeStats({ tmuCapT: -2.413 }) }),
    ])
    expect(text).toContain('t ≥ 2 的有盈余惊喜。')
    expect(text).toContain('营收惊喜的 t ≤ −2，方向与预期相反')
    expect(text).toContain('1 个单因子的 |t| < 2')
  })
})
