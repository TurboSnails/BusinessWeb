import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import InsiderPanel from './InsiderPanel'
import RatingsPanel from './RatingsPanel'
import TrendingPanel from './TrendingPanel'

const recent = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)

const insider = (asOf = recent) => ({
  schemaVersion: 1, source: 'OpenInsider', sourceUrl: 'http://openinsider.com/', fetchedAt: `${asOf}T22:00:00Z`, asOf, clusterWindowDays: 10,
  screens: { buys: { minValueK: 100, filedWithinDays: 14 }, sells: { minValueK: 1000, filedWithinDays: 7 } },
  sections: {
    clusters: { ok: true, fetchedAt: `${asOf}T22:00:00Z`, rows: [{ filed: `${asOf} 18:00:00`, tradeDate: asOf, ticker: 'TMS', company: 'Teamshares Inc', industry: 'Retail', issuerCik: 2048951, insiders: 3, price: 4.32, deltaOwn: '+73%', value: 1180461, lib: null }] },
    buys: { ok: true, fetchedAt: `${asOf}T22:00:00Z`, rows: [{ filed: `${asOf} 17:40:03`, tradeDate: asOf, ticker: 'AFL', company: 'Aflac', type: 'buy', typeText: 'P - Purchase', price: 100, qty: 1000, deltaOwn: 'New', value: 100000, lib: 'us', insider: 'Doe John', title: 'Dir, 10%', formUrl: 'http://www.sec.gov/x.xml', cluster: true }] },
    sells: {
      ok: true, fetchedAt: `${asOf}T22:00:00Z`, rows: [
        // 申报更新的在前；点「金额」后应按 |value|，BIOBI（−1000 万）压过 OECO（−2 万）
        { filed: `${asOf} 16:00:00`, tradeDate: asOf, ticker: 'OECO', company: 'Option Exit', type: 'sell', typeText: 'S - Sale+OE', price: 20, qty: -1000, deltaOwn: '-10%', value: -20_000, lib: null, insider: 'Opt Eve', title: 'Dir', formUrl: 'http://www.sec.gov/oe.xml', cluster: false },
        { filed: `${asOf} 15:00:00`, tradeDate: asOf, ticker: 'BIOBI', company: 'Big Sell', type: 'sell', typeText: 'S - Sale', price: 10, qty: -1_000_000, deltaOwn: '-50%', value: -10_000_000, lib: null, insider: 'Sell Big', title: 'CEO', formUrl: 'http://www.sec.gov/big.xml', cluster: false },
      ],
    },
  },
})

const ratings = {
  schemaVersion: 1, source: 'Yahoo', sourceUrl: 'https://finance.yahoo.com/', fetchedAt: `${recent}T22:00:00Z`, asOf: recent, windowDays: 10,
  universe: { label: '站内美股公司库', count: 580, failed: 1 }, truncated: false,
  counts: { up: 1, down: 1, init: 0, targetUp: 1, targetDown: 1 },
  symbols: { AAPL: { m: 'us', n: '苹果' } },
  rows: [
    { date: recent, symbol: 'AAPL', firm: 'Alpha', action: 'up', fromGrade: 'Hold', toGrade: 'Buy', priorTarget: 200, target: 250 },
    { date: recent, symbol: 'ZZZ', firm: 'Beta', action: 'main', fromGrade: 'Buy', toGrade: 'Buy', priorTarget: 10, target: 9 },
  ],
}

const trending = {
  schemaVersion: 1, fetchedAt: `${recent}T22:00:00Z`, asOf: recent, quoteTime: `${recent}T21:00:00Z`,
  sources: {
    yahoo: { label: 'Yahoo', url: 'https://finance.yahoo.com/', ok: true, fetchedAt: `${recent}T22:00:00Z`, rows: [{ rank: 1, symbol: 'NVDA', name: 'NVIDIA', type: 'EQUITY', price: 180, changePct: -1.2, marketCap: 4e12, lib: 'us' }] },
    apewisdom: { label: 'ApeWisdom', url: 'https://apewisdom.io/', ok: true, fetchedAt: `${recent}T22:00:00Z`, rows: [{ rank: 1, symbol: 'SPY', name: 'SPDR S&P 500', type: 'ETF', price: 600, changePct: 1.6, marketCap: null, lib: null, mentions: 68, mentions24hAgo: 179 }] },
    stocktwits: { label: 'Stocktwits', url: 'https://stocktwits.com/', ok: false, blocked: true, fetchedAt: null, error: 'Cloudflare', rows: [] },
  },
}

function serve(files: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const name = String(url).split('/data/')[1]
    if (!(name in files)) return new Response('not found', { status: 404 })
    return new Response(JSON.stringify(files[name]), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
}
const renderPanel = (panel: React.ReactElement) => render(<MemoryRouter>{panel}</MemoryRouter>)

beforeEach(() => resetDataJsonCache())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('InsiderPanel', () => {
  it('shows clusters first, the filing-delay note and library links', async () => {
    serve({ 'us-insider-trades.json': insider() })
    renderPanel(<InsiderPanel />)
    expect((await screen.findByRole('link', { name: 'TMS' })).getAttribute('href')).toBe('/research-notes?tab=lookup&s=TMS')
    const filings = screen.getByRole('link', { name: /TMS 在 SEC 的 Form 4 申报列表/ })
    const url = new URL(filings.getAttribute('href')!)
    expect(url.origin).toBe('https://www.sec.gov')
    expect(url.searchParams.get('CIK')).toBe('2048951')
    expect(url.searchParams.get('type')).toBe('4')
    // 延迟说明在名词解释 Form 4；页脚 SourceFooter 仍带「不构成买卖建议」
    expect(screen.getByText(/通常在交易后两个工作日内申报/)).toBeTruthy()
    expect(screen.getByText(/不构成买卖建议/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '大额买入' }))
    const link = screen.getByRole('link', { name: 'AFL' })
    expect(link.getAttribute('href')).toBe('/research-notes/us/AFL')
    const row = link.closest('tr')!
    expect(within(row).getByText('聚集')).toBeTruthy()
    expect(within(row).getByText('董事、持股 10% 以上')).toBeTruthy()
    expect(within(row).getByText('新进')).toBeTruthy()
    expect(within(row).getByRole('link', { name: /Form 4/ }).getAttribute('href')).toBe('https://www.sec.gov/x.xml')
  })

  it('卖出数据缺失时仍显示其余申报，并说明缺失范围', async () => {
    const data = insider()
    serve({ 'us-insider-trades.json': { ...data, sections: {
      ...data.sections, sells: { ok: false, fetchedAt: null, error: 'HTTP 503', rows: [] },
    } } })
    renderPanel(<InsiderPanel />)
    expect(await screen.findByText(/大额卖出暂无数据/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'TMS' })).toBeTruthy()
  })

  it('大额卖出：Sale+OE 标含行权；按金额从高到低用绝对值（负号卖出不颠倒）', async () => {
    serve({ 'us-insider-trades.json': insider() })
    renderPanel(<InsiderPanel />)
    fireEvent.click(await screen.findByRole('button', { name: '大额卖出' }))
    expect(screen.getByText(/含「S - Sale」与「S - Sale\+OE」/)).toBeTruthy()
    const oe = screen.getByRole('link', { name: 'OECO' }).closest('tr')!
    expect(within(oe).getByText('卖出（含行权）')).toBeTruthy()
    expect(within(oe).getByRole('link', { name: /Form 4/ }).getAttribute('href')).toBe('https://www.sec.gov/oe.xml')
    expect(within(screen.getAllByRole('row')[1]).getByRole('link', { name: 'OECO' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '金额，点击排序' }))
    const bodyRows = screen.getAllByRole('row').slice(1)
    expect(within(bodyRows[0]).getByRole('link', { name: 'BIOBI' })).toBeTruthy()
    expect(within(bodyRows[0]).getByText('$1000 万')).toBeTruthy()
  })

  it('warns when the snapshot is stale and explains a missing file', async () => {
    serve({ 'us-insider-trades.json': insider('2026-01-02') })
    renderPanel(<InsiderPanel />)
    expect(await screen.findByText(/数据停在 2026-01-02/)).toBeTruthy()
    cleanup()
    resetDataJsonCache()
    serve({})
    renderPanel(<InsiderPanel />)
    expect(await screen.findByText(/数据文件还没有生成/)).toBeTruthy()
  })
})

describe('RatingsPanel', () => {
  it('defaults to upgrades/downgrades and filters by type', async () => {
    serve({ 'us-analyst-ratings.json': ratings })
    renderPanel(<RatingsPanel />)
    expect((await screen.findByRole('link', { name: 'AAPL' })).getAttribute('href')).toBe('/research-notes/us/AAPL')
    expect(screen.queryByRole('link', { name: 'ZZZ' })).toBeNull()
    expect(screen.getByText(/本次有 1 只未取得数据/)).toBeTruthy()
    const apple = screen.getByRole('link', { name: 'AAPL' }).closest('tr')!
    expect(within(apple).getByText(/原 Hold/)).toBeTruthy()
    expect(within(apple).getByText(/新 Buy/)).toBeTruthy()
    expect(within(apple).getByText(/原 \$200\.00/)).toBeTruthy()
    expect(within(apple).getByText(/新 \$250\.00/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '目标价变动' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'ZZZ' })).toBeTruthy())
    expect(screen.getByText('−10.00%')).toBeTruthy()
    const zzz = screen.getByRole('link', { name: 'ZZZ' }).closest('tr')!
    expect(within(zzz).getByText(/原 \$10\.00/)).toBeTruthy()
    expect(within(zzz).getByText(/新 \$9\.00/)).toBeTruthy()
  })
})

describe('TrendingPanel', () => {
  it('switches between Yahoo and Reddit lists and notes the blocked Stocktwits feed', async () => {
    serve({ 'us-trending.json': trending })
    renderPanel(<TrendingPanel />)
    expect(await screen.findByRole('link', { name: 'NVDA' })).toBeTruthy()
    expect(screen.getByText(/Stocktwits 热门榜需要通过人机验证/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reddit 热议' }))
    expect(screen.getByRole('link', { name: 'SPY' })).toBeTruthy()
    expect(screen.getByText('24 小时前 179')).toBeTruthy()
  })
})
