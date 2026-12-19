// design 第 6 节指标正确性第 2 条：3 组固定种子合成日线（不含任何真实行情）。
// - RSI(14)、BOLL(20,2)、KDJ(9,3,3) 与 scripts/ths-screener-lib.mjs 对同一数组逐值一致（误差 ≤ 1e-9，NaN 对 null）；
// - SMA、EMA、MACD 与 CHT-1 抽取前的 indicators.ts（冻结副本）输出完全相同。
import { describe, expect, it } from 'vitest'
import * as legacy from '../__fixtures__/legacyIndicators'
import { nanToNull, screener } from '../__fixtures__/screenerLib'
import { SYNTHETIC_SETS, syntheticBars } from '../__fixtures__/synthetic'
import { boll, commonMaCrosses, ema, kdj, macd, rsi, sma, volumeSpikes } from '..'

function expectClose(actual: readonly (number | null)[], expected: readonly (number | null)[], tol = 1e-9): void {
  expect(actual.length).toBe(expected.length)
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i], e = expected[i]
    if (e == null || a == null) {
      if (a !== e) throw new Error(`下标 ${i}：kernel ${a}，选股库 ${e}`)
      continue
    }
    if (Math.abs(a - e) > tol) throw new Error(`下标 ${i}：kernel ${a}，选股库 ${e}`)
  }
}

describe('合成夹具本身', () => {
  it('3 组、各 ≥ 300 根，含横盘、近似横盘、零成交量段与缺口；同一种子可复现', () => {
    expect(SYNTHETIC_SETS).toHaveLength(3)
    for (const { bars } of SYNTHETIC_SETS) {
      expect(bars.length).toBeGreaterThanOrEqual(300)
      expect(bars.some(b => b.h === b.l)).toBe(true)
      expect(bars.some(b => b.h - b.l > 0 && b.h - b.l <= 1e-9)).toBe(true)
      expect(bars.some(b => b.v === 0)).toBe(true)
      expect(bars.some((b, i) => i > 0 && b.l > bars[i - 1].h)).toBe(true)
    }
    expect(syntheticBars({ seed: 1, count: 320 })).toEqual(SYNTHETIC_SETS[0].bars)
  })
})

describe.each(SYNTHETIC_SETS)('$name', ({ bars }) => {
  const c = bars.map(b => b.c), h = bars.map(b => b.h), l = bars.map(b => b.l), v = bars.map(b => b.v)

  it('RSI(14) 与选股库逐值一致；下标 1 起有值', () => {
    const k = rsi(c, 14)
    expectClose(k, nanToNull(screener.rsi(c, 14)))
    expect(k[0]).toBeNull()
    expect(k[1]).not.toBeNull()
  })

  it('BOLL(20,2) 与选股库逐值一致', () => {
    const k = boll(c, 20, 2)
    const s = screener.boll(c, 20, 2)
    expectClose(k.mid, nanToNull(s.mid))
    expectClose(k.upper, nanToNull(s.up))
    expectClose(k.lower, nanToNull(s.lo))
  })

  it('KDJ(9,3,3) 与选股库逐值一致；下标 0 起有值；近似横盘段 RSV 沿用上一值', () => {
    const k = kdj(h, l, c, 9, 3, 3)
    const s = screener.kdj(h, l, c, 9)
    expectClose(k.k, nanToNull(s.k))
    expectClose(k.d, nanToNull(s.d))
    expectClose(k.j, nanToNull(s.j))
    expect(k.k.every(x => Number.isFinite(x))).toBe(true)
  })

  it('SMA、EMA、MACD 与抽取前完全相同（toEqual，不放宽误差）', () => {
    for (const p of [5, 10, 20, 60, 120, 250]) {
      expect(sma(c, p)).toEqual(legacy.sma(c, p))
      expect(ema(c, p)).toEqual(legacy.ema(c, p))
    }
    expect(macd(c)).toEqual(legacy.macd(c))
    expect(macd(c, 6, 13, 5)).toEqual(legacy.macd(c, 6, 13, 5))
  })

  it('MACD(12,26,9)：DEA 前 33 根为 null', () => {
    const m = macd(c)
    expect(m.slice(0, 33).every(x => x.dea == null)).toBe(true)
    expect(m[33].dea).not.toBeNull()
  })

  it('常见指标（金叉死叉、放量）与抽取前相同', () => {
    expect(commonMaCrosses(c, [5, 10, 20, 60])).toEqual(legacy.commonMaCrosses(c, [5, 10, 20, 60]))
    expect(volumeSpikes(v, 20, 2)).toEqual(legacy.volumeSpikes(v, 20, 2))
  })
})
