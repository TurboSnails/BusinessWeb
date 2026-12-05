import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Company } from '../data/companies'
import type { HoldingRow, MasterEntry, MasterHoldingsPayload } from '../features/master-holdings/types'
import type { DatasetMeta } from '../utils/datasetEnvelope'

const toggle = vi.fn()

vi.mock('../features/master-holdings/load', () => ({ useMasterHoldings: vi.fn() }))
vi.mock('../features/candidates/useCandidates', () => ({
  useCandidates: () => ({ items: [], toggle, message: '' }),
}))
vi.mock('../data/companies', async () => {
  const actual = await vi.importActual<typeof import('../data/companies')>('../data/companies')
  return { ...actual, loadCompanies: vi.fn(), companyDatasetMeta: vi.fn(() => null) }
})

import { loadCompanies } from '../data/companies'
import { useMasterHoldings } from '../features/master-holdings/load'
import MasterHoldings, { MASTER_HOLDINGS_NOTE } from './MasterHoldings'

const mockedHoldings = vi.mocked(useMasterHoldings)
const mockedCompanies = vi.mocked(loadCompanies)

function row(ticker: string | null, weight: number, extra: Partial<HoldingRow> = {}): HoldingRow {
  return {
    key: ticker ?? 'G7997R',
    cusip: `${ticker ?? 'G7997R'}000`,
    issuer: ticker ? `${ticker} Inc` : 'Seagate Technology Hldngs Pl',
    ticker,
    exchCode: ticker ? 'US' : null,
    value: weight * 1e9,
    weight,
    shares: 1_000_000,
    options: [],
    action: 'hold',
    sharesChangePct: 0,
    quartersHeld: 8,
    ...extra,
  }
}

function master(slug: string, name: string, group: MasterEntry['group'], holdings: HoldingRow[], extra: Partial<MasterEntry> = {}): MasterEntry {
  return {
    slug,
    name,
    group,
    filer: `${name}基金`,
    cik: '1536411',
    status: 'ok',
    period: '2026-09-30',
    filedAt: '2026-11-16',
    accession: '0001536411-26-000011',
    edgarUrl: `https://www.sec.gov/Archives/edgar/data/${slug}/index.html`,
    nextPeriod: '2026-12-31',
    nextDeadline: '2027-02-16',
    totalValue: 1e9,
    holdings,
    exits: [],
    ...extra,
  }
}

const meta: DatasetMeta = {
  schemaVersion: 1,
  source: [{ id: 'sec-edgar', url: 'https://www.sec.gov/edgar/search/', fetchedAt: '2026-12-05T10:12:11.140Z' }],
  asOf: '2026-09-30',
  generatedAt: '2026-12-05T10:12:11.140Z',
  frequency: 'quarterly',
  expectedLagDays: 140,
  calendar: 'days',
  status: 'complete',
} as DatasetMeta

function payload(overrides: Partial<MasterHoldingsPayload> = {}): MasterHoldingsPayload {
  return {
    checkedAt: '2026-12-05T10:12:11.140Z',
    masters: [
      master('buffett', '沃伦·巴菲特', 'value', [row('AAPL', 0.25, { action: 'trim', sharesChangePct: -10 }), row('KO', 0.1)]),
      master('duan-yongping', '段永平', 'value', [row('AAPL', 0.41), row(null, 0.05)], {
        exits: [{ key: 'X', issuer: 'Old Co', ticker: 'OLD', prevWeight: 0.02 }],
      }),
      master('druckenmiller', '斯坦利·德鲁肯米勒', 'macro', [
        row('NTRA', 0.31, { shares: 3_160_666 }),
        row('SPY', 0.05, { issuer: 'STATE STR SPDR S&P 500 ETF T', options: [{ putCall: 'Put', value: 2e8 }] }),
      ], { note: '金额单位已按千美元换算' } as Partial<MasterEntry>),
    ],
    deceased: [
      { slug: 'templeton', name: '约翰·邓普顿爵士', reason: '已去世，没有 13F' },
      { slug: 'zweig', name: '马丁·茨威格', reason: '已去世，没有 13F' },
    ],
    ...overrides,
  }
}

function aapl(): Company {
  return {
    code: 'AAPL', name: '苹果', market: 'us', sector: '信息技术', batch: 't', rating: '高质量观察',
    headline: '', metrics: [], thesis: [], risk: [], next: [], asOf: '2026-12-01',
    marketRefresh: { checkedAt: '2026-12-04', priceDate: '2026-12-04', price: 150, source: 't', originalAsOf: '2026-12-01' },
    scenarios: [
      { name: '悲观', assumption: '', price: { status: 'ok', value: 120, currency: 'USD' }, change: '', trigger: '' },
      { name: '基准', assumption: '', price: { status: 'ok', value: 240, currency: 'USD' }, change: '', trigger: '' },
    ],
  } as unknown as Company
}

function renderPage(path = '/invest/macro-masters?view=holdings'): ReturnType<typeof render> {
  return render(<MemoryRouter initialEntries={[path]}><MasterHoldings tabs={null} /></MemoryRouter>)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-05T12:00:00'))
  mockedHoldings.mockReturnValue({ state: 'ok', data: payload(), meta })
  mockedCompanies.mockImplementation(market => Promise.resolve(market === 'us' ? [aapl()] : []))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('MasterHoldings', () => {
  it('显示页首说明和持仓真实日', async () => {
    renderPage()
    expect(await screen.findByText(/持仓只代表报告期末那一天/)).toBeTruthy()
    expect(screen.getByText(MASTER_HOLDINGS_NOTE)).toBeTruthy()
    expect(screen.getAllByText(/2026-09-30/).length).toBeGreaterThan(0)
    expect(screen.getByText(/下一期.*2027-02-16/)).toBeTruthy()
    expect(screen.getAllByText('66 天').length).toBeGreaterThan(0)
  })

  it('选股表按分档筛选并可加入候选', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText('高质量观察')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '可研究买入' }))
    const table = screen.getByRole('region', { name: '优中选优：价值组持仓排序' })
    const rows = within(table).getAllByRole('row')
    expect(rows.length).toBeGreaterThan(1)
    expect(within(rows[1]).getByRole('link', { name: 'AAPL' }).getAttribute('href')).toBe('/research-notes/us/AAPL')
    expect(within(rows[1]).getByText(/段永平 41\.0%/)).toBeTruthy()
    await user.click(within(table).getAllByRole('button', { name: /加入候选/ })[0])
    expect(toggle).toHaveBeenCalledWith('us', 'AAPL')
  })

  it('代码映射不到的显示代码待核且没有加入按钮；宏观组不进选股', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('高质量观察')
    await user.click(screen.getByRole('button', { name: '未研究' }))
    const table = screen.getByRole('region', { name: '优中选优：价值组持仓排序' })
    expect(within(table).queryByText('NTRA')).toBeNull()
    const unmapped = within(table).getByText('Seagate Technology Hldngs Pl').closest('tr')!
    expect(within(unmapped).queryByRole('button', { name: /加入候选/ })).toBeNull()
    expect(within(unmapped).getAllByText('代码待核').length).toBeGreaterThan(0)
  })

  it('已去世的三位注明原因', async () => {
    renderPage()
    expect(await screen.findByText(/邓普顿.*已去世，没有 13F/)).toBeTruthy()
  })

  it('卡片显示补充说明，宏观组风向列出指数期权', async () => {
    const user = userEvent.setup()
    renderPage('/invest/macro-masters?view=holdings&master=druckenmiller')
    const detail = await screen.findByRole('article', { name: /斯坦利·德鲁肯米勒/ })
    expect(within(detail).getByText('金额单位已按千美元换算')).toBeTruthy()
    expect(within(detail).getByText('2026-11-16')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '宏观组' }))
    const signals = screen.getByRole('region', { name: '宏观组风向读数' })
    expect(within(signals).getByText('指数类')).toBeTruthy()
    expect(within(signals).getByText('2.0 亿美元')).toBeTruthy()
  })

  it('过期卡片标红并给出 EDGAR 链接', async () => {
    vi.setSystemTime(new Date('2027-02-20T12:00:00'))
    renderPage('/invest/macro-masters?view=holdings&master=buffett')
    const detail = await screen.findByRole('article', { name: /沃伦·巴菲特/ })
    expect(detail.className).toContain('mh-detail--stale')
    expect(within(detail).getByText('已过期')).toBeTruthy()
    expect(within(detail).getByRole('link', { name: '去 EDGAR 查新申报' }).getAttribute('href')).toContain('sec.gov/cgi-bin/browse-edgar')
    expect(screen.getAllByRole('link', { name: '已过期：去 EDGAR 查新申报' }).length).toBe(3)
  })

  it('截止日已过但已检查的大师显示等待新一期，不报错', async () => {
    const late = master('ackman', '比尔·阿克曼', 'value', [row('QSR', 0.2)], {
      period: '2026-03-31', filedAt: '2026-05-15', nextPeriod: '2026-06-30', nextDeadline: '2026-08-14',
    })
    mockedHoldings.mockReturnValue({ state: 'ok', data: payload({ masters: [...payload().masters, late] }), meta })
    renderPage('/invest/macro-masters?view=holdings&master=ackman')
    const detail = await screen.findByRole('article', { name: /比尔·阿克曼/ })
    expect(within(detail).getByText('等待新一期')).toBeTruthy()
    expect(screen.getByText(/最早一位停在 2026-03-31/)).toBeTruthy()
  })

  it('读取失败时给出白话原因', () => {
    mockedHoldings.mockReturnValue({ state: 'error', message: 'HTTP 404' })
    renderPage()
    expect(screen.getByText('数据暂时取不到')).toBeTruthy()
  })
})
