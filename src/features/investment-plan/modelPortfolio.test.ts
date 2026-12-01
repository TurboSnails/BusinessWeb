import { describe, expect, it } from 'vitest'
import {
  costCentsOf,
  latestCommonDate,
  parseCapital,
  planAllocation,
  priceOn,
  priceToRational,
  sharesFor,
  usdText,
  type PriceSeries,
} from './modelPortfolio'

// 虚构价格：只用来验算股数、成本与剩余现金，不对应真实行情
const ser = (pairs: [string, number][]): PriceSeries => ({ dates: pairs.map(p => p[0]), adjClose: pairs.map(p => p[1]) })
const DAY = '2026-11-27'
const BOOK: Record<string, PriceSeries> = {
  MSFT: ser([['2026-11-26', 400], [DAY, 412.35]]),
  GOOGL: ser([['2026-11-26', 179], [DAY, 180.5]]),
  GLD: ser([['2026-11-26', 249], [DAY, 250.1]]),
  // 自然日序列（周末也有）
  'BTC-USD': ser([['2026-11-26', 94000], [DAY, 95123.4], ['2026-11-28', 96000], ['2026-11-29', 97000]]),
}

describe('股数与成本（bigint 美分，无浮点误差）', () => {
  it('priceToRational 按最短十进制写法换成精确分数', () => {
    expect(priceToRational(412.35)).toEqual({ num: 41235n, den: 100n })
    expect(priceToRational(95123.4)).toEqual({ num: 951234n, den: 10n })
    expect(priceToRational(0)).toBeNull()
    expect(priceToRational(1e-7)).toEqual({ num: 1n, den: 10000000n })
  })

  it('股票向下取整到整股；成本 = 股数 × 价格（四舍五入到分）', () => {
    expect(sharesFor(4_000_000n, 412.35, false)).toBe('97')
    expect(costCentsOf('97', 412.35)).toBe(3_999_795n)
    expect(sharesFor(10_000n, 412.35, false)).toBeNull()
    // 正好整除不少一股
    expect(sharesFor(41_235n, 412.35, false)).toBe('1')
  })

  it('加密资产可买零碎份额，向下取到 4 位小数', () => {
    expect(sharesFor(1_000_000n, 95123.4, true)).toBe('0.1051')
    expect(costCentsOf('0.1051', 95123.4)).toBe(999_747n)
    expect(sharesFor(1n, 95123.4, true)).toBeNull()
  })

  it('总资金输入：千分位、$ 前缀可用；非法或 0 为 null', () => {
    expect(parseCapital('100000')).toBe(10_000_000n)
    expect(parseCapital('$100,000.50')).toBe(10_000_050n)
    expect(parseCapital('abc')).toBeNull()
    expect(parseCapital('0')).toBeNull()
    expect(usdText(28_368n)).toBe('$283.68')
    expect(usdText(-150_000n)).toBe('−$1,500.00')
  })
})

describe('建仓日', () => {
  it('最新共同收盘日：美股交易日与 7 天序列取交集；指定日期往前找', () => {
    expect(latestCommonDate([BOOK.MSFT, BOOK['BTC-USD']])).toBe(DAY)
    expect(latestCommonDate([BOOK.MSFT, BOOK['BTC-USD']], '2026-11-29')).toBe(DAY)
    expect(latestCommonDate([BOOK.MSFT, BOOK.GLD], '2026-11-26')).toBe('2026-11-26')
    expect(latestCommonDate([BOOK.MSFT], '2026-11-01')).toBeNull()
    expect(priceOn(BOOK['BTC-USD'], '2026-11-28')).toBe(96000)
    expect(priceOn(BOOK.MSFT, '2026-11-28')).toBeNull()
  })
})

describe('planAllocation', () => {
  const w = (bps: number) => ({ kind: 'weight' as const, bps, text: `${bps / 100}%` })
  const lines = [
    { line: 1, symbol: 'MSFT', alloc: w(4000) },
    { line: 2, symbol: 'GOOGL', alloc: w(3000) },
    { line: 3, symbol: 'GLD', alloc: w(2000) },
    { line: 4, symbol: 'BTC-USD', alloc: w(1000) },
  ]

  it('10 万美元 40/30/20/10：整股 + 比特币零碎份额，算出剩余现金', () => {
    const p = planAllocation(lines, { capitalCents: 10_000_000n, date: DAY, prices: BOOK })
    expect(p.byLine.get(1)).toMatchObject({ state: 'ok', shares: '97', costCents: 3_999_795n })
    expect(p.byLine.get(2)).toMatchObject({ state: 'ok', shares: '166', costCents: 2_996_300n })
    expect(p.byLine.get(3)).toMatchObject({ state: 'ok', shares: '79', costCents: 1_975_790n })
    expect(p.byLine.get(4)).toMatchObject({ state: 'ok', shares: '0.1051', costCents: 999_747n, fractional: true })
    expect(p.investedCents).toBe(9_971_632n)
    expect(p.leftoverCents).toBe(28_368n)
    expect(p.weightBps).toBe(10000)
    expect(p.overAllocated).toBe(false)
  })

  it('比例合计超过 100% 提醒（金额按总资金折算后一起算）', () => {
    expect(planAllocation([{ line: 1, symbol: 'MSFT', alloc: w(6000) }, { line: 2, symbol: 'GLD', alloc: w(5000) }], { capitalCents: 10_000_000n, date: DAY, prices: BOOK }).overAllocated).toBe(true)
    const amt = { kind: 'amount' as const, usd: '50000.00', text: '$50000' }
    expect(planAllocation([{ line: 1, symbol: 'MSFT', alloc: w(6000) }, { line: 2, symbol: 'GLD', alloc: amt }], { capitalCents: 10_000_000n, date: DAY, prices: BOOK }).overAllocated).toBe(true)
    expect(planAllocation([{ line: 1, symbol: 'MSFT', alloc: w(4000) }, { line: 2, symbol: 'GLD', alloc: amt }], { capitalCents: 10_000_000n, date: DAY, prices: BOOK }).overAllocated).toBe(false)
    // 没填总资金时只看比例
    expect(planAllocation([{ line: 1, symbol: 'MSFT', alloc: w(6000) }, { line: 2, symbol: 'GLD', alloc: w(5000) }], { capitalCents: null, date: DAY, prices: BOOK }).overAllocated).toBe(true)
  })

  it('没填总资金：比例行 no-capital，金额行照算；没价格 / 买不起 / 没写比例分别标出', () => {
    const p = planAllocation(
      [
        { line: 1, symbol: 'MSFT', alloc: w(4000) },
        { line: 2, symbol: 'GLD', alloc: { kind: 'amount', usd: '1000.00', text: '$1000' } },
        { line: 3, symbol: null, alloc: w(500) },
        { line: 4, symbol: 'MSFT', alloc: { kind: 'amount', usd: '100.00', text: '$100' } },
        { line: 5, symbol: 'GLD', alloc: null },
      ],
      { capitalCents: null, date: DAY, prices: BOOK },
    )
    expect(p.byLine.get(1)).toEqual({ state: 'no-capital' })
    expect(p.byLine.get(2)).toMatchObject({ state: 'ok', shares: '3', costCents: 75_030n })
    expect(p.byLine.get(3)).toEqual({ state: 'no-capital' })
    expect(p.byLine.get(4)).toMatchObject({ state: 'too-small' })
    expect(p.byLine.get(5)).toEqual({ state: 'no-alloc' })
    expect(p.leftoverCents).toBeNull()
    const noPrice = planAllocation([{ line: 1, symbol: 'ZZNA', alloc: w(500) }], { capitalCents: 10_000_000n, date: DAY, prices: BOOK })
    expect(noPrice.byLine.get(1)).toEqual({ state: 'no-price' })
    expect(noPrice.leftoverCents).toBe(10_000_000n)
  })
})
