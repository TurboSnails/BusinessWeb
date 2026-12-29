import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MQ } from '../styles/breakpoints'
import Radar from './Radar'

const YI = 1e8
const item = (c: string, n: string, extra: Record<string, unknown> = {}) => ({
  m: 'cn', c, n, g: ['沪深300'], px: 25, pxDate: '2026-11-13', ccy: 'CNY', fy: '2025-12-31', ind: '食品饮料',
  years: [['2025', 100 * YI, 30 * YI, 2 * YI], ['2024', 95 * YI, 29 * YI, 2 * YI], ['2023', 90 * YI, 28 * YI, 2 * YI]],
  cash: 50 * YI, inv: 0, debt: 0, shares: 10 * YI, interest: 0, pretax: 40 * YI, tax: 8 * YI, ebitda: 40 * YI, ni: 30 * YI, beta: 0.8, betaRaw: 0.8, betaWeeks: 104, src: '', at: '',
  fyh: { now: 26, pct: 90, med: 10, lo: 5, hi: 27, n: 60 }, ...extra,
})
const moat = { s: 5, n: 6, l: '宽护城河迹象', i: [['盈利持续', true, '三个 TTM 窗口利润 30/29/28'], ['财务稳健', true, '资产负债率 20%']] }
const lib = { schemaVersion: 1, generatedAt: '2026-11-14T00:00:00Z', riskFree: { cn: { value: 1.8, date: '2026-11-13', label: '' }, us: { value: 4, date: '2026-11-13', label: '' } }, universe: 3, issues: [], items: [item('000001', '稳价', { px: 30 }), item('000002', '快增'), item('000003', '周期顶')] }
const lynch = {
  'cn:000001': { t: '稳健型', pe: 10, g: 10, c: 9, rg: 6, w: [], f: [], m: moat },
  'cn:000002': { t: '快速增长型', pe: 18, g: 30, c: 32, rg: 25, w: [], f: [], m: moat, peAsOf: '2026-11-13' },
  'cn:000003': { t: '周期型', pe: 4, g: 120, c: 80, rg: 40, ph: '盈利低位', w: ['行业属强周期'], f: [], m: moat },
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('dcf-prefill') ? lib : url.includes('lynch.json') ? lynch : null
    return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('机会雷达页', () => {
  it('方法说明默认折叠且保留原文，不暴露数据文件路径', async () => {
    render(<MemoryRouter><Radar /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: '稳价' })).toBeTruthy()
    const method = screen.getByText('方法与范围').closest('details')!
    expect(method.hasAttribute('open')).toBe(false)
    expect(method.textContent).toContain('按《正念投资》的选股方法')
    expect(method.textContent).toContain('范围是沪深300、恒指、恒生科技、纳指100及研究公司')
    expect(method.textContent).toContain('分类与增速来自林奇分类数据')
    expect(screen.getByText(/这是研究线索，不是买入建议。/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('public/data')
    fireEvent.click(screen.getByText('方法与范围'))
    expect(method.hasAttribute('open')).toBe(true)
  })

  it('两条主线分开显示，周期型只在「不在主线」里出现', async () => {
    render(<MemoryRouter><Radar /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: '稳价' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: '快增' })).toBeNull()
    expect(screen.getByText(/不在主线的 1 家/)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: '第20章' }).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /快速增长/ }))
    expect(screen.getByRole('link', { name: '快增' }).getAttribute('href')).toBe('/research-notes/cn/000002')
    expect(screen.getByTitle(/≤ \(1\+30%\)³ ÷ 1.10³ × 15 = 24.8×/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: '稳价' })).toBeNull()
  })

  it('手机宽度（≤640px）每家公司一张卡片：列出粗算的合理价、买入参考与距买入参考，候选按钮与主线切换照常可用', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px'), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const list = await screen.findByRole('list', { name: '价值回归公司列表' })
    expect(document.querySelector('.radar-table--value')).toBeNull()
    const card = within(list).getAllByRole('listitem')[0]
    expect(within(card).getByRole('heading', { level: 4 }).textContent).toContain('稳价')
    const terms = within(card).getAllByRole('term').map(t => t.textContent)
    expect(terms).toEqual(expect.arrayContaining(['现价', '粗算合理价', '粗算参考价', '距参考价']))
    expect(card.textContent).toContain('稳健型 · 价值回归')
    const add = within(card).getByRole('button', { name: /加入候选/ })
    fireEvent.click(add)
    expect(within(card).getByRole('button', { name: /已候选/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /快速增长/ }))
    const growth = screen.getByRole('list', { name: '快速增长公司列表' })
    expect(within(growth).getByRole('link', { name: '快增' })).toBeTruthy()
    expect(within(growth).getAllByRole('term').map(t => t.textContent)).toEqual(expect.arrayContaining(['现价', 'PE', 'PE 上限', '余量']))
  })

  it('页头显示两份数据的数据日；带统一外壳且落后超过允许天数时标「已过期」，HTML 回退报文件缺失', async () => {
    const envelope = (asOf: string) => ({
      schemaVersion: 2, source: [{ id: 'lynch-inputs', url: null, fetchedAt: null }], asOf, generatedAt: `${asOf}T22:00:00Z`,
      frequency: 'daily', expectedLagDays: 3, calendar: 'us', units: {}, currency: null, status: 'complete',
    })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('lynch.json')) return new Response(JSON.stringify({ ...envelope('2026-10-01'), data: lynch }), { status: 200 })
      if (url.includes('dcf-prefill')) return new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
      return new Response('', { status: 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const note = await screen.findByRole('note', { name: '数据更新时间' })
    await vi.waitFor(() => expect(note.textContent).toContain('市盈率 2026-10-01'))
    expect(within(note).getByText('已过期')).toBeTruthy()
    await vi.waitFor(() => expect(note.textContent).toContain('股价 数据文件缺失'))
  })

  it('市场与主线写进网址：从 ?market=&lane= 恢复，回到默认时删掉参数', async () => {
    const Search = () => <output data-testid="search">{useLocation().search}</output>
    render(<MemoryRouter initialEntries={['/radar?lane=growth']}><Radar /><Search /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: '快增' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: '稳价' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /港股/ }))
    expect(new URLSearchParams(screen.getByTestId('search').textContent!).toString()).toBe('lane=growth&market=hk')
    expect(screen.queryByRole('link', { name: '快增' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /价值回归/ }))
    fireEvent.click(screen.getByRole('button', { name: /全部/ }))
    expect(screen.getByTestId('search').textContent).toBe('')
    expect(screen.getByRole('link', { name: '稳价' })).toBeTruthy()
    cleanup()
    render(<MemoryRouter initialEntries={['/radar?market=xx&lane=yy']}><Radar /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: '稳价' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /全部/ }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('机会雷达页：估值偏高得离谱的公司另列', () => {
  it('不进正式名单和计数，单独一组写明原因', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('dcf-prefill') ? { ...lib, items: [item('000001', '稳价', { px: 25 })] } : url.includes('lynch.json') ? lynch : null
      return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const summary = await screen.findByText('这个估值可能算高了，先不当便宜（1 家）')
    expect(within(summary.closest('details')!).getByRole('link', { name: '稳价' })).toBeTruthy()
    expect(screen.getByText('当前没有符合条件的公司。')).toBeTruthy()
    expect(screen.getByRole('button', { name: /价值回归/ }).textContent).toContain('0')
  })
})

describe('机会雷达页：最上面的结论与手机先露几家', () => {
  it('读到数据后说清几家过检查、要做什么', async () => {
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const card = await screen.findByTestId('radar-plain')
    expect(card.textContent).toMatch(/现在有 \d+ 家公司过了检查/)
    expect(card.textContent).toContain('不是买入建议')
  })

  it('按最新财报仔细看过的公司，写出新结论，并在上面数出还不够便宜的几家', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const refs = { items: { 'cn:000001': { n: '稳价', r: '观察', w: { d: '2026-12-25', g: 18 }, q: { price: 30, priceDate: '2026-12-23', currency: 'CNY' } } } }
      const body = url.includes('dcf-prefill') ? lib : url.includes('lynch.json') ? lynch : url.includes('company-refs') ? refs : null
      return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    expect((await screen.findByRole('link', { name: '先不买，约 18.00 元才算便宜' })).getAttribute('href')).toBe('/research-notes/cn/000001')
    const row = screen.getByText('看电脑初筛依据').closest('tr')!
    expect(row.cells[2].textContent).toBe('30.00 元')
    expect(row.cells[3].textContent).toContain('先不买，约 18.00 元才算便宜复核于 2026-12-25')
    const details = row.querySelector('details')!
    expect(details.open).toBe(false)
    expect(details.textContent).toContain('可信度')
    expect(screen.getByTestId('radar-plain').textContent).toContain('其中按最新财报仔细看过、还不够便宜的1 家')
  })

  it('电脑上直接列出电脑当初为什么挑它，只有粗算价格收着', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === MQ.lg, media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const refs = { items: { 'cn:000001': { n: '稳价', r: '观察', w: { d: '2026-12-25', g: 18 }, q: { price: 30, priceDate: '2026-12-23', currency: 'CNY' } } } }
      const body = url.includes('dcf-prefill') ? lib : url.includes('lynch.json') ? lynch : url.includes('company-refs') ? refs : null
      return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const fold = (await screen.findByText('看电脑粗算的价格')).closest('details')!
    expect(fold.open).toBe(false)
    expect(fold.textContent).toContain('粗算合理价')
    expect(fold.querySelector('.radar-signal')).toBeNull()
    expect(fold.closest('td')!.querySelectorAll('.radar-signal').length).toBeGreaterThan(0)
  })

  it('手机卡片：看过、还不便宜的只摆便宜价和还要再跌多少，电脑粗算的数收进折叠；回避的不写便宜价', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px'), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = { price: 30, priceDate: '2026-12-23', currency: 'CNY' }
      const refs = { items: { 'cn:000001': { n: '稳价', r: '观察', w: { d: '2026-12-25', g: 24 }, q }, 'cn:000002': { n: '快增', r: '回避', w: { d: '2026-12-25', g: 10 }, q } } }
      const body = url.includes('dcf-prefill') ? lib : url.includes('lynch.json') ? lynch : url.includes('company-refs') ? refs : null
      return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    await screen.findByRole('link', { name: '12 月 25 日新结论' })
    const cardOf = (label: string) => within(screen.getByRole('list', { name: label })).getAllByRole('listitem')[0]
    const visible = (card: HTMLElement) => [...card.querySelectorAll('dt')].filter(x => !x.closest('details')).map(x => x.textContent)
    const card = cardOf('价值回归公司列表')
    expect(visible(card)).toEqual(['现价', '便宜价', '还要再跌'])
    expect(card.querySelector('dl')!.textContent).toContain('20%')
    const fold = within(card).getByText(/电脑当初为什么挑它/).closest('details')!
    expect(fold.open).toBe(false)
    expect(fold.textContent).toContain('粗算合理价')
    fireEvent.click(screen.getByRole('button', { name: /快速增长/ }))
    expect(visible(cardOf('快速增长公司列表'))).toEqual(['现价'])
  })

  it('名单里每一家都看过、都还不便宜：标题直接说结论，列出最近的和先不碰的；换市场时家数跟着变', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = { price: 30, priceDate: '2026-12-23', currency: 'CNY' }
      const refs = { items: { 'cn:000001': { n: '稳价', r: '观察', w: { d: '2026-12-25', g: 24 }, q }, 'cn:000002': { n: '快增', r: '回避', w: { d: '2026-12-25', g: 10 }, q } } }
      const body = url.includes('dcf-prefill') ? lib : url.includes('lynch.json') ? lynch : url.includes('company-refs') ? refs : null
      return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const card = await screen.findByTestId('radar-plain')
    await vi.waitFor(() => expect(card.textContent).toContain('电脑挑出 2 家，按最新财报看完，没有一家够便宜'))
    expect(card.textContent).toContain('先都不买')
    expect(card.textContent).toContain('稳价再跌 20%（到 24 元）')
    expect(card.textContent).toContain('先不碰快增')
    expect(document.querySelector('.radar-table .radar-mos')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /港股/ }))
    expect(screen.getByTestId('radar-plain').textContent).toContain('港股里现在没有公司过检查')
  })

  it('读取中与读取失败时不给结论', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    expect(screen.queryByTestId('radar-plain')).toBeNull()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByTestId('radar-plain')).toBeNull()
  })

  it('手机上名单先露 3 家，「再看」后全部列出', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px'), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    const items = ['1', '2', '3', '4', '5'].map(i => item(`00001${i}`, `稳价${i}`, { px: 30 }))
    const types = Object.fromEntries(items.map(x => [`cn:${x.c}`, lynch['cn:000001']]))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('dcf-prefill') ? { ...lib, items } : url.includes('lynch.json') ? types : null
      return new Response(body ? JSON.stringify(body) : '', { status: body ? 200 : 404 })
    }))
    render(<MemoryRouter><Radar /></MemoryRouter>)
    const list = await screen.findByRole('list', { name: '价值回归公司列表' })
    expect(within(list).getAllByRole('heading', { level: 4 })).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: '再看 2 家' }))
    expect(within(list).getAllByRole('heading', { level: 4 })).toHaveLength(5)
  })
})
