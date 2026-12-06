// @ts-ignore 测试在 Node 中运行
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bucketOf, bucketStat, capePercentile, type CapePoint } from './capeStats'

describe('CAPE 历史描述', () => {
  it('按估值档汇总此后 10 年回报，并把相隔超过 24 个月的月份分成不同时期', () => {
    const pts: CapePoint[] = [
      ['1929-01', 31, -0.02], ['1929-02', 32, -0.03], ['1950-01', 12, 0.1],
      ['1999-01', 40, 0.01], ['2000-06', 35, -0.01], ['2026-06', 39, null],
    ]
    const s = bucketStat(pts, 30, Infinity)
    expect(s.n).toBe(4)
    expect(s.median).toBeCloseTo(-0.015)
    expect(s.min).toBe(-0.03)
    expect(s.max).toBe(0.01)
    expect(s.episodes).toEqual([{ from: '1929-01', to: '1929-02' }, { from: '1999-01', to: '2000-06' }])
    expect(bucketOf(39)).toEqual([30, Infinity])
    expect(bucketOf(17)).toEqual([15, 20])
    expect(capePercentile(pts)).toBeCloseTo((5 / 6) * 100)
  })

  it('真实数据：CAPE 不低于 30 的月份只来自 1929 年前后与 1997–2002 年两段，此后 10 年实际回报中位为负', () => {
    const file = JSON.parse(readFileSync(resolve('public/data/us-cape-history.json'), 'utf8')) as { points: CapePoint[] }
    const s = bucketStat(file.points, 30, Infinity)
    expect(s.episodes.length).toBe(2)
    expect(s.episodes[0].from.startsWith('1929')).toBe(true)
    expect(s.median!).toBeLessThan(0)
    const cheap = bucketStat(file.points, 10, 15)
    expect(cheap.median!).toBeGreaterThan(s.median!)
  })
})
