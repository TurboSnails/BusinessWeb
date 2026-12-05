import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MasterAllocation, { ETF_SECTOR, UNCLASSIFIED, assetTypeOf, buildAllocation, buildSectorIndex } from './MasterAllocation'
import type { HoldingRow, MasterEntry } from './types'

vi.mock('../../utils/dataJson', () => ({
  loadDataJson: vi.fn(async () => ({ items: [{ c: 'AAPL', m: 'us' }, { c: 'NTRA', m: 'us' }] })),
}))

afterEach(cleanup)

const renderR = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

function row(ticker: string | null, value: number, extra: Partial<HoldingRow> = {}): HoldingRow {
  return {
    key: ticker ?? `K${value}`,
    cusip: '000000000',
    issuer: ticker ? `${ticker} INC` : 'UNKNOWN CO',
    ticker,
    exchCode: ticker ? 'US' : null,
    value,
    weight: 0,
    shares: 100,
    options: [],
    action: 'hold',
    sharesChangePct: 0,
    quartersHeld: 4,
    ...extra,
  }
}

function master(slug: string, holdings: HoldingRow[], extra: Partial<MasterEntry> = {}): MasterEntry {
  const total = holdings.filter(h => h.shares > 0).reduce((sum, h) => sum + h.value, 0)
  return {
    slug,
    name: slug,
    group: 'macro',
    filer: `${slug} LP`,
    cik: '1',
    status: 'ok',
    period: '2026-09-30',
    filedAt: '2026-11-16',
    accession: null,
    edgarUrl: null,
    nextPeriod: '2026-12-31',
    nextDeadline: '2027-02-16',
    totalValue: total,
    holdings: holdings.map(h => ({ ...h, weight: h.shares > 0 && total ? h.value / total : 0 })),
    exits: [],
    ...extra,
  }
}

const sectors = buildSectorIndex([
  { c: 'AAPL', m: 'us', s: '信息技术' },
  { c: 'GOOGL', m: 'ndx', s: '通信服务' },
  { c: 'XOM', m: 'us', s: '能源' },
  { c: '600519', m: 'cn', s: '主要消费' },
])

describe('buildAllocation', () => {
  it('行业按公司库匹配，类别股用 tickers 任一命中；ETF 单列，匹配不到的归未分类并算覆盖率', () => {
    const m = master('a', [
      row('AAPL', 50),
      row('GOOG', 20, { tickers: ['GOOGL', 'GOOG'] }),
      row('SPY', 10, { issuer: 'SPDR S&P 500 ETF TRUST' }),
      row('ZZZZ', 20),
    ])
    const allocation = buildAllocation(m, sectors)
    const weight = (label: string): number | undefined => allocation.sectors.find(b => b.label === label)?.weight
    expect(weight('信息技术')).toBeCloseTo(0.5)
    expect(weight('通信服务')).toBeCloseTo(0.2)
    expect(weight(ETF_SECTOR)).toBeCloseTo(0.1)
    expect(weight(UNCLASSIFIED)).toBeCloseTo(0.2)
    expect(allocation.sectorCoverage).toBeCloseTo(0.8)
  })

  it('公司库行业优先，SEC SIC 行业补缺并按持仓市值算覆盖率', () => {
    const m = master('fallback', [
      row('AAPL', 50, { sector: '工业' }),
      row('NTRA', 30, { sector: '医疗保健' }),
      row('ZZZZ', 20),
    ])
    const allocation = buildAllocation(m, sectors)
    expect(allocation.sectors.map(({ label, weight }) => [label, weight])).toEqual([
      ['信息技术', 0.5], ['医疗保健', 0.3], [UNCLASSIFIED, 0.2],
    ])
    expect(allocation.sectorCoverage).toBeCloseTo(0.8)
    renderR(<MasterAllocation master={m} sectors={null} />)
    expect(screen.getByText(/已分类 80\.0%（按市值）/)).toBeTruthy()
    expect(screen.getByText(/行业优先取站内公司库，其余按 SEC 登记的 SIC 代码归类/)).toBeTruthy()
  })

  it('期权与可转债等不计入股票 100%，单列名义值与本金', () => {
    const m = master('b', [
      row('XOM', 60, { options: [{ putCall: 'Call', value: 500 }] }),
      row('GLD', 40, { issuer: 'SPDR GOLD TRUST' }),
      row('QQQ', 0, { shares: 0, options: [{ putCall: 'Put', value: 300 }] }),
      row('CVNA', 0, { shares: 0, other: [{ kind: 'PRN', cusip: 'X', value: 70, principal: 80 }] }),
    ])
    const allocation = buildAllocation(m, sectors)
    expect(allocation.stockTotal).toBe(100)
    expect(allocation.assets.reduce((sum, b) => sum + b.weight, 0)).toBeCloseTo(1)
    expect(allocation.assets.map(b => b.label)).toEqual(['个股', '黄金 ETF'])
    expect(allocation.sectors.reduce((sum, b) => sum + b.weight, 0)).toBeCloseTo(1)
    expect(allocation.side).toEqual({ calls: 500, puts: 300, principalValue: 70, principal: 80, prnCount: 1 })
    expect(allocation.count).toBe(2)
  })

  it('两位大师的分布只用各自的数据', () => {
    const a = buildAllocation(master('a', [row('AAPL', 100)]), sectors)
    const b = buildAllocation(master('b', [row('XOM', 30), row('ZZZZ', 70)]), sectors)
    expect(a.sectors.map(s => s.label)).toEqual(['信息技术'])
    expect(b.sectors.map(s => s.label)).toEqual([UNCLASSIFIED, '能源'])
    expect(a.stockTotal).toBe(100)
    expect(b.top5).toBeCloseTo(1)
  })

  it('集中度：前 5 与前 10 大按市值', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(`T${i}`, 12 - i))
    const allocation = buildAllocation(master('c', rows), sectors)
    expect(allocation.count).toBe(12)
    expect(allocation.top5).toBeCloseTo((12 + 11 + 10 + 9 + 8) / 78)
    expect(allocation.top10).toBeCloseTo((78 - 2 - 1) / 78)
  })

  it('ETF 资产类型按代码识别，代码缺失再看名称', () => {
    expect(assetTypeOf({ ticker: 'SGOV', issuer: 'ISHARES TRUST' })).toBe('cashEtf')
    expect(assetTypeOf({ ticker: 'TLT', issuer: 'ISHARES TRUST' })).toBe('longTreasuryEtf')
    expect(assetTypeOf({ ticker: 'EWZ', issuer: 'ISHARES INC' })).toBe('otherEtf')
    expect(assetTypeOf({ ticker: 'GS', issuer: 'GOLDMAN SACHS GROUP INC' })).toBe('stock')
  })
})

describe('MasterAllocation', () => {
  it('两位大师各自渲染，互不串数据；超过 50 行默认只显示前 50，可按市值排序', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 55 }, (_, i) => row(`M${i}`, 1000 - i))
    renderR(<>
      <MasterAllocation master={master('alpha', [row('AAPL', 100)])} sectors={sectors} />
      <MasterAllocation master={master('beta', many)} sectors={sectors} />
    </>)
    const alphaSectors = screen.getByRole('list', { name: 'alpha行业分布' })
    expect(within(alphaSectors).getByText('信息技术')).toBeTruthy()
    expect(within(alphaSectors).queryByText(UNCLASSIFIED)).toBeNull()
    const betaSectors = screen.getByRole('list', { name: 'beta行业分布' })
    expect(within(betaSectors).queryByText('信息技术')).toBeNull()
    expect(screen.getAllByText(/已分类 100\.0%（按市值）/)).toHaveLength(1)
    expect(screen.getAllByText(/已分类 0\.0%（按市值）/)).toHaveLength(1)

    const table = screen.getByRole('region', { name: 'beta完整持仓' })
    expect(within(table).getAllByRole('row')).toHaveLength(51)
    await user.click(screen.getByRole('button', { name: '显示全部 55 行' }))
    expect(within(table).getAllByRole('row')).toHaveLength(56)
    await user.click(within(table).getByRole('button', { name: '市值' }))
    expect(within(table).getAllByRole('row')[1].textContent).toContain('M0')
  })

  it('保密省略时本季变化加提示', () => {
    renderR(<MasterAllocation master={master('c', [row('AAPL', 1)], { confidentialOmitted: true })} sectors={sectors} />)
    expect(screen.getByText('公开表有保密省略，未列出的不代表清仓')).toBeTruthy()
  })

  it('持仓代码可点击：公司库里有的进研究页，没有的进个股分析，代码待核不给链接', async () => {
    renderR(<MasterAllocation master={master('d', [row('NTRA', 300), row('STX', 200), row(null, 100)])} sectors={sectors} />)
    const table = screen.getByRole('region', { name: 'd完整持仓' })
    expect((await within(table).findByRole('link', { name: 'NTRA' })).getAttribute('href')).toBe('/research-notes/us/NTRA')
    expect(within(table).getByRole('link', { name: 'STX' }).getAttribute('href')).toBe('/invest/us-data?tab=stock&s=STX')
    expect(within(table).queryByRole('link', { name: 'UNKNOWN CO' })).toBeNull()
  })
})
