import { describe, expect, it } from 'vitest'
import type { Company } from '../../data/companies'
import type { ScenarioPrice } from '../../data/scenarioPrice'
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
      master('buffett', [holding('BRK-B')]),
      master('duan-yongping', [holding('BRK.B')]),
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
})
