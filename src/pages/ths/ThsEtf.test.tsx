import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ThsEtf from './ThsEtf'
import { etfFixture } from '../../features/ths-etf/fixtures'
import { asThsEtf } from '../../features/ths-etf/model'
import real from '../../../public/data/ths-tab-etf.json'

const renderPage = () => render(<MemoryRouter initialEntries={['/ths-mood/etf']}><ThsEtf /></MemoryRouter>)
const stub = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('同花顺 · ETF资金页', () => {
  it('宽基汇总、按指数、全市场排行、调仓名单与口径', async () => {
    stub(etfFixture()); renderPage()
    expect(await screen.findByText(/数据日期：2026-11-17/)).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'ETF资金' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText(/与同花顺官方无关/)).toBeTruthy()
    expect(screen.getByText(/看不出买家是谁/)).toBeTruthy()
    expect(screen.getByText(/一次性回补/)).toBeTruthy()
    expect(screen.getByRole('img', { name: '宽基 ETF 每日申购净流入' })).toBeTruthy()
    expect(screen.getAllByText('+52.00 亿').length).toBeGreaterThan(0)
    expect(screen.getAllByText('—').length).toBeGreaterThan(0) // 缺失不显示 0
    const inflow = screen.getAllByRole('region', { name: '宽基 · 当日净流入前 20' })[0]
    expect(within(inflow).getAllByRole('row')).toHaveLength(21)
    expect(within(inflow).getAllByText('+20.00 亿')[0].className).toContain('mm-up')
    const outflow = screen.getAllByRole('region', { name: '宽基 · 当日净流出前 20' })[0]
    expect(within(outflow).getAllByText('−20.00 亿')[0].className).toContain('mm-down')
    fireEvent.click(within(screen.getByRole('group', { name: '统计区间' })).getByText('近 20 日'))
    expect(screen.getByText(/在这个区间没有净流入/)).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: 'ETF 类别' })).getByText('跨境'))
    expect(screen.getAllByRole('region', { name: '跨境 · 近 20 日净流出前 20' })[0]).toBeTruthy()
    expect(screen.getByText(/沪深300：调入 1 只 \/ 调出 1 只/)).toBeTruthy()
    expect(screen.getByText('中钨高新')).toBeTruthy()
    expect(screen.getByText(/名单待解析/)).toBeTruthy()
    expect(screen.getByText(/没有给出「预计被动资金净买入」/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '国家队持仓' }).getAttribute('href')).toBe('/invest/national-team')
  })
  it('顶部卡片说清钱进还是出；缺数时不写成 0；加载失败时不出结论', async () => {
    stub(etfFixture()); renderPage()
    expect((await screen.findByTestId('ths-etf-summary')).textContent).toContain('11 月 17 日的大盘指数基金名单。合计净流入 52.00 亿元')
    cleanup()
    const x = etfFixture(); x.broad.total.flow1 = null; x.broad.total.flow20 = null
    stub(x); renderPage()
    const card = await screen.findByTestId('ths-etf-summary')
    expect(card.textContent).toContain('11 月 17 日，名单里的大盘指数基金合计还算不出')
    expect(card.textContent).not.toContain('宽基类')
    expect(screen.getByRole('heading', { name: /名单里的.*2 只.*大盘指数基金/ }).closest('summary')?.textContent).toContain('近 20 个交易日合计流入还是流出，还算不出')
    const categories = screen.getByRole('heading', { name: '按类别汇总' }).closest('summary')
    expect(categories?.textContent).toContain('这里只算有数据的基金。宽基类净流入 30.00 亿元。债券类净流出 1.00 亿元。')
    cleanup()
    stub(null); renderPage()
    await screen.findByRole('alert')
    expect(screen.queryByTestId('ths-etf-summary')).toBeNull()
  })
  it('深交所缺席：给出说明、仅沪市合计，并标注行情推断日期', async () => {
    const x = etfFixture()
    x.broad.total = { flow1: null, flow5: null, flow20: null, scale: null }
    x.broad.partial = { scope: 'sse', n: 21, flow1: 1.2e9, flow5: null, flow20: 2.7e10, scale: 8.5e11 }
    x.exchanges = {
      sse: { status: 'ok', source: 'sse', date: '2026-11-17', n: 925 },
      szse: { status: 'unavailable', source: null, date: '2026-11-16', n: 0, inferredDates: ['2026-11-16'], reason: '深交所站点不可达' },
    }
    stub(x); renderPage()
    expect(await screen.findByText(/深交所 2026-11-17 的 ETF 份额暂缺/)).toBeTruthy()
    expect(screen.getByText(/深交所份额最新到 2026-11-16/)).toBeTruthy()
    expect(screen.getByTestId('ths-etf-summary').textContent).toContain('名单里的大盘指数基金合计还算不出。上海的基金合计净流入 12.00 亿元。')
    expect(screen.getByText('当日（仅沪市）')).toBeTruthy()
    expect(screen.getAllByText('+12.00 亿').length).toBeGreaterThan(0)
    expect(screen.getByText(/深交所 2026-11-16 的份额取自腾讯行情/)).toBeTruthy()
    expect(screen.getByText(/仅沪市（深交所份额暂缺）/)).toBeTruthy()
  })
  it('份额折算：口径写明折算不算申赎，并列出识别出的折算', async () => {
    const x = etfFixture()
    x.splits = [
      { date: '2026-11-05', code: '512220', name: 'TMTETF景顺', status: 'split', k: 3, adjusted: 'next' },
      { date: '2026-11-10', code: '512000', name: '券商ETF', status: 'split', k: 0.5, adjusted: 'next' },
      { date: '2026-11-17', code: '159517', name: '中证800增强ETF', status: 'pending' },
    ]
    stub(x); renderPage()
    expect(await screen.findByText(/份额折算（拆分、合并）当天不算申购赎回/)).toBeTruthy()
    expect(screen.getByText(/TMTETF景顺（512220）2026-11-05 约 1 拆 3；券商ETF（512000）2026-11-10 约 2 合 1；中证800增强ETF（159517）2026-11-17 待确认/)).toBeTruthy()
  })
  it.each([null, '<!doctype html><html></html>', { version: 1 }])('空文件或 200 HTML 回退显示 LoadError (%j)', async body => {
    stub(body); renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('404、JSON 解析异常和网络错误显示 LoadError 与重试', async () => {
    for (const fetcher of [async () => ({ ok: false, status: 404 }), async () => ({ ok: true, json: async () => { throw new SyntaxError('HTML') } }), async () => { throw new Error('offline') }]) {
      vi.stubGlobal('fetch', vi.fn(fetcher)); renderPage()
      expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
      expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
      cleanup()
    }
  })
})

describe('ETF资金运行时模型', () => {
  it('提交的真实数据文件通过校验', () => {
    expect(asThsEtf(real)).not.toBeNull()
  })
  it('完整数据通过；日期、排序方向、字符串数字、链接协议校验', () => {
    expect(asThsEtf(etfFixture())).not.toBeNull()
    for (const mutate of [
      (x: any) => { x.asOf = '2026-02-30' },
      (x: any) => { x.broad.history.reverse() },
      (x: any) => { x.broad.list[0].flow1 = '1' },
      (x: any) => { x.broad.total.flow1 = Infinity },
      (x: any) => { x.market.categories[0].rank.d1.inflow[0].flow1 = -1 },
      (x: any) => { x.market.categories[0].rank.d1.inflow.reverse() },
      (x: any) => { x.market.categories.pop() },
      (x: any) => { x.rebalance[0].url = 'javascript:alert(1)' },
      (x: any) => { x.rebalance[0].indexes[0].in[0].code = 'abc' },
      (x: any) => { x.sources = [] },
      (x: any) => { x.exchanges = { sse: { status: 'ok', source: 'sse', date: '2026-11-17', n: 925 } } },
      (x: any) => { x.exchanges = { sse: { status: 'ok', source: 'sse', date: '2026-11-17', n: 925 }, szse: { status: 'unavailable', source: null, date: null, n: 0 } } }, // 缺仅沪市合计
      (x: any) => { x.broad.partial = { scope: 'sse', n: 21, flow1: '1', flow5: null, flow20: null, scale: null } },
      (x: any) => { x.splits = [{ date: '2026-11-05', code: '512220', name: 'TMT', status: 'split', adjusted: 'next' }] }, // 折算缺比例
      (x: any) => { x.splits = [{ date: '2026-11-05', code: '512220', name: 'TMT', status: 'split', k: 3, adjusted: 'next' }, { date: '2026-11-05', code: '512220', name: 'TMT', status: 'unknown' }] },
    ]) { const x = etfFixture(); mutate(x); expect(asThsEtf(x)).toBeNull() }
  })
})
