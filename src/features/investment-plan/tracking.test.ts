import { describe, expect, it } from 'vitest'
import type { PriceSeries } from './modelPortfolio'
import { alignToCalendar, annualize, CASH_LABEL, computeTracking, isCashRow, maxDrawdown, trackInputs, type TrackPosition } from './tracking'
import type { ResearchPosition } from './types'

// 手算样例（虚构价格）：三个美股交易日，2026-01-03/04 是周末
const ser = (pairs: [string, number][]): PriceSeries => ({ dates: pairs.map(p => p[0]), adjClose: pairs.map(p => p[1]) })
const D = ['2026-01-02', '2026-01-05', '2026-01-06']
const BOOK: Record<string, PriceSeries> = {
  QQQ: ser([[D[0], 100], [D[1], 110], [D[2], 99]]),
  SPY: ser([[D[0], 50], [D[1], 50], [D[2], 55]]),
  ZZAA: ser([[D[0], 10], [D[1], 12], [D[2], 11]]),
  // 7 天序列：周末有价；01-05 缺，沿用前一天（周日 01-04）的收盘
  'BTC-USD': ser([[D[0], 1000], ['2026-01-03', 1100], ['2026-01-04', 1200], [D[2], 1200]]),
  ZZLATE: ser([[D[1], 5], [D[2], 6]]),
}
const pos = (id: string, symbol: string | null, shares: number, asOf: string | null = D[0]): TrackPosition => ({ id, label: id, symbol, shares, asOf })

describe('alignToCalendar', () => {
  it('7 天序列对齐到美股交易日：取同一天收盘（周末的价不用），缺的沿用前一天，早于首日为 null', () => {
    expect(alignToCalendar(BOOK['BTC-USD'], D)).toEqual([1000, 1200, 1200])
    expect(alignToCalendar(BOOK.ZZLATE, D)).toEqual([null, 5, 6])
  })
})

describe('computeTracking', () => {
  it('买入持有净值与基准按同样本金缩放（手算）', () => {
    const r = computeTracking({ positions: [pos('aa', 'ZZAA', 10), pos('btc', 'BTC-USD', 0.5)], cashUsd: 100, book: BOOK })
    if (r.state !== 'ok') throw new Error(r.state)
    expect(r.dates).toEqual(D)
    // 100 + 10×10 + 0.5×1000 = 700；100 + 120 + 600 = 820；100 + 110 + 600 = 810
    expect(r.nav).toEqual([700, 820, 810])
    expect(r.capital).toBe(700)
    expect(r.bench.QQQ.map(v => +v.toFixed(6))).toEqual([700, 770, 693])
    expect(r.bench.SPY.map(v => +v.toFixed(6))).toEqual([700, 700, 770])
    const s = r.summary!
    expect(s.portfolio.totalReturn).toBeCloseTo(810 / 700 - 1, 12)
    expect(s.bench.QQQ.totalReturn).toBeCloseTo(-0.01, 12)
    expect(s.portfolio.totalReturn - s.bench.QQQ.totalReturn).toBeCloseTo(0.1671428571, 9)
    expect(s.portfolio.drawdown).toEqual({ depth: 810 / 820 - 1, peak: D[1], trough: D[2] })
    expect(s.portfolio.annualized).toBeNull()
    const aa = r.rows.find(x => x.id === 'aa')!
    const btc = r.rows.find(x => x.id === 'btc')!
    expect(aa).toMatchObject({ p0: 10, p1: 11, v0: 100, v1: 110 })
    expect(aa.w0).toBeCloseTo(100 / 700, 12)
    expect(aa.w1).toBeCloseTo(110 / 810, 12)
    expect(aa.contrib).toBeCloseTo(10 / 700, 12)
    expect(btc.ret).toBeCloseTo(0.2, 12)
    // 各条贡献相加 = 组合收益（现金贡献 0）
    expect(aa.contrib + btc.contrib).toBeCloseTo(s.portfolio.totalReturn, 12)
    expect(r.cappedBy).toBeNull()
  })

  it('没价格、起点还没上市的排除并注明；自选起点落在周末顺延到下一个交易日', () => {
    const r = computeTracking({
      positions: [pos('aa', 'ZZAA', 10), pos('na', 'ZZNA', 3), pos('hk', null, 100), pos('late', 'ZZLATE', 1)],
      cashUsd: 0,
      book: BOOK,
    })
    if (r.state !== 'ok') throw new Error(r.state)
    expect(r.rows.map(x => x.id)).toEqual(['aa'])
    expect(r.excluded).toEqual([
      { id: 'na', label: 'na', reason: 'no-price' },
      { id: 'hk', label: 'hk', reason: 'no-price' },
      { id: 'late', label: 'late', reason: 'no-start-price' },
    ])
    const weekend = computeTracking({ positions: [pos('aa', 'ZZAA', 10), pos('late', 'ZZLATE', 1)], cashUsd: 0, book: BOOK, start: '2026-01-03' })
    if (weekend.state !== 'ok') throw new Error(weekend.state)
    expect(weekend.start).toBe(D[1])
    expect(weekend.defaultStart).toBe(D[0])
    expect(weekend.nav).toEqual([125, 116])
  })

  it('默认起点 = 各行估值日里最早的一天；某只价格没更新时整体截在那天', () => {
    const book = { ...BOOK, ZZAA: ser([[D[0], 10], [D[1], 12]]) }
    const r = computeTracking({ positions: [pos('aa', 'ZZAA', 1, D[1])], cashUsd: 0, book })
    if (r.state !== 'ok') throw new Error(r.state)
    expect(r.start).toBe(D[1])
    expect(r.dates).toEqual([D[1]])
    expect(r.summary).toBeNull()
    expect(r.cappedBy).toBe(D[1])
  })

  it('缺基准、没有可算的持仓', () => {
    expect(computeTracking({ positions: [pos('aa', 'ZZAA', 1)], cashUsd: 0, book: { ZZAA: BOOK.ZZAA } })).toEqual({ state: 'no-benchmark', missing: ['QQQ', 'SPY'] })
    expect(computeTracking({ positions: [pos('na', 'ZZNA', 1)], cashUsd: 0, book: BOOK }).state).toBe('no-positions')
  })
})

describe('统计与输入', () => {
  it('最大回撤与年化（满一年才算）', () => {
    expect(maxDrawdown(['a', 'b', 'c', 'd'], [100, 120, 90, 130])).toEqual({ depth: -0.25, peak: 'b', trough: 'c' })
    expect(annualize(0.1, '2026-01-01', '2026-06-30')).toBeNull()
    expect(annualize(0.21, '2024-01-01', '2026-01-01')).toBeCloseTo(1.21 ** (365.25 / 731) - 1, 12)
  })

  it('trackInputs：有份额的行 + 美元现金行；比特币行对到 BTC-USD；没份额的列出', () => {
    const base = { mark: { value: null, asOf: null, source: 'manual' as const, verifiedAt: null }, candidateRef: null, riskTags: [], exposure: { currency: null, market: null, sector: null } }
    const fx = { rate: '7.1', asOf: D[0], source: 'cfets-ccpr' as const }
    const rows: ResearchPosition[] = [
      { ...base, id: 'a', label: 'ZZAA 样例', instrument: { market: 'us', code: 'ZZAA' }, holding: { currency: 'USD', amount: null, cost: '100.00', shares: '10', fx: null } },
      { ...base, id: 'b', label: 'BTC', instrument: null, holding: { currency: 'USD', amount: null, cost: null, shares: '0.5', fx: null } },
      { ...base, id: 'c', label: CASH_LABEL, instrument: null, holding: { currency: 'USD', amount: '250.50', cost: '250.50', shares: null, fx } },
      { ...base, id: 'd', label: 'ZZBB 没份额', instrument: { market: 'us', code: 'ZZBB' }, holding: null },
    ]
    expect(isCashRow(rows[2])).toBe(true)
    expect(isCashRow(rows[1])).toBe(false)
    const t = trackInputs(rows)
    expect(t.positions.map(p => [p.id, p.symbol, p.shares])).toEqual([['a', 'ZZAA', 10], ['b', 'BTC-USD', 0.5]])
    expect(t.cashUsd).toBe(250.5)
    expect(t.noShares).toEqual(['ZZBB 没份额'])
  })
})

describe('没有估值日', () => {
  it('有价格的持仓都没估值日、又没选起点：no-start；选了起点照常算', () => {
    const p = [{ id: 'aa', label: 'aa', symbol: 'ZZAA', shares: 1, asOf: null }]
    expect(computeTracking({ positions: p, cashUsd: 0, book: BOOK }).state).toBe('no-start')
    expect(computeTracking({ positions: p, cashUsd: 0, book: BOOK, start: D[0] }).state).toBe('ok')
  })
})
