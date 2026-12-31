import { describe, expect, it } from 'vitest'
import { parseScreenerQuery } from './query'
import { compareMetric, filterRows, sortRows, type ScreenerRow } from './rows'

const row = (id: string, ccy: string, revenue: number | null, extra: Partial<ScreenerRow> = {}): ScreenerRow => ({
  index: 0,
  id,
  issuer: id,
  tickers: [id],
  name: id,
  exchange: 'NYSE',
  sector: 0,
  sectorName: '信息技术',
  reportCcy: ccy,
  fyEnd: '12-31',
  lastForm: '10-K',
  filed: '2026-02-01',
  periodEnd: '2025-12-31',
  ttmEnd: '2025-12-31',
  sharesAsOf: '2026-01-01',
  flags: 0,
  v: { revenue, netMargin: 0.2, publicFloat: 1e9 },
  ...extra,
})

const toUsd = (ccy: string) => (ccy === 'USD' ? 1 : ccy === 'KRW' ? 0.00075 : ccy === 'JPY' ? 0.0064 : null)

describe('选股器金额按美元比较', () => {
  it('韩元原值更大时，折美元后仍排在美元公司后面', () => {
    const rows = [row('KR', 'KRW', 1e13), row('US', 'USD', 2e10)]
    expect(sortRows(rows, '-revenue', toUsd).map(r => r.id)).toEqual(['US', 'KR'])
    expect(compareMetric(rows[0], 'revenue', toUsd)).toBeCloseTo(7.5e9)
  })

  it('「营收 > 100 亿美元」按折美元后的值判断，缺汇率的非美元行不入选', () => {
    const query = parseScreenerQuery(new URLSearchParams('f=revenue.gt.1e10'))
    const rows = [row('US', 'USD', 2e10), row('KR', 'KRW', 9e13), row('JP', 'JPY', 1e12), row('XX', 'XXX', 9e13)]
    expect(filterRows(rows, query, toUsd).map(r => r.id)).toEqual(['US', 'KR'])
  })

  it('比率和公众流通市值不折算', () => {
    const kr = row('KR', 'KRW', 9e13)
    expect(compareMetric(kr, 'netMargin', toUsd)).toBe(0.2)
    expect(compareMetric(kr, 'publicFloat', toUsd)).toBe(1e9)
  })
})
