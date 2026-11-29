import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import OptionsActivityPanel, { OPTIONS_CAVEAT } from './OptionsActivityPanel'
import { parseOptionsActivity } from './scanData'

const contract = (symbol: string, extra: Record<string, unknown> = {}) => ({
  symbol, contract: `${symbol}261204C00367500`, type: 'call', strike: 367.5, expiry: '2026-12-04',
  volume: 14_060, openInterest: 1_156, volOi: 12.2, lastPrice: 0.89, premium: 1_251_340, iv: 22.1, ...extra,
})
const ticker = (symbol: string, extra: Record<string, unknown> = {}) => ({
  symbol, name: `${symbol} Inc.`, market: null, code: null, close: 358.54, changePct: 0.83,
  callVolume: 147_432, putVolume: 174_523, putCallRatio: 1.18, openInterest: 290_306, volOi: 1.11,
  premium: 64_407_004, callPremium: 37_866_691, putPremium: 26_540_313, unusualCount: 15, unusualVolume: 94_284,
  expirations: 6, topContract: contract(symbol), ...extra,
})

const optionsFixture = {
  schemaVersion: 1, asOf: '2026-11-27', generatedAt: '2026-11-27T22:40:00.000Z', source: 'Yahoo Finance 期权链',
  thresholds: { volOiMultiple: 5, minContractVolume: 1000, windowDays: 45, maxExpirations: 6, tickerLimit: 30, contractLimit: 50 },
  universe: { sp100: 100, sp100AsOf: '2026-09-21', ndx: 101, ndxAsOf: '2026-11-27', total: 165, covered: 164 },
  byUnusual: [ticker('TSLA', { unusualCount: 46 }), ticker('AAPL', { name: '苹果', market: 'us', code: 'AAPL' })],
  byPremium: [ticker('MU', { premium: 318_194_343, unusualCount: 0, topContract: null })],
  contracts: [
    contract('AAPL', { contract: 'AAPL261204P00170000', type: 'put', strike: 170, volume: 9_500, openInterest: 0, volOi: null, lastPrice: 0.01, premium: 9_500, iv: 224.2 }),
  ],
  totals: { callVolume: 3_459_608, putVolume: 2_192_324, putCallRatio: 0.63, unusualContracts: 271 },
  issues: [],
}

const response = (payload: unknown): Response => ({ ok: true, status: 200, json: async () => payload }) as Response
const NOW = new Date('2026-11-29T15:00:00Z')

beforeEach(() => {
  resetDataJsonCache()
  vi.stubGlobal('fetch', vi.fn(async () => response(optionsFixture)))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderPanel = () => render(<MemoryRouter><OptionsActivityPanel now={NOW} /></MemoryRouter>)

describe('期权成交异常（收盘后近似）', () => {
  it('写清收盘后口径与买卖方向无法判断，按异常合约数列出股票', async () => {
    renderPanel()
    expect(screen.getByText(`${OPTIONS_CAVEAT}。`)).toBeTruthy()
    expect(OPTIONS_CAVEAT).toBe('收盘后数据，不是实时逐笔；只看成交量相对持仓量，不能判断是买入还是卖出')
    expect(await screen.findByRole('link', { name: 'TSLA' })).toHaveProperty('href', 'http://localhost/research-notes?tab=lookup&s=TSLA')
    expect(screen.getByRole('link', { name: 'AAPL' })).toHaveProperty('href', 'http://localhost/research-notes/us/AAPL')
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('data/us-options-activity.json')
    expect(screen.getByText('164 / 165')).toBeTruthy()
    expect(screen.getByText('0.63')).toBeTruthy()
    expect(screen.getByText('271 个')).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getByText('46 个')).toBeTruthy()
    expect(within(table).getAllByText('12-04 到期 看涨 367.5')).toHaveLength(2)
    expect(screen.getByText('数据：Yahoo Finance 期权链（收盘后快照） · 收盘后更新 · 不构成买卖建议')).toBeTruthy()
  })

  it('成交额榜与合约明细：持仓为 0 时不算倍数，链接沿用公司库', async () => {
    renderPanel()
    await screen.findByRole('link', { name: 'TSLA' })
    fireEvent.click(screen.getByRole('button', { name: '成交额估算最大' }))
    expect(screen.getByRole('link', { name: 'MU' })).toBeTruthy()
    expect(screen.getByText('3.18 亿美元')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '异常合约明细' }))
    const table = screen.getByRole('table')
    expect(within(table).getByText('持仓为 0')).toBeTruthy()
    expect(within(table).getByText('12-04 到期 看跌 170')).toBeTruthy()
    expect(within(table).getByText('224.2%')).toBeTruthy()
    expect(within(table).getByRole('link', { name: 'AAPL' })).toHaveProperty('href', 'http://localhost/research-notes/us/AAPL')
  })

  it('结构异常时显示错误', async () => {
    vi.mocked(fetch).mockImplementation(async () => response({ ...optionsFixture, contracts: [{ type: 'straddle' }] }))
    renderPanel()
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
    expect(() => parseOptionsActivity({ ...optionsFixture, totals: {} })).toThrow('数据格式异常')
  })
})
