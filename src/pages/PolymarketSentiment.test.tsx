import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PolymarketSentiment from './PolymarketSentiment'
import { resetDataJsonCache } from '../utils/dataJson'

const fixture = {
  schemaVersion: 1,
  source: [{ id: 'polymarket-gamma', url: 'https://gamma-api.polymarket.com', fetchedAt: '2026-12-12T12:00:00.000Z' }],
  asOf: '2026-12-12',
  generatedAt: '2026-12-12T12:00:00.000Z',
  frequency: 'intraday',
  expectedLagDays: 2,
  calendar: 'days',
  units: {},
  currency: 'USD',
  status: 'complete',
  fetchedAt: '2026-12-12T12:00:00.000Z',
  groups: [
    {
      id: 'macro',
      label: '宏观',
      blurb: '利率与衰退',
      events: [{
        slug: 'us-recession-by-end-of-2026',
        title: 'US recession by end of 2026?',
        labelZh: '2026 年底前美国衰退',
        group: 'macro',
        url: 'https://polymarket.com/event/us-recession-by-end-of-2026',
        kind: 'binary',
        shape: 'binary',
        leadLabel: null,
        price: 0.12,
        change1d: 0.02,
        change1w: -0.01,
        change1m: 0.04,
        volume: 2_000_000,
        volume24hr: 9_000,
        liquidity: 100_000,
        endDate: '2027-01-01',
        nearResolved: false,
        markets: [{
          id: '1', slug: 'us-recession-by-end-of-2026', question: 'US recession by end of 2026?',
          groupItemTitle: null, outcomes: [{ label: 'Yes', price: 0.12 }, { label: 'No', price: 0.88 }],
          price: 0.12, change1d: 0.02, change1w: -0.01, change1m: 0.04,
          volume: 2_000_000, volume24hr: 9_000, liquidity: 100_000, endDate: '2027-01-01',
          closed: false, active: true,
          history: [['2026-06-01', 0.4], ['2026-09-07', 0.25], ['2026-11-09', 0.08], ['2026-12-12', 0.12]],
        }],
      }],
    },
    { id: 'equity', label: '股市与风险', blurb: '指数与泡沫', events: [{
      slug: 'how-many-fed-rate-cuts-in-2027',
      title: 'How many Fed rate cuts in 2027?',
      labelZh: '2027 年美联储降息次数',
      group: 'equity',
      url: 'https://polymarket.com/event/how-many-fed-rate-cuts-in-2027',
      kind: 'multi', shape: 'exclusive', leadLabel: '0', price: 0.6,
      change1d: 0, change1w: 0, change1m: null, volume: 1, volume24hr: 1, liquidity: 1, endDate: '2028-01-01', nearResolved: false,
      markets: ['0', '1', '2'].map((label, i) => ({
        id: label, slug: 'c' + label, question: 'q' + label, groupItemTitle: label, label,
        outcomes: [], price: [0.6, 0.25, 0.15][i], change1d: null, change1w: null, change1m: [0.1, -0.05, null][i],
        volume: 1, volume24hr: 1, liquidity: 1, endDate: '2028-01-01', history: [],
      })),
    }, {
      slug: 'largest-company-end-of-december-2026',
      title: 'Largest company end of 2026?',
      labelZh: '2026 年末市值最大公司',
      group: 'equity', url: 'https://polymarket.com/event/largest-company-end-of-december-2026',
      kind: 'multi', shape: 'exclusive', leadLabel: 'Apple', price: 0.98,
      change1d: 0, change1w: 0, change1m: 0, volume: 1, volume24hr: 1, liquidity: 1, endDate: '2026-12-31', nearResolved: true,
      markets: [{ id: 'a', slug: 'a', question: 'Apple?', groupItemTitle: 'Apple', label: 'Apple', outcomes: [], price: 0.98,
        change1d: 0, change1w: 0, change1m: 0.2, volume: 1, volume24hr: 1, liquidity: 1, endDate: '2026-12-31', history: [] }],
    }] },
  ],
  movers: [{
    slug: 'us-recession-by-end-of-2026',
    title: '2026 年底前美国衰退',
    label: null,
    url: 'https://polymarket.com/event/us-recession-by-end-of-2026',
    group: 'macro',
    shape: 'binary',
    price: 0.12,
    change1d: 0.02,
    volume24hr: 9_000,
  }],
  missing: [],
  counts: { events: 1, markets: 1, missing: 0 },
}

describe('PolymarketSentiment', () => {
  beforeEach(() => {
    resetDataJsonCache()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(fixture), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetDataJsonCache()
  })

  it('每个问题给出答案、变化轨迹和原盘链接；已基本确定的收进折叠区', async () => {
    render(<MemoryRouter><PolymarketSentiment /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('heading', { name: '预测市场在押什么' })).toBeTruthy())
    const recession = screen.getByRole('heading', { name: '2026 年底前美国衰退' }).closest('article')!
    expect(within(recession).getByText('市场认为会发生的概率是 12%。')).toBeTruthy()
    expect(within(recession).getByText(/2026 年 6 月开盘时 40% → 三个月前 25% → 一个月前 8\.0% → 现在 12%/)).toBeTruthy()
    expect(within(recession).getByRole('img', { name: /概率走势/ })).toBeTruthy()
    expect(within(recession).getByRole('link', { name: /在 Polymarket 查看/ }).getAttribute('href'))
      .toBe('https://polymarket.com/event/us-recession-by-end-of-2026')

    const cuts = screen.getByRole('heading', { name: '2027 年美联储降息次数' }).closest('article')!
    expect(within(cuts).getByText('最可能的结果：0 次（60%），其次是 1 次（25%）。')).toBeTruthy()
    expect(within(cuts).getByText('新开的盘，历史还不够画线。')).toBeTruthy()
    const rows = within(cuts).getByRole('table')
    expect(within(rows).getByRole('rowheader', { name: '2 次' })).toBeTruthy()
    expect(within(rows).getByText('+10.0 个百分点')).toBeTruthy()

    const settled = screen.getByText('已基本确定或快到期的 1 个').closest('details')!
    expect(within(settled).getByRole('heading', { name: '2026 年末市值最大公司' })).toBeTruthy()
    expect(screen.queryByText(/今天漂得够狠/)).toBeNull()
    expect(screen.queryByText(/盘口深度/)).toBeNull()
  })

  it('最上面先说市场押什么；每个问题默认收着', async () => {
    render(<MemoryRouter><PolymarketSentiment /></MemoryRouter>)
    const card = await screen.findByTestId('pm-plain')
    expect(card.textContent).toContain('2026 年底前美国衰退：市场押「会发生的概率 12%」')
    expect(card.textContent).toContain('2027 年美联储降息次数0 次 60%')
    expect(card.textContent).toContain('不能照着买卖')
    expect([...document.querySelectorAll<HTMLDetailsElement>('.pm-q > details')].map(d => d.open)).toEqual([false, false, false])
  })

  it('一个问题都没有时写眼下没有，不编结论', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...fixture, groups: fixture.groups.map(g => ({ ...g, events: [] })) }), { status: 200 })))
    render(<MemoryRouter><PolymarketSentiment /></MemoryRouter>)
    const card = await screen.findByTestId('pm-plain')
    expect(card.textContent).toContain('眼下没有还没定的问题')
    expect(card.textContent).not.toContain('市场押')
  })

  it('读取失败时只给失败提示，不放结论卡', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    render(<MemoryRouter><PolymarketSentiment /></MemoryRouter>)
    await screen.findByRole('button', { name: /重试|重新/ }, { timeout: 5000 })
    expect(screen.queryByTestId('pm-plain')).toBeNull()
  })
})
