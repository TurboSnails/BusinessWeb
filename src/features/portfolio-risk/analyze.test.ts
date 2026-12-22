import { describe, expect, it } from 'vitest'
import { analyze } from './analyze'
import type { Catalog, Fund, Portfolio, Security } from './types'

const sec = (symbol: string, sector: string | null): Security => ({ key: symbol, symbol, name: symbol, sector })
const AAPL = sec('AAPL', 'Tech')
const MSFT = sec('MSFT', 'Tech')
const XOM = sec('XOM', 'Energy')
const NOSEC = sec('ZZZ', null)
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 10)

const fundA: Fund = { symbol: 'QQQ', asOf: '2026-11-30', full: true, members: [{ security: AAPL, weight: 0.6 }, { security: MSFT, weight: 0.4 }] }
const fundB: Fund = { symbol: 'SPY', asOf: '2026-11-30', full: false, members: [{ security: AAPL, weight: 0.5 }, { security: XOM, weight: 0.2 }, { security: NOSEC, weight: 0.1 }] }
const future: Fund = { symbol: 'NEW', asOf: '2027-01-01', full: true, members: [{ security: AAPL, weight: 1 }] }
const known = new Map([['600519|CNY', sec('600519', 'Liquor')], ['AAPL|USD', AAPL], ['0700|HKD', sec('0700', 'Tech')]])
const catalog: Catalog = {
  security: (s, c) => known.get(`${s}|${c}`),
  funds: new Map([fundA, fundB, future].map(f => [f.symbol, f])),
  sectorAsOf: '2026-11-30',
}
const pf = (holdings: Portfolio['holdings'], cash: bigint): Portfolio => ({
  asOf: '2026-12-18', cash, holdings,
  total: cash + holdings.reduce((t, h) => t + h.value, 0n),
})

describe('analyze', () => {
  it('直接持仓加两只基金（一全一部分）手算', () => {
    // 总 1000：AAPL 直接 100，QQQ 300，SPY 400，现金 200
    const r = analyze(pf([
      { symbol: 'AAPL', currency: 'USD', value: 100n },
      { symbol: 'QQQ', currency: 'USD', value: 300n },
      { symbol: 'SPY', currency: 'USD', value: 400n },
    ], 200n), catalog)
    near(r.cash, 0.2)
    const m = Object.fromEntries(r.companies.map(c => [c.key, c]))
    near(m.AAPL.direct, 0.1)
    near(m.AAPL.indirect, 0.3 * 0.6 + 0.4 * 0.5) // 0.38
    near(m.AAPL.weight, 0.48)
    near(m.MSFT.weight, 0.12)
    near(m.XOM.weight, 0.08)
    near(m.ZZZ.weight, 0.04)
    expect(r.companies.map(c => c.key)).toEqual(['AAPL', 'MSFT', 'XOM', 'ZZZ'])
    // AAPL 来源：SPY 0.2、QQQ 0.18、直接 0.1
    expect(r.companies[0].sources.map(s => [s.symbol, s.viaFund])).toEqual([['SPY', true], ['QQQ', true], ['AAPL', false]])
    near(r.unknown, 0.4 * 0.2) // SPY 成分合计 0.8，余量 0.2
    near(r.unclassified, 0.04) // ZZZ 已知公司缺行业
    expect(r.sectors.map(s => s.name)).toEqual(['Tech', 'Energy'])
    near(r.sectors[0].weight, 0.6)
    expect(r.sectors[0].companies.map(c => c.key)).toEqual(['AAPL', 'MSFT'])
    const cov = Object.fromEntries(r.coverage.map(c => [c.symbol, c]))
    expect(cov.QQQ).toMatchObject({ kind: 'full', count: 2, asOf: '2026-11-30' })
    near(cov.QQQ.covered, 0.3)
    expect(cov.SPY).toMatchObject({ kind: 'partial', count: 3 })
    near(cov.SPY.covered, 0.32)
    expect(cov.AAPL).toMatchObject({ kind: 'direct' })
    near(cov.AAPL.covered, 0.1)
    expect(r.coverage.map(c => c.symbol)).toEqual(['SPY', 'QQQ', 'AAPL'])
    // 守恒：已知公司 + 现金 + 未知 = 1
    near(r.companies.reduce((t, c) => t + c.weight, 0) + r.cash + r.unknown, 1)
  })

  it('外币：同代码不同币种不混；非 USD 不展开基金', () => {
    const r = analyze(pf([
      { symbol: '0700', currency: 'HKD', value: 250n },
      { symbol: 'QQQ', currency: 'HKD', value: 250n }, // 非 USD，不展开，目录无证券 → 未知
      { symbol: '600519', currency: 'CNY', value: 500n },
    ], 0n), catalog)
    near(r.unknown, 0.25)
    expect(r.companies.map(c => c.key)).toEqual(['600519', '0700'])
    expect(r.coverage.find(c => c.symbol === 'QQQ')).toMatchObject({ currency: 'HKD', kind: 'unknown', covered: 0 })
    near(r.unclassified, 0)
  })

  it('晚于估值日的基金标 future 且不穿透', () => {
    const r = analyze(pf([{ symbol: 'NEW', currency: 'USD', value: 500n }], 500n), catalog)
    expect(r.companies).toEqual([])
    near(r.unknown, 0.5)
    expect(r.coverage[0]).toMatchObject({ kind: 'future', covered: 0, asOf: '2027-01-01' })
  })

  it('合并同代码同币种与同来源', () => {
    const r = analyze(pf([
      { symbol: 'QQQ', currency: 'USD', value: 100n },
      { symbol: 'QQQ', currency: 'USD', value: 100n },
      { symbol: 'AAPL', currency: 'USD', value: 200n },
      { symbol: 'AAPL', currency: 'USD', value: 100n },
    ], 500n), catalog)
    expect(r.coverage).toHaveLength(2)
    const a = r.companies.find(c => c.key === 'AAPL')!
    near(a.direct, 0.3)
    near(a.indirect, 0.2 * 0.6)
    expect(a.sources).toHaveLength(2)
    near(r.coverage.find(c => c.symbol === 'QQQ')!.weight, 0.2)
  })

  it('全部未知、只有现金', () => {
    const r = analyze(pf([{ symbol: 'XXX', currency: 'CNY', value: 800n }], 200n), catalog)
    expect(r.companies).toEqual([])
    expect(r.sectors).toEqual([])
    near(r.unknown, 0.8)
    near(r.cash, 0.2)
    near(r.unclassified, 0)
    const c = analyze(pf([], 1000n), catalog)
    near(c.cash, 1)
    expect(c.coverage).toEqual([])
  })

  it('权重和超 1.00000001 整只标为数据异常；恰好 1.00000001 仍展开', () => {
    const over: Fund = { symbol: 'BAD', asOf: '2026-11-30', full: true, members: [{ security: AAPL, weight: 0.7 }, { security: MSFT, weight: 0.4 }] }
    const edge: Fund = { symbol: 'EDGE', asOf: '2026-11-30', full: true, members: [{ security: AAPL, weight: 1.00000001 }] }
    const cat: Catalog = { ...catalog, funds: new Map([['BAD', over], ['EDGE', edge]]) }
    const r = analyze(pf([{ symbol: 'BAD', currency: 'USD', value: 400n }, { symbol: 'EDGE', currency: 'USD', value: 100n }], 500n), cat)
    expect(r.companies.map(c => c.key)).toEqual(['AAPL'])
    near(r.companies[0].weight, 0.100000001)
    near(r.unknown, 0.4)
    expect(r.coverage.find(c => c.symbol === 'BAD')).toMatchObject({ kind: 'rejected', covered: 0, reason: '权重合计 110.00%，超过 100%' })
    expect(r.coverage.find(c => c.symbol === 'EDGE')).toMatchObject({ kind: 'full' })
  })

  it('目录拒绝的基金单列为数据异常，不当成普通未知，也不误认成个股', () => {
    const cat: Catalog = { ...catalog, rejected: new Map([['USD:BAD', '成分代码重复'], ['USD:AAPL', '成分代码重复']]) }
    const r = analyze(pf([{ symbol: 'bad', currency: 'USD', value: 400n }, { symbol: 'AAPL', currency: 'USD', value: 100n }, { symbol: 'BAD', currency: 'HKD', value: 100n }], 400n), cat)
    expect(r.companies).toEqual([])
    near(r.unknown, 0.6)
    expect(r.coverage.find(c => c.symbol === 'bad')).toMatchObject({ kind: 'rejected', covered: 0, reason: '成分代码重复' })
    expect(r.coverage.find(c => c.currency === 'HKD')).toMatchObject({ kind: 'unknown' })
  })

  it('同类股合并：不同代码同 key 合为一家公司', () => {
    const a = { key: 'GOOG', symbol: 'GOOGL', name: 'Alphabet', sector: 'Tech' }
    const b = { ...a, symbol: 'GOOG' }
    const cat: Catalog = { ...catalog, security: (s, c) => (c === 'USD' && s === 'GOOGL' ? a : c === 'USD' && s === 'GOOG' ? b : undefined) }
    const r = analyze(pf([{ symbol: 'GOOGL', currency: 'USD', value: 300n }, { symbol: 'GOOG', currency: 'USD', value: 200n }], 500n), cat)
    expect(r.companies).toHaveLength(1)
    near(r.companies[0].weight, 0.5)
    expect(r.companies[0].sources.map(s => [s.symbol, s.weight])).toEqual([['GOOGL', 0.3], ['GOOG', 0.2]])
    expect(r.coverage).toHaveLength(2)
  })

  it('零值持仓跳过，不出现在覆盖率', () => {
    const r = analyze(pf([{ symbol: 'AAPL', currency: 'USD', value: 0n }, { symbol: 'QQQ', currency: 'USD', value: 0n }, { symbol: 'XXX', currency: 'CNY', value: 100n }], 0n), catalog)
    expect(r.coverage.map(c => c.symbol)).toEqual(['XXX'])
    expect(r.companies).toEqual([])
  })

  it('非法输入抛错', () => {
    const h = [{ symbol: 'AAPL', currency: 'USD' as const, value: 100n }]
    expect(() => analyze({ ...pf(h, 100n), total: 300n }, catalog)).toThrow('不一致')
    expect(() => analyze(pf([{ ...h[0], value: -100n }], 300n), catalog)).toThrow('为负')
    expect(() => analyze({ asOf: '2026-12-18', total: 100n, cash: -100n, holdings: [{ ...h[0], value: 200n }] }, catalog)).toThrow('现金')
    expect(() => analyze({ ...pf(h, 100n), asOf: '2026-02-30' }, catalog)).toThrow('日期')
    expect(() => analyze({ ...pf(h, 100n), asOf: '12/18/2026' }, catalog)).toThrow('日期')
    expect(() => analyze({ asOf: '2026-12-18', total: 0n, cash: 0n, holdings: [] }, catalog)).toThrow('总资产')
  })
})
