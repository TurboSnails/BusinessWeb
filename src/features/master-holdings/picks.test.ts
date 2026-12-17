import { describe, expect, it } from 'vitest'
import type { Company } from '../../data/companies'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import { PAUSED_SCENARIO_CHANGE } from '../../data/scenarioPrice'
import { toListCompany } from '../../data/companyList'
import { buildPicks } from './picks'
import type { HoldingRow, MasterEntry } from './types'

const lists = { us: new Set(['AAPL', 'BRK.B']), ndx: new Set(['NTRA']) }

function holding(ticker: string | null, overrides: Partial<HoldingRow> = {}): HoldingRow {
  return {
    key: ticker ?? 'UNMAPPED',
    cusip: '000000000',
    issuer: ticker ? `${ticker} Inc.` : '未映射发行人',
    ticker,
    exchCode: ticker ? 'US' : null,
    value: 1_000_000,
    weight: 0.1,
    shares: 1_000,
    options: [],
    action: 'hold',
    sharesChangePct: 0,
    quartersHeld: 4,
    ...overrides,
  }
}

function master(slug: string, holdings: HoldingRow[], overrides: Partial<MasterEntry> = {}): MasterEntry {
  return {
    slug,
    name: slug,
    group: 'value',
    filer: slug,
    cik: '0000000000',
    status: 'ok',
    period: '2026-09-30',
    filedAt: '2026-11-16',
    accession: null,
    edgarUrl: null,
    nextPeriod: '2026-12-31',
    nextDeadline: '2027-02-16',
    totalValue: 10_000_000,
    holdings,
    exits: [],
    ...overrides,
  }
}

const point = (value: number): ScenarioPrice => ({ status: 'ok', value, currency: 'USD' })
const scenario = (name: string, value: number) => ({ name, price: point(value), assumption: '', change: '', trigger: '' })

function company(code: string, overrides: Partial<Company> = {}): Company {
  return {
    code,
    name: `${code} 公司`,
    market: 'us',
    sector: '信息技术',
    batch: '测试',
    rating: '优先关注',
    headline: '',
    metrics: [],
    thesis: [],
    risk: [],
    next: [],
    asOf: '2026-12-05',
    marketRefresh: {
      checkedAt: '2026-12-05T00:00:00Z',
      priceDate: '2026-12-04',
      price: 100,
      source: '测试',
      originalAsOf: '2026-12-04',
    },
    ...overrides,
  }
}

function companyAAPL({ price, bear, base }: { price: number; bear: number; base: number }): Company {
  return company('AAPL', {
    marketRefresh: { ...company('AAPL').marketRefresh!, price },
    scenarios: [scenario('悲观', bear), scenario('基准', base), scenario('乐观', base * 1.5)],
  })
}

const buffett = master('buffett', [holding('AAPL', { weight: 0.2, quartersHeld: 20 })])
const duan = master('duan-yongping', [holding('AAPL', { weight: 0.1, quartersHeld: 8, action: 'add', sharesChangePct: 12 })])

describe('buildPicks', () => {
  it('多人重仓且现价低于门槛排第一档', () => {
    const picks = buildPicks([buffett, duan], [companyAAPL({ price: 150, bear: 120, base: 240 })], lists)
    expect(picks[0]).toMatchObject({
      ticker: 'AAPL',
      tier: 'buy',
      sumWeight: expect.closeTo(0.3, 10),
      maxQuartersHeld: 20,
      addedThisQuarter: true,
      threshold: 160,
      ratio: 3,
      candidate: { market: 'us', code: 'AAPL' },
      holders: expect.arrayContaining([expect.anything(), expect.anything()]),
    })
    expect(picks[0].holders).toEqual(expect.arrayContaining([
      expect.objectContaining({ slug: 'duan-yongping', action: '2026Q2→Q3 加仓' }),
    ]))
  })

  it('宏观组不进排序', () => {
    const druckenmillerOnlyNTRA = master('druckenmiller', [holding('NTRA')], { group: 'macro' })
    expect(buildPicks([druckenmillerOnlyNTRA], [], lists)).toEqual([])
  })

  it('缺情景价归等价格，赔率与门槛为 null', () => {
    const [pick] = buildPicks([master('buffett', [holding('GRAL')])], [company('GRAL', { scenarios: undefined })], lists)
    expect(pick).toMatchObject({ tier: 'wait', ratio: null, threshold: null })
  })

  it('代码映射不到的归未研究且不能加入候选', () => {
    const [pick] = buildPicks([master('buffett', [holding(null)])], [], lists)
    expect(pick).toMatchObject({ tier: 'unresearched', candidate: null, ticker: null })
  })

  it('非美国上市的代码不进入研究分档且不能加入候选', () => {
    const row = holding('AAA', { exchCode: 'LN' })
    const [pick] = buildPicks([master('buffett', [row])], [company('AAA')], lists)
    expect(pick).toMatchObject({ tier: 'unresearched', candidate: null })
  })

  it('未申报的大师不计入', () => {
    expect(buildPicks([{ ...buffett, status: 'no-filing', holdings: [] }], [], lists)).toEqual([])
  })

  it('未研究公司按指数名单归属候选市场', () => {
    const [pick] = buildPicks([master('buffett', [holding('NTRA')])], [], lists)
    expect(pick).toMatchObject({ tier: 'unresearched', candidate: { market: 'ndx', code: 'NTRA' } })
  })

  it('类别股的横线点号写法合并，并沿用公司库候选身份', () => {
    const masters = [
      master('buffett', [holding('BRK-B', { key: '084670' })]),
      master('duan-yongping', [holding('BRK.B', { key: '084670' })]),
    ]
    const [pick] = buildPicks(masters, [company('BRK.B')], lists)
    expect(pick).toMatchObject({ ticker: 'BRK.B', candidate: { market: 'us', code: 'BRK.B' } })
    expect(pick.holders).toHaveLength(2)
  })

  it('回避评级即使价格达到门槛也归回避并排在最后', () => {
    const masters = [master('buffett', [holding('AAPL'), holding('NTRA')])]
    const companies = [companyAAPL({ price: 100, bear: 120, base: 240 })]
    companies[0].rating = '回避'
    const picks = buildPicks(masters, companies, lists)
    expect(picks.find(pick => pick.ticker === 'AAPL')?.tier).toBe('avoid')
    expect(picks.at(-1)?.ticker).toBe('AAPL')
  })

  it('跳过股数为 0 的纯期权与只有 PRN 的记录', () => {
    const optionOnly = holding('SPY', { shares: 0, weight: 0, options: [{ putCall: 'Put', value: 5e6 }] })
    const prnOnly = holding('CVNA', { shares: 0, weight: 0, other: [{ kind: 'PRN', cusip: '146869AB8', value: 2e6, principal: 2e6 }] })
    expect(buildPicks([master('buffett', [optionOnly, prnOnly])], [], lists)).toEqual([])
  })

  it('同一标的一位只有期权、另一位持有股票时只算持股的一位', () => {
    const masters = [
      master('buffett', [holding('AAPL', { shares: 0, weight: 0, options: [{ putCall: 'Call', value: 1e6 }] })]),
      master('duan-yongping', [holding('AAPL', { weight: 0.4 })]),
    ]
    const [pick] = buildPicks(masters, [], lists)
    expect(pick.holders.map(h => h.slug)).toEqual(['duan-yongping'])
    expect(pick.sumWeight).toBeCloseTo(0.4)
  })

  it('Alphabet 按发行人合并为 4 位，代表代码取公司库命中的类别，持有人保留各自类别', () => {
    const alphabet = (ticker: string, weight: number): HoldingRow =>
      holding(ticker, { key: '02079K', issuer: 'ALPHABET INC', weight, tickers: ['GOOGL', 'GOOG'] })
    const masters = [
      master('buffett', [alphabet('GOOGL', 0.12)]),
      master('duan-yongping', [alphabet('GOOG', 0.023)]),
      master('li-lu', [alphabet('GOOGL', 0.45)]),
      master('terry-smith', [alphabet('GOOGL', 0.026)]),
    ]
    const [pick] = buildPicks(masters, [company('GOOG')], lists)
    expect(pick.holders).toHaveLength(4)
    expect(pick.sumWeight).toBeCloseTo(0.619)
    expect(pick.ticker).toBe('GOOG')
    expect(pick.company?.code).toBe('GOOG')
    expect(pick.holders.find(h => h.slug === 'duan-yongping')?.ticker).toBe('GOOG')
    expect(pick.holders.find(h => h.slug === 'buffett')?.ticker).toBe('GOOGL')
    const [unlisted] = buildPicks(masters, [], lists)
    expect(unlisted.ticker).toBe('GOOGL')
  })

  it('没有上季可比的持有人写「无上季对比」，与有对比的持平分开', () => {
    const masters = [
      master('buffett', [holding('KO', { compared: true })]),
      master('duan-yongping', [holding('KO', { compared: false, sharesChangePct: null })]),
      master('li-lu', [holding('KO', { sharesChangePct: null })]),
    ]
    const [pick] = buildPicks(masters, [], lists)
    const action = (slug: string) => pick.holders.find(h => h.slug === slug)
    expect(action('buffett')).toMatchObject({ action: '持平', compared: true })
    expect(action('duan-yongping')).toMatchObject({ action: '无上季对比', compared: false })
    expect(action('li-lu')).toMatchObject({ action: '无上季对比', compared: false })
  })

  it('现价带上公司库行情日', () => {
    const [pick] = buildPicks([buffett], [companyAAPL({ price: 150, bear: 120, base: 240 })], lists)
    expect(pick.priceDate).toBe('2026-12-04')
  })

  describe('暂停情景不进门槛', () => {
    const paused = (c: Company): Company => ({ ...c, scenarios: c.scenarios!.map(x => ({ ...x, change: PAUSED_SCENARIO_CHANGE })) })
    const aapl = companyAAPL({ price: 150, bear: 120, base: 240 })
    it('全量回退：暂停价不算门槛、不进买入档', () => {
      const [pick] = buildPicks([buffett], [paused(aapl)], lists)
      expect(pick.threshold).toBeNull()
      expect(pick.tier).not.toBe('buy')
    })
    it('精简投影：暂停价被剥离，同样没有门槛', () => {
      const slim = toListCompany(paused(aapl))
      expect(slim.scenarios!.every(x => x.price.status === 'missing')).toBe(true)
      const [pick] = buildPicks([buffett], [slim], lists)
      expect(pick.threshold).toBeNull()
      expect(pick.tier).not.toBe('buy')
    })
    it('正常情景不受影响（全量与精简都照常给门槛）', () => {
      expect(buildPicks([buffett], [aapl], lists)[0]).toMatchObject({ tier: 'buy', threshold: 160 })
      expect(buildPicks([buffett], [toListCompany(aapl)], lists)[0]).toMatchObject({ tier: 'buy', threshold: 160 })
    })
  })
})
