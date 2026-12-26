import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import KplFunds from './KplFunds'
import { fundsFixture, fundsHistoryFixture } from '../../features/kpl-funds/fixtures'
import { asKplFunds, asKplFundsHistory } from '../../features/kpl-funds/model'

const renderPage = () => render(<MemoryRouter initialEntries={['/market-mood/funds']}><KplFunds /></MemoryRouter>)
const stubByUrl = (map: Record<string, unknown>, missingStatus = 404) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const key = Object.keys(map).find(k => String(url).includes(k))
  if (!key) return { ok: false, status: missingStatus, json: async () => null }
  const body = map[key]
  if (body instanceof Error) throw body
  return { ok: true, status: 200, json: async () => body }
}))
const dualOk = (full: unknown = fundsFixture(), hist: unknown = fundsHistoryFixture()) => stubByUrl({
  'kpl-funds-history.json': hist,
  'kpl-funds.json': full,
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('盘后资金页 · 双源', () => {
  it('双源成功：曲线用更新历史、四榜标注归档日期', async () => {
    dualOk(); renderPage()
    const tables = await screen.findAllByRole('table')
    expect(tables.map(t => within(t).getAllByRole('row').length)).toEqual([31, 31, 16, 16])
    expect(screen.getByText(/曲线 \/ 当日摘要：2026-12-01/)).toBeTruthy()
    expect(screen.getByText(/个股与行业排行：2026-11-17/)).toBeTruthy()
    expect(screen.getByText(/以下排行取自 2026-11-17 的盘后存档/)).toBeTruthy()
    const market = screen.getByRole('region', { name: '沪深两市的大额订单，买得多还是卖得多？' })
    expect(market.textContent).toContain('正数是买得多，负数是卖得多。')
    expect([...market.querySelectorAll('dt')].slice(0, 3).map(el => el.textContent)).toEqual(['大单和超大单合计', '其中：超大单', '其中：大单'])
    expect(screen.getByRole('heading', { name: '大单净买入最多的股票' })).toBeTruthy()
    expect(screen.getByLabelText('个股主力净流入 Top 30 · 归档 2026-11-17')).toBeTruthy()
    expect(screen.getByText(/主力资金是数据供应商/)).toBeTruthy()
    expect(screen.getByText(/异动、对倒、压单、托单/)).toBeTruthy()
    expect(screen.getByText(/与开盘啦官方无关/)).toBeTruthy()
    expect(screen.getByRole('tab', { name: '资金' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('img', { name: '沪深主力资金净流入历史走势' })).toBeTruthy()
    expect(screen.getAllByText('−5.00 亿').length).toBeGreaterThan(0)
    fireEvent.click(within(screen.getByRole('group', { name: '历史范围' })).getByText('20 日'))
    expect(screen.getByRole('img', { name: '沪深主力资金净流入历史走势' })).toBeTruthy()
  })

  it('历史倒退时曲线回退完整文件，四榜仍标注旧归档日', async () => {
    dualOk(fundsFixture(), fundsHistoryFixture({
      asOf: '2026-11-10',
      history: [
        { date: '2026-11-09', main: 1e8, small: null, medium: null, large: null, superLarge: null },
        { date: '2026-11-10', main: 2e8, small: null, medium: null, large: null, superLarge: null },
      ],
    }))
    renderPage()
    expect(await screen.findByText(/曲线 \/ 当日摘要：2026-11-17/)).toBeTruthy()
    expect(screen.getByText(/沿用存档/)).toBeTruthy()
    expect(screen.getByText(/个股与行业排行：2026-11-17/)).toBeTruthy()
    expect(screen.getAllByText('−2.00 亿').length).toBeGreaterThan(0)
  })

  it('仅完整榜：仍展示四榜与回退曲线', async () => {
    stubByUrl({ 'kpl-funds.json': fundsFixture() })
    renderPage()
    expect(await screen.findByText(/曲线 \/ 当日摘要：2026-11-17/)).toBeTruthy()
    expect(screen.getByText(/暂时无法读取最新资金走势/)).toBeTruthy()
    expect(screen.getAllByRole('table')).toHaveLength(4)
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('仅历史文件：展示曲线、四榜空态与不可用说明', async () => {
    stubByUrl({ 'kpl-funds-history.json': fundsHistoryFixture() })
    renderPage()
    expect(await screen.findByText(/曲线 \/ 当日摘要：2026-12-01/)).toBeTruthy()
    expect(screen.getByText(/暂时无法读取排行/)).toBeTruthy()
    expect(screen.getByText(/个股 \/ 行业排行暂不可用/)).toBeTruthy()
    expect(screen.getByText(/历史曲线仍按交易日更新/)).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it.each([
    ['双源空/HTML', { 'kpl-funds.json': null, 'kpl-funds-history.json': '<!doctype html><html></html>' }],
    ['双源半份', { 'kpl-funds.json': { version: 1 }, 'kpl-funds-history.json': { version: 1 } }],
  ])('%s 显示 LoadError 与重试', async (_label, map) => {
    stubByUrl(map); renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('双源 404 / 解析异常 / 网络错误可重试', async () => {
    for (const setup of [
      () => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 }))),
      () => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => { throw new SyntaxError('HTML') } }))),
      () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') })),
    ]) {
      setup(); renderPage()
      expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
      expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
      cleanup()
    }
  })

  it('完整榜损坏但历史有效：仍显示曲线侧', async () => {
    dualOk({ version: 1 }, fundsHistoryFixture())
    renderPage()
    expect(await screen.findByText(/曲线 \/ 当日摘要：2026-12-01/)).toBeTruthy()
    expect(screen.getByText(/暂时无法读取排行/)).toBeTruthy()
    expect(screen.getByRole('img', { name: '沪深主力资金净流入历史走势' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('卸载时只放弃等待：共享请求不取消，重新进入复用', () => {
    const fetcher = vi.fn((_url: string, _init: RequestInit) => new Promise(() => {}))
    vi.stubGlobal('fetch', fetcher)
    const page = renderPage(); page.unmount()
    expect(fetcher.mock.calls.every(c => c[1].signal?.aborted === false)).toBe(true)
    renderPage()
    expect(fetcher.mock.calls.map(c => String(c[0])).filter(u => u.includes('kpl-funds')).length).toBeGreaterThanOrEqual(2)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

describe('盘后资金页 · 大白话', () => {
  it('有数据：卡片先说当天大单流向；排行块收起且先露结论', async () => {
    dualOk(); renderPage()
    const card = await screen.findByTestId('kf-verdict')
    expect(card.textContent).toContain('12 月 1 日：大单资金（主力资金）整体流出 5.00 亿元')
    expect(card.textContent).toContain('不是买入信号')
    expect(document.querySelector('#kf-stock-in details')?.hasAttribute('open')).toBe(false)
    expect(document.querySelector('#kf-market details')?.hasAttribute('open')).toBe(true)
    const more = screen.getAllByRole('button', { name: '再看 24 只' })[0]
    fireEvent.click(more)
    expect(more.textContent).toBe('收起')
  })
  it('两份文件都没有 / 读取失败：不给结论', async () => {
    stubByUrl({}); renderPage()
    await screen.findByRole('alert')
    expect(screen.queryByTestId('kf-verdict')).toBeNull()
  })
})

describe('资金运行时模型（页面侧回归）', () => {
  it('完整与历史校验互斥', () => {
    expect(asKplFunds(fundsFixture())).not.toBeNull()
    expect(asKplFundsHistory(fundsHistoryFixture())).not.toBeNull()
    expect(asKplFunds(fundsHistoryFixture())).toBeNull()
    expect(asKplFundsHistory(fundsFixture())).toBeNull()
  })
})

describe('盘后资金页 · 新浪口径排行', () => {
  const sina = () => {
    const f = fundsFixture()
    const strip = (rows: typeof f.stocks.inflow) => rows.map(r => ({ ...r, superLarge: null, large: null }))
    return {
      ...f,
      stocks: { inflow: strip(f.stocks.inflow), outflow: strip(f.stocks.outflow) },
      industries: { inflow: strip(f.industries.inflow).map((r, i) => ({ ...r, code: `sw2_${480100 + i}` })), outflow: strip(f.industries.outflow).map((r, i) => ({ ...r, code: `sw2_${480200 + i}` })) },
      rankingSource: { id: 'sina', label: '新浪' },
      sources: [...f.sources, { label: '新浪财经 · 个股资金流向', url: 'https://vip.stock.finance.sina.com.cn/moneyflow/#!ssggzj' }],
    }
  }
  it('申万二级行业代码与新浪来源通过校验；不分超大单、大单时隐藏两列并说明口径', async () => {
    expect(asKplFunds(sina())).not.toBeNull()
    dualOk(sina()); renderPage()
    const tables = await screen.findAllByRole('table')
    expect(within(tables[0]).queryByText('超大单')).toBeNull()
    expect(within(tables[2]).getAllByText('申万二级').length).toBe(15)
    expect(screen.getByText(/排行为新浪财经口径/)).toBeTruthy()
  })
})
