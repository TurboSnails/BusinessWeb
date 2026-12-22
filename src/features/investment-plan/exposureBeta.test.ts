// 缺价个股按「宽基 × beta」近似：全部用合成价格，不读实时行情。
import { describe, expect, it } from 'vitest'
import { STRESS_SCENARIOS } from '../../data/stressScenarios'
import type { OwnSeries } from '../plan/stressTest'
import { BETA_CAP, BETA_CONSERVATIVE, BETA_FLOOR, estimateBeta, pairedWeeklyReturns, scaleByBeta } from './exposureBeta'
import { selectStress } from './exposure'
import { createEmptyPlan, type ResearchPosition } from './types'

const NOW = '2026-11-01T00:00:00.000Z'
/** 从某个周一开始的 n 个交易日（跳过周末） */
function tradingDays(start: string, n: number): string[] {
  const out: string[] = []
  for (let t = Date.parse(start); out.length < n; t += 86400000) {
    const dow = new Date(t).getUTCDay()
    if (dow !== 0 && dow !== 6) out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}
/** 基准每周末一次性变动，个股同一天变动 beta 倍：周收益严格成比例 */
function pair(weeks: number, beta: number): { bench: OwnSeries; stock: OwnSeries } {
  const dates = tradingDays('2024-01-01', (weeks + 1) * 5)
  let b = 100
  let s = 50
  const bench: number[] = []
  const stock: number[] = []
  dates.forEach((_, i) => {
    if (i % 5 === 4 && i > 4) {
      const r = 0.02 * Math.sin(i * 1.7)
      b *= 1 + r
      s *= 1 + beta * r
    }
    bench.push(b)
    stock.push(s)
  })
  return { bench: { dates, adjClose: bench }, stock: { dates, adjClose: stock } }
}
const row = (label: string, amount: string, code = 'XYZ', market: 'us' | 'hk' = 'us') => ({
  id: label, label, instrument: { market, code }, candidateRef: null,
  mark: { value: { currency: 'CNY', amount }, asOf: '2026-11-01', source: 'manual', verifiedAt: NOW },
  riskTags: [], exposure: { currency: null, market: null, sector: null }, holding: null,
}) as unknown as ResearchPosition
const plan = (...research: ResearchPosition[]) => ({ ...createEmptyPlan(NOW, 'p'), research })

describe('estimateBeta', () => {
  it('样本够：还原真实倍数，最多用 104 周', () => {
    const { bench, stock } = pair(150, 1.7)
    const b = estimateBeta(stock, bench)
    expect(b).toMatchObject({ basis: 'estimated', weeks: 104 })
    expect(b.beta).toBeCloseTo(1.7, 8)
  })
  it('上下限：低于 1 按 1，高于 3 按 3，原始估计仍保留', () => {
    const low = pair(80, 0.4)
    const high = pair(80, 5)
    expect(estimateBeta(low.stock, low.bench)).toMatchObject({ beta: BETA_FLOOR })
    expect(estimateBeta(low.stock, low.bench).raw).toBeCloseTo(0.4, 8)
    expect(estimateBeta(high.stock, high.bench)).toMatchObject({ beta: BETA_CAP })
  })
  it('26–51 周：不低于保守取值，估得更高才用估计值', () => {
    const calm = pair(30, 1.1)
    const wild = pair(30, 2.6)
    expect(estimateBeta(calm.stock, calm.bench)).toMatchObject({ beta: BETA_CONSERVATIVE, basis: 'short', weeks: 30 })
    expect(estimateBeta(wild.stock, wild.bench).beta).toBeCloseTo(2.6, 8)
  })
  it('不到 26 周、没有价格、没有基准：直接用保守取值', () => {
    const p = pair(25, 0.5)
    expect(estimateBeta(p.stock, p.bench)).toEqual({ beta: BETA_CONSERVATIVE, raw: null, weeks: 25, basis: 'default' })
    expect(estimateBeta(null, p.bench).beta).toBe(BETA_CONSERVATIVE)
    expect(estimateBeta(p.stock, null).beta).toBe(BETA_CONSERVATIVE)
  })
  it('停牌三周：这几周不用，复牌后的累计涨跌不当成一周', () => {
    const { bench, stock } = pair(80, 1.5)
    const keep = stock.dates.map((_, i) => i < 200 || i >= 215)
    const halted = { dates: stock.dates.filter((_, i) => keep[i]), adjClose: stock.adjClose.filter((_, i) => keep[i]) }
    expect(pairedWeeklyReturns(halted, bench)).toHaveLength(80 - 4)
    expect(estimateBeta(halted, bench).beta).toBeCloseTo(1.5, 8)
  })
  it('没走完的最近一周不用', () => {
    const { bench, stock } = pair(60, 1.5)
    const cut = (s: OwnSeries): OwnSeries => ({ dates: s.dates.slice(0, -2), adjClose: s.adjClose.slice(0, -2) })
    expect(pairedWeeklyReturns(cut(stock), cut(bench))).toHaveLength(59)
  })
})

describe('scaleByBeta', () => {
  it('逐期复利：1 倍原样；2 倍时 −10% 再 +10% 得 0.8 × 1.2', () => {
    const idx = [1, 0.9, 0.99]
    scaleByBeta(idx, 1).forEach((v, i) => expect(v).toBeCloseTo(idx[i], 12))
    const two = scaleByBeta(idx, 2)
    expect(two[1]).toBeCloseTo(0.8, 12)
    expect(two[2]).toBeCloseTo(0.8 * 1.2, 12)
  })
  it('单期跌幅放大后超过 100% 也不会变成负数', () => {
    expect(scaleByBeta([1, 0.5], 3)[1]).toBeGreaterThan(0)
  })
})

describe('selectStress 的两种口径', () => {
  const gfc = STRESS_SCENARIOS.findIndex(s => s.id === 'gfc2008')
  const spx = STRESS_SCENARIOS[gfc].series.sp500!
  const mdd = (v: readonly number[]): number => {
    let peak = 0
    return v.reduce((m, x) => { peak = Math.max(peak, x); return Math.max(m, 1 - x / peak) }, 0)
  }
  it('beta = 1：主口径与旧口径逐个窗口一致', () => {
    const { bench, stock } = pair(110, 1)
    const s = selectStress(plan(row('某股', '100.00')), () => stock, bench)!
    s.results.forEach((r, i) => {
      expect(r.maxDrawdown!).toBeCloseTo(s.baseline[i].maxDrawdown!, 10)
      expect(r.portfolioReturn!).toBeCloseTo(s.baseline[i].portfolioReturn!, 10)
    })
  })
  it('beta = 2：跌得更深，幅度等于指数逐期 2 倍复利；对照口径仍是指数本身', () => {
    const { bench, stock } = pair(110, 2)
    const s = selectStress(plan(row('某股', '100.00')), () => stock, bench)!
    const manual = [1]
    for (let i = 1; i < spx.length; i++) manual.push(manual[i - 1] * (1 + 2 * (spx[i] / spx[i - 1] - 1)))
    expect(s.results[gfc].maxDrawdown!).toBeCloseTo(mdd(manual), 8)
    expect(s.baseline[gfc].maxDrawdown!).toBeCloseTo(mdd(spx), 10)
    expect(s.results[gfc].maxDrawdown!).toBeGreaterThan(s.baseline[gfc].maxDrawdown!)
    expect(s.results[gfc].proxied).toEqual([['某股', '标普500']])
    expect(s.results[gfc].own).toEqual([])
  })
  it('有当时真实价格的个股不受影响，也不出现在倍数清单里', () => {
    const dates = tradingDays('2007-01-01', 5200)
    const real = { dates, adjClose: dates.map((_, i) => 100 * (1 + 0.3 * Math.sin(i / 40))) }
    const s = selectStress(plan(row('老股', '100.00')), () => real, real)!
    expect(s.results).toEqual(s.baseline)
    expect(s.betas).toEqual([])
  })
  it('样本不足走保守取值并标出；按恒生科技近似的用 1.5 倍', () => {
    const { bench, stock } = pair(10, 0.5)
    const s = selectStress(plan(row('新股', '100.00'), row('某港股', '100.00', '00001', 'hk')), r => (r.label === '新股' ? stock : null), bench)!
    expect(s.betas.map(b => [b.name, b.beta, b.basis])).toEqual([['新股', 2, 'default'], ['某港股', 1.5, 'default']])
  })
  it('配置类别本来就是宽基，不放大', () => {
    const core = { id: 'c', label: '股票类', targetBps: null, relativeBandBps: null, riskTags: [], holding: null, exposure: { currency: 'CNY', market: 'cn', sector: null }, mark: row('x', '100.00').mark }
    const s = selectStress({ ...plan(), core: [core] } as unknown as Parameters<typeof selectStress>[0])!
    expect(s.results).toEqual(s.baseline)
  })
})
