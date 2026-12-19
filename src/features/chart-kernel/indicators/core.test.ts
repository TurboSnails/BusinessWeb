// design 第 4.1 节「逐值单测用例」：手算可复核，误差 ≤ 1e-6。横盘、近似横盘（HHV − LLV ≤ 1e−9）、无量单列。
import { describe, expect, it } from 'vitest'
import { atr, boll, ema, hasNoVolume, kdj, macd, obv, rsi, sma, vwap } from './core'
import type { KBar } from './types'
import { screener } from '../__fixtures__/screenerLib'

const C = [10, 11, 10.5, 11.5, 12, 11]
const H = [10.5, 11.2, 11, 11.8, 12.3, 11.6]
const L = [9.8, 10.4, 10.2, 10.6, 11.4, 10.9]
const V = [100, 200, 0, 150, 300, 250]
const BARS: KBar[] = C.map((c, i) => ({ t: 1700000000 + i * 86400, o: c, h: H[i], l: L[i], c, v: V[i] }))

function expectSeries(actual: readonly (number | null)[], expected: readonly (number | null)[], tol = 1e-6): void {
  expect(actual).toHaveLength(expected.length)
  expected.forEach((e, i) => {
    if (e == null) expect(actual[i], `下标 ${i}`).toBeNull()
    else {
      expect(actual[i], `下标 ${i}`).not.toBeNull()
      expect(Math.abs((actual[i] as number) - e), `下标 ${i}：${actual[i]} vs ${e}`).toBeLessThanOrEqual(tol)
    }
  })
}

describe('逐值用例（6 根）', () => {
  it('sma(C,3)', () => expectSeries(sma(C, 3), [null, null, 10.5, 11, 11.333333, 11.5]))

  it('ema(C,3) 工作台口径：前 2 根为 null，第 3 根取 SMA 初值', () => {
    expectSeries(ema(C, 3), [null, null, 10.5, 11, 11.5, 11.25])
  })

  it('对照：选股库 ema 首值取 X₀，与工作台口径不同是预期（CHT-6 才统一）', () => {
    expectSeries([...screener.ema(C, 3)], [10, 10.5, 10.5, 11, 11.5, 11.25])
    expect(ema(C, 3)[0]).toBeNull()
  })

  it('macd(C,2,3,2)：DIF / DEA / 柱（柱 = DIF − DEA，不乘 2）', () => {
    const m = macd(C, 2, 3, 2)
    expectSeries(m.map(x => x.dif), [null, null, 0, 0.166667, 0.222222, -0.009259])
    expectSeries(m.map(x => x.dea), [null, null, null, 0.083333, 0.175926, 0.052469])
    expectSeries(m.map(x => x.hist), [null, null, null, 0.083333, 0.046296, -0.061728])
  })

  it('rsi(C,3)：下标 1 起有值，没有 n 根预热', () => {
    expectSeries(rsi(C, 3), [null, 100, 80, 87.5, 90.243902, 54.411765])
  })

  it('boll(C,3,2)：样本标准差', () => {
    const b = boll(C, 3, 2)
    expectSeries(b.upper, [null, null, 11.5, 12, 12.860859, 12.5])
    expectSeries(b.lower, [null, null, 9.5, 10, 9.805808, 10.5])
    expectSeries(b.mid, [null, null, 10.5, 11, 11.333333, 11.5])
  })

  it('kdj(H,L,C,3,3,3)：第 0 根起有值', () => {
    const r = kdj(H, L, C, 3, 3, 3)
    expectSeries(r.k, [42.857143, 57.142857, 54.761905, 63.59127, 70.965608, 55.153543])
    expectSeries(r.d, [47.619048, 50.793651, 52.116402, 55.941358, 60.949442, 59.017475])
    expectSeries(r.j, [33.333333, 69.84127, 60.05291, 78.891093, 90.997942, 47.425678])
  })

  it('atr(H,L,C,3)', () => expectSeries(atr(BARS, 3), [null, null, 0.9, 1.033333, 0.988889, 1.025926]))

  it('obv(C,V)：第 3 根 v = 0、收跌，加减 0', () => expectSeries(obv(BARS), [0, 200, 200, 350, 650, 400]))
})

describe('横盘与近似横盘（容差 1e−9，与 scripts/ths-screener-lib.mjs 的 EPS 相同）', () => {
  it('横盘 rsi([5,5,5],3) 全为 null', () => expectSeries(rsi([5, 5, 5], 3), [null, null, null]))

  it('横盘 kdj：三根 H = L = C = 5，K、D、J 全为 50（RSV 沿用初值）', () => {
    const r = kdj([5, 5, 5], [5, 5, 5], [5, 5, 5], 3, 3, 3)
    expectSeries(r.k, [50, 50, 50])
    expectSeries(r.d, [50, 50, 50])
    expectSeries(r.j, [50, 50, 50])
  })

  it('近似横盘 kdj：一根 H = C = 1 + 5e−10、L = 1 → K = D = J = 50，不是 66.666667', () => {
    const r = kdj([1 + 5e-10], [1], [1 + 5e-10], 3, 3, 3)
    expect(r.k[0]).toBeCloseTo(50, 9)
    expect(r.d[0]).toBeCloseTo(50, 9)
    expect(r.j[0]).toBeCloseTo(50, 9)
    expect(Math.abs(r.k[0] - 66.666667)).toBeGreaterThan(1)
  })

  it('近似横盘后突破：第 0 根 K = 50；第 1 根 RSV = 100，K = 66.666667、D = 55.555556、J = 88.888889', () => {
    const r = kdj([1 + 5e-10, 2], [1, 1], [1 + 5e-10, 2], 3, 3, 3)
    expectSeries(r.k, [50, 66.666667])
    expectSeries(r.d, [50, 55.555556])
    expectSeries(r.j, [50, 88.888889])
  })

  it('近似横盘 rsi([1, 1+5e−10, 1],3) 全为 null（all ≤ 1e−9）', () => {
    expectSeries(rsi([1, 1 + 5e-10, 1], 3), [null, null, null])
  })
})

describe('无量', () => {
  const flatVol = (v: number[]): KBar[] => v.map((x, i) => ({ t: 1700000000 + i * 60, o: 10, h: 10 + i, l: 9, c: 10 + i * 0.5, v: x }))

  it('hasNoVolume：整段 v 全为 0 才算无量', () => {
    expect(hasNoVolume(flatVol([0, 0, 0]))).toBe(true)
    expect(hasNoVolume(flatVol([0, 5, 0]))).toBe(false)
    expect(hasNoVolume([])).toBe(false)
  })

  it('obv：全为 0 时一直是 0', () => expectSeries(obv(flatVol([0, 0, 0])), [0, 0, 0]))

  it('vwap：v = 0 的根不计入，当段第一根 v > 0 之前为 null；按日期分段重置', () => {
    const bars: KBar[] = [
      { t: 0, o: 1, h: 3, l: 1, c: 2, v: 0 },
      { t: 60, o: 1, h: 3, l: 1, c: 2, v: 10 }, // 典型价 2
      { t: 120, o: 1, h: 6, l: 3, c: 3, v: 30 }, // 典型价 4
      { t: 86400, o: 1, h: 9, l: 9, c: 9, v: 5 }, // 新的一天：重置
    ]
    expectSeries(vwap(bars), [null, 2, 3.5, 9])
    expectSeries(vwap(bars.map(b => ({ ...b, v: 0 }))), [null, null, null, null])
  })

  it('vwap 用交易所当地日期分段（dayKey）', () => {
    const bars: KBar[] = [
      { t: 0, o: 1, h: 2, l: 2, c: 2, v: 1 },
      { t: 86400, o: 1, h: 4, l: 4, c: 4, v: 1 },
    ]
    expectSeries(vwap(bars, () => 'same-day'), [2, 3])
  })
})
