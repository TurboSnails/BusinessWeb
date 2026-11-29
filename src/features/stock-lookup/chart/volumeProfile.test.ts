import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BIN_COUNT,
  VOLUME_PROFILE_NOTE,
  binCountForHeight,
  computeVolumeProfile,
  expandValueArea,
  type ProfileBar,
} from './volumeProfile'

const sumOf = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

describe('binCountForHeight', () => {
  it('约每 8px 一档并夹紧在 [16, 60]，无高度时 40 档', () => {
    expect(binCountForHeight(0)).toBe(DEFAULT_BIN_COUNT)
    expect(binCountForHeight(Number.NaN)).toBe(DEFAULT_BIN_COUNT)
    expect(binCountForHeight(40)).toBe(16)
    expect(binCountForHeight(320)).toBe(40)
    expect(binCountForHeight(2000)).toBe(60)
  })
})

describe('computeVolumeProfile 分档', () => {
  it('空输入 / 零成交 / 非法档数', () => {
    expect(computeVolumeProfile([], 10).bins).toEqual([])
    expect(computeVolumeProfile([{ o: 1, h: 2, l: 1, c: 1.5, v: 10 }], 0).bins).toEqual([])
    const z = computeVolumeProfile([{ o: 1, h: 2, l: 1, c: 1.5, v: 0 }], 8)
    expect(z.totalVolume).toBe(0)
    expect(z.poc).toBeNull()
    expect(z.valueAreaLow).toBeNull()
    expect(z.note).toBe(VOLUME_PROFILE_NOTE)
  })

  it('按区间重叠比例均匀分配：单根 8→12 分 4 档，每档 1/4', () => {
    const r = computeVolumeProfile([{ o: 10, h: 12, l: 8, c: 11, v: 100 }], 4)
    expect(r.bins.map(b => b.low)).toEqual([8, 9, 10, 11])
    expect(r.bins[3].high).toBe(12)
    for (const b of r.bins) expect(b.total).toBeCloseTo(25)
    expect(r.totalVolume).toBe(100)
    // 收 > 开 → 全部计入上涨量
    expect(sumOf(r.bins.map(b => b.upVolume))).toBeCloseTo(100)
    expect(sumOf(r.bins.map(b => b.downVolume))).toBe(0)
  })

  it('部分覆盖的档按重叠长度分，不是按档数平分', () => {
    // 区间 0→10 分 10 档；第二根 0.5→2 覆盖档 0 一半、档 1 全部
    const bars: ProfileBar[] = [
      { o: 0, h: 10, l: 0, c: 10, v: 0.0001 }, // 只用来撑开价格范围
      { o: 2, h: 2, l: 0.5, c: 0.5, v: 30 },
    ]
    const r = computeVolumeProfile(bars, 10)
    expect(r.bins[0].downVolume).toBeCloseTo(10) // 0.5 / 1.5
    expect(r.bins[1].downVolume).toBeCloseTo(20) // 1.0 / 1.5
    expect(r.bins[2].downVolume).toBe(0)
  })

  it('成交量守恒，上涨 / 下跌按 收≥开 归属', () => {
    const bars: ProfileBar[] = [
      { o: 10, h: 11, l: 9, c: 10, v: 50 }, // 收 = 开 → 上涨
      { o: 11, h: 12, l: 10, c: 10.5, v: 70 }, // 下跌
      { o: 9.5, h: 10.2, l: 9.1, c: 10.1, v: 33 }, // 上涨
    ]
    const r = computeVolumeProfile(bars, 7)
    expect(sumOf(r.bins.map(b => b.total))).toBeCloseTo(153)
    expect(sumOf(r.bins.map(b => b.upVolume))).toBeCloseTo(83)
    expect(sumOf(r.bins.map(b => b.downVolume))).toBeCloseTo(70)
    for (const b of r.bins) expect(b.upVolume + b.downVolume).toBeCloseTo(b.total)
  })

  it('一字线整根进落点那一档；全部同价时只建一档', () => {
    const r = computeVolumeProfile([
      { o: 0, h: 4, l: 0, c: 1, v: 4 },
      { o: 2.5, h: 2.5, l: 2.5, c: 2.5, v: 40 },
    ], 4)
    expect(r.bins[2].total).toBeCloseTo(41)
    expect(r.pocIndex).toBe(2)

    const same = computeVolumeProfile([
      { o: 5, h: 5, l: 5, c: 5, v: 30 },
      { o: 5, h: 5, l: 5, c: 4.9, v: 70 },
    ], 10)
    expect(same.bins).toHaveLength(1)
    expect(same.poc).toBe(5)
    expect(same.valueAreaLow).toBe(5)
    expect(same.valueAreaHigh).toBe(5)
    expect(same.bins[0].upVolume).toBe(30)
    expect(same.bins[0].downVolume).toBe(70)
  })

  it('跳过非法 K 线（高 < 低、NaN、负量），不计入总量', () => {
    const r = computeVolumeProfile([
      { o: 1, h: 2, l: 1, c: 2, v: 10 },
      { o: 1, h: 0.5, l: 1, c: 1, v: 99 },
      { o: 1, h: Number.NaN, l: 1, c: 1, v: 99 },
      { o: 1, h: 2, l: 1, c: 1, v: -5 },
    ], 5)
    expect(r.totalVolume).toBe(10)
    expect(sumOf(r.bins.map(b => b.total))).toBeCloseTo(10)
  })
})

describe('POC 与 70% 价值区', () => {
  it('POC 取最大档，并列取较低价位', () => {
    const r = computeVolumeProfile([
      { o: 1, h: 2, l: 1, c: 2, v: 10 },
      { o: 3, h: 4, l: 3, c: 4, v: 10 },
    ], 4) // 档：1-1.75,1.75-2.5,2.5-3.25,3.25-4
    expect(r.pocIndex).toBe(0)
    expect(r.poc).toBeCloseTo(r.bins[0].mid)
  })

  it('每次并入较大的相邻档，直到 ≥70%', () => {
    // 档量：[5, 10, 40, 20, 25]，POC=2（40）
    // 第一步：下 10 vs 上 20 → 上（60）；第二步：下 10 vs 上 25 → 上（85 ≥ 70）
    expect(expandValueArea([5, 10, 40, 20, 25], 2)).toEqual([2, 4, 85])
    // 两侧相等时先并入下方
    expect(expandValueArea([0, 30, 40, 30, 0], 2)).toEqual([1, 2, 70])
    // 到边界后只能单边扩展
    expect(expandValueArea([50, 10, 10, 10, 20], 0)).toEqual([0, 2, 70])
    // POC 自己就够 70%
    expect(expandValueArea([5, 90, 5], 1)).toEqual([1, 1, 90])
  })

  it('价值区价格边界、覆盖比例与下标一致', () => {
    const bars: ProfileBar[] = [
      { o: 1, h: 1.1, l: 1, c: 1.05, v: 10 },
      { o: 2, h: 2.1, l: 2, c: 2.05, v: 100 },
      { o: 3, h: 3.1, l: 3, c: 2.9, v: 40 },
    ]
    const r = computeVolumeProfile(bars, 3)
    expect(r.totalVolume).toBe(150)
    expect(r.pocIndex).toBe(1)
    expect(r.valueAreaLowIndex).toBe(1)
    expect(r.valueAreaHighIndex).toBe(2)
    expect(r.valueAreaLow).toBeCloseTo(r.bins[1].low)
    expect(r.valueAreaHigh).toBeCloseTo(r.bins[2].high)
    expect(r.valueAreaVolume / r.totalVolume).toBeGreaterThanOrEqual(0.7)
    expect(r.poc! >= r.valueAreaLow! && r.poc! <= r.valueAreaHigh!).toBe(true)
  })

  it('随机样本：价值区 ≥70% 且去掉较大一端就不足 70%（最小性）', () => {
    let seed = 7
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    for (let k = 0; k < 20; k++) {
      const bars: ProfileBar[] = Array.from({ length: 60 }, () => {
        const mid = 50 + rnd() * 20
        const half = rnd() * 3
        return { o: mid, h: mid + half, l: mid - half, c: mid + (rnd() - 0.5), v: Math.round(rnd() * 1000) }
      })
      const r = computeVolumeProfile(bars, 40)
      const lo = r.valueAreaLowIndex!
      const hi = r.valueAreaHighIndex!
      const va = sumOf(r.bins.slice(lo, hi + 1).map(b => b.total))
      expect(va).toBeCloseTo(r.valueAreaVolume)
      expect(va / r.totalVolume).toBeGreaterThanOrEqual(0.7 - 1e-9)
      // 最后并入的一档是某一端；去掉较大的一端必然不足 70%
      if (hi > lo) {
        const bigEnd = Math.max(r.bins[lo].total, r.bins[hi].total)
        expect((va - bigEnd) / r.totalVolume).toBeLessThan(0.7)
      }
      expect(lo <= r.pocIndex! && r.pocIndex! <= hi).toBe(true)
    }
  })
})
