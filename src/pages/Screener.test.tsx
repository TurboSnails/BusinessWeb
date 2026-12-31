import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Screener from './Screener'
import { loadDataJson, loadDataset } from '../utils/dataJson'
import type { FundamentalsFile } from '../features/screener/types'

vi.mock('../utils/dataJson', async original => ({
  ...await original<typeof import('../utils/dataJson')>(),
  loadDataset: vi.fn(),
  loadDataJson: vi.fn(),
}))

const load = vi.mocked(loadDataset)
const loadJson = vi.mocked(loadDataJson)

const file: FundamentalsFile = {
  schema: 'screener-fundamentals/2',
  market: 'us',
  edgarCutoff: '2026-12-18',
  universe: { total: 3, withFinancials: 3, rules: [], coverageLabel: 'full' },
  coverage: {} as FundamentalsFile['coverage'],
  sectors: ['信息技术', '金融'],
  sectorScheme: 'sic-major',
  rows: {
    id: ['US.AAA', 'US.BBB', 'US.CCC'],
    issuer: ['1', '2', '3'],
    tickers: [['AAA'], ['BBB'], ['CCC']],
    name: ['Alpha', '=Beta', 'Gamma'],
    exchange: ['Nasdaq', 'NYSE', 'Nasdaq'],
    sector: [0, 0, 1],
    reportCcy: ['USD', 'USD', 'USD'],
    fyEnd: ['12-31', '12-31', '12-31'],
    lastForm: ['10-K', '10-K', '10-K'],
    filed: ['2026-02-01', '2026-02-01', '2026-02-01'],
    periodEnd: ['2025-12-31', '2025-12-31', '2025-12-31'],
    ttmEnd: ['2025-12-31', '2025-12-31', '2025-12-31'],
    sharesAsOf: ['2026-01-01', '2026-01-01', '2026-01-01'],
    flags: [0, 4096, 0],
    v: {
      revenue: [2e10, 3e10, 1e9],
      netIncome: [4e9, 1e9, 1e8],
      netMargin: [0.2, 0.18, 0.1],
      roe: [0.2, 0.1, 0.05],
      revenueYoY: [0.2, 0.12, 0.01],
      publicFloat: [1e10, 1e10, 1e9],
      fcf: [1e9, 1e8, 1e7],
      grossMargin: [0.5, 0.4, 0.3],
      revenueFy0: [2e10, 3e10, 1e9],
      revenueFy1: [1.6e10, 2.5e10, 9e8],
      revenueFy2: [1.4e10, 2e10, 8e8],
      revenueFy3: [1.2e10, 1.8e10, 7e8],
      netIncomeFy0: [4e9, 1e9, 1e8],
      netIncomeFy1: [3e9, 9e8, 9e7],
      netIncomeFy2: [2e9, 8e8, 8e7],
      netIncomeFy3: [1e9, 7e8, 7e7],
    } as FundamentalsFile['rows']['v'],
  },
}

function Location(): JSX.Element {
  return <output data-testid="location">{useLocation().search}</output>
}

function show(search = ''): void {
  render(<MemoryRouter initialEntries={[`/invest/screener${search}`]}><Screener /><Location /></MemoryRouter>)
}

beforeEach(() => {
  load.mockImplementation(async (name: string) => {
    if (name === 'fx.json') {
      return {
        data: { base: 'CNY', date: '2026-12-31', rates: { USD: { cny: 6.7, date: '2026-12-31', source: 'cfets-ccpr' }, KRW: { cny: 0.005, date: '2026-12-31', source: 'cfets-ccpr' } } },
        meta: null,
        freshness: { asOf: '2026-12-31', stale: false, partial: false, detail: '' },
      } as never
    }
    return { data: file, meta: null, freshness: { asOf: '2026-12-18', stale: false, partial: false, detail: '' } as never }
  })
  loadJson.mockResolvedValue({ items: [{ c: 'AAA', m: 'us' }] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('全市场选股页', () => {
  it('三个条件、营收降序，口径待核跟着营收列', async () => {
    show('?f=revenue.gt.1e10~netMargin.gt.0.15~revenueYoY.gt.0.1&sort=-revenue')
    expect(await screen.findByText('Alpha')).toBeTruthy()
    expect(screen.queryByText('Gamma')).toBeNull()
    expect(screen.getByText('BBB')).toBeTruthy()
    expect(screen.getAllByText('口径待核').length).toBeGreaterThan(0)
  })

  it('估值条件被忽略并提示，其余条件生效', async () => {
    show('?f=pe.lt.20~revenue.gt.1e10')
    expect(await screen.findByText(/该指标暂未开放/)).toBeTruthy()
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.queryByText('Gamma')).toBeNull()
  })

  it('网址恢复比较名单，关闭条件层后焦点回到按钮', async () => {
    show('?cmp=US.AAA,US.BBB&view=compare')
    expect(await screen.findByRole('link', { name: 'AAA' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '更多条件' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '更多条件' })))
  })

  it('比较高亮按折美元后的金额，不按报告币种原值', async () => {
    const mixed = structuredClone(file)
    mixed.rows.id = ['US.KR', 'US.US']
    mixed.rows.issuer = ['1', '2']
    mixed.rows.tickers = [['KR'], ['US']]
    mixed.rows.name = ['Won Co', 'Dollar Co']
    mixed.rows.exchange = ['Nasdaq', 'NYSE']
    mixed.rows.sector = [0, 0]
    mixed.rows.reportCcy = ['KRW', 'USD']
    mixed.rows.fyEnd = ['12-31', '12-31']
    mixed.rows.lastForm = ['20-F', '10-K']
    mixed.rows.filed = ['2026-02-01', '2026-02-01']
    mixed.rows.periodEnd = ['2025-12-31', '2025-12-31']
    mixed.rows.ttmEnd = ['2025-12-31', '2025-12-31']
    mixed.rows.sharesAsOf = ['2026-01-01', '2026-01-01']
    mixed.rows.flags = [0, 0]
    mixed.rows.v = { ...mixed.rows.v, revenue: [5e11, 4e8] }
    load.mockImplementation(async (name: string) => {
      if (name === 'fx.json') {
        return {
          data: { base: 'CNY', date: '2026-12-31', rates: { USD: { cny: 6.7, date: '2026-12-31', source: 'cfets-ccpr' }, KRW: { cny: 0.005, date: '2026-12-31', source: 'cfets-ccpr' } } },
          meta: null,
          freshness: { asOf: '2026-12-31', stale: false, partial: false, detail: '' },
        } as never
      }
      return { data: mixed, meta: null, freshness: { asOf: '2026-12-18', stale: false, partial: false, detail: '' } as never }
    })
    show('?cmp=US.KR,US.US&view=compare')
    const kr = await screen.findByText('5000.00 亿 KRW')
    const us = screen.getByText('4.00 亿 USD')
    expect(kr.closest('td')?.className).toBe('screener-worst')
    expect(us.closest('td')?.className).toBe('screener-best')
  })

  it('页面标注汇率表日期，不把它写成所有币种的汇率日', async () => {
    show()
    expect(await screen.findByText(/汇率表日期 2026-12-31/)).toBeTruthy()
    expect(screen.getByText(/各币种按表内该币种最新汇率/)).toBeTruthy()
    expect(screen.queryByText(/汇率日 2026-12-31/)).toBeNull()
  })
})
