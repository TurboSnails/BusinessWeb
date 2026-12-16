import { describe, expect, it } from 'vitest'
import { allocateTargets, weeklyStats } from './ownerKelly'

describe('模拟组合的冻结周样本', () => {
  it('每周只取末次收盘，剔除平周，不用截止日之后的数据', () => {
    const result = weeklyStats({
      dates: ['2026-01-01','2026-01-02','2026-01-09','2026-01-16','2026-01-23','2026-01-30'],
      adjClose: [1000,100,120,120,108,200],
    }, '2026-01-23')
    expect(result).toMatchObject({ wins: 1, losses: 1 })
    expect(result.gain).toBeCloseTo(.2)
    expect(result.loss).toBeCloseTo(.1)
  })
  it.each([.40, .45])('按组内比例 %s 合成每周收益后再统计，拒绝交易日错位', weight => {
    const dates = ['2026-01-02', '2026-01-09', '2026-01-16']
    const first = { dates, adjClose: [100, 120, 96] }
    const series = { dates, adjClose: [100, 90, 99] }
    const result = weeklyStats(first, dates[2], { series, weight })
    expect(result.gain).toBeCloseTo(.2 * (1 - weight) - .1 * weight)
    expect(result.loss).toBeCloseTo(result.gain)
    expect(() => weeklyStats(first, dates[2], { series: { ...series, dates: dates.slice(1) }, weight })).toThrow('未对齐')
  })
  it('半凯利只决定档位，同档采用同一比例，手动指定档位也使用该档比例', () => {
    const sample = { gain: .02, loss: .02 }
    const sizes = allocateTargets([
      { ...sample, wins: 56, losses: 44 }, { ...sample, wins: 57, losses: 43 },
      { ...sample, wins: 60, losses: 40 }, { ...sample, wins: 56, losses: 44, manualTier: 2 },
    ])
    expect(sizes.map(s => s.target)).toEqual([7, 7, 10, 10])
    expect(sizes[0].halfKelly).not.toBe(sizes[1].halfKelly)
  })

  it('同主题各仓独立定额，仍遵守单仓限制和可用本金', () => {
    const stats = { wins: 3, losses: 2, gain: .03, loss: .02, theme: '芯片' }
    const bad = { ...stats, wins: 1, losses: 9 }
    const sizes = allocateTargets([{ ...bad, manualTier: 1 }, stats, stats, bad])
    expect(sizes.map(s => s.target)).toEqual([15, 15, 15, 0])
    expect(sizes[0].halfKelly).toBe(0)
    expect(sizes[1].halfKelly).toBeCloseTo(1/6)
    expect(() => allocateTargets([{ ...bad, manualTier: 6 }])).toThrow('档位')
    expect(() => allocateTargets(Array(9).fill(stats))).toThrow('可用本金')
  })
})
