import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ipoFixture, moversFixture, putCallFixture, sectorFixture } from '../features/us-data-center/fixtures'
import UsDataCenter from './UsDataCenter'

let locationSearch = ''
function LocationProbe(): null {
  locationSearch = useLocation().search
  return null
}

const response = (payload: unknown, status = 200): Response => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
}) as Response

function payloadFor(url: string): unknown {
  const kind = new URL(url, 'http://localhost').searchParams.get('kind')
  if (kind === 'usdc-movers') return moversFixture
  if (kind === 'usdc-ipo') return ipoFixture
  if (kind === 'usdc-sectors') return sectorFixture
  if (kind === 'usdc-putcall') return putCallFixture
  throw new Error(`unexpected ${url}`)
}

beforeEach(() => {
  locationSearch = ''
  vi.stubGlobal('fetch', vi.fn(async (url: string) => response(payloadFor(url))))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderPage(entry = '/invest/us-data'): void {
  render(<MemoryRouter initialEntries={[entry]}><LocationProbe /><UsDataCenter /></MemoryRouter>)
}

describe('美股数据中心', () => {
  it('默认展示异动榜，写清过滤条件、时间和个股链接', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '美股数据中心' })).toBeTruthy()
    expect(screen.getByTestId('usdc-nav-movers').getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('navigation', { name: '美股数据中心功能' }).textContent).toContain('个股分析')
    expect(await screen.findByRole('link', { name: 'AAPL' })).toHaveProperty('href', 'http://localhost/research-notes?tab=lookup&s=AAPL')
    expect(screen.getByText(/股价至少 2 美元、市值至少 3 亿美元/)).toBeTruthy()
    expect(screen.getByText(/延迟约 15 分钟/)).toBeTruthy()
    expect(screen.getByText('数据仅供参考，不构成买卖建议。')).toBeTruthy()
    expect(screen.queryByText(/才进入这张榜/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '成交量激增' }))
    expect(screen.getByText(/过去三个月日均成交量的 3 倍，才进入这张榜/)).toBeTruthy()
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toContain('list=surge'))
  })

  it.each(['/invest/us-data', '/invest/us-data?tab=sectors'])('快捷入口会滚到异动榜：%s', async entry => {
    const original = Element.prototype.scrollIntoView
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    try {
      renderPage(entry)
      fireEvent.click(screen.getByRole('button', { name: /看今日涨跌榜/ }))
      const results = await screen.findByRole('region', { name: '异动榜结果' })
      expect(document.activeElement).toBe(results)
      expect(scroll.mock.contexts).toContain(results)
      expect(await within(results).findByRole('link', { name: 'AAPL' })).toBeTruthy()
    } finally { Element.prototype.scrollIntoView = original }
  })

  it('左侧功能写入地址，新股与板块使用固定样本渲染', async () => {
    renderPage()
    await screen.findByRole('link', { name: 'AAPL' })
    fireEvent.click(screen.getByTestId('usdc-nav-ipo'))
    expect(await screen.findByText('即将上市样本')).toBeTruthy()
    expect(locationSearch).toBe('?tab=ipo')
    expect(screen.getByRole('link', { name: 'SOON' }).getAttribute('href')).toBe('/research-notes?tab=lookup&s=SOON')
    expect(screen.getAllByRole('link', { name: /Nasdaq 原站/ }).length).toBeGreaterThan(0)
    expect(screen.getByText(/原站标注的更新日期：2026-11-27/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/LAST UPDATED|EDGAR/)

    fireEvent.click(screen.getByTestId('usdc-nav-sectors'))
    expect(await screen.findByText('信息技术')).toBeTruthy()
    expect(locationSearch).toBe('?tab=sectors')
    const table = screen.getByRole('table', { name: '行业与主题 ETF 区间涨跌，对照 SPY' })
    fireEvent.click(within(table).getByRole('button', { name: /1 日/ }))
    const rows = within(table).getAllByRole('row')
    expect(rows[1].textContent).toContain('SPY')
    expect(rows[2].textContent).toContain('SMH')
    expect(rows[3].textContent).toContain('XLK')
    expect(within(table).getByRole('columnheader', { name: /1 日/ }).getAttribute('aria-sort')).toBe('descending')
  })

  it('新手入口、两级窄屏导航与每个面板的白话说明', async () => {
    renderPage()
    const starters = screen.getByRole('group', { name: '新手先看' })
    expect(within(starters).getAllByRole('button')).toHaveLength(3)
    expect(screen.getByRole('note', { name: '新手说明' }).textContent).toMatch(/这是什么.*怎么看.*注意/)
    await screen.findByRole('link', { name: 'AAPL' })
    // 表头可排序，并有白话解释
    const ratio = screen.getByRole('columnheader', { name: /量比/ })
    expect(ratio.getAttribute('title')).toMatch(/近 3 个月日均成交量/)
    fireEvent.click(within(ratio).getByRole('button'))
    expect(ratio.getAttribute('aria-sort')).toBe('descending')
    expect(within(screen.getByRole('table')).getAllByRole('row')[1].textContent).toContain('SURG')
    // 按代码筛选
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'aapl' } })
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2)

    // 窄屏导航：先选分组再选功能，同样写进地址
    fireEvent.click(within(screen.getByRole('group', { name: '功能分组' })).getByRole('button', { name: /资金与期权/ }))
    expect(screen.getByText('交易结构的线索，适合有一定基础再看', { selector: '.usdc-mnav__blurb' })).toBeTruthy()
    fireEvent.click(within(starters).getByRole('button', { name: /板块追踪/ }))
    expect(locationSearch).toBe('?tab=sectors')
    expect(await screen.findByText('信息技术')).toBeTruthy()
    fireEvent.click(screen.getByTestId('usdc-mnav-ipo'))
    expect(locationSearch).toBe('?tab=ipo')
  })

  it('看跌看涨页叠加 SPY、披露来源；长历史读不到时仍用现取的几周，逐日表默认可见', async () => {
    renderPage('/invest/us-data?tab=putcall')
    expect(await screen.findByRole('img', { name: /每日看跌看涨比/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: '股票期权' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'SPY' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('link', { name: /Cboe 每日期权市场统计/ }).getAttribute('href')).toContain('cboe.com')
    expect(await screen.findByText(/长历史文件暂时没读到/)).toBeTruthy()
    expect(screen.getByRole('table', { name: '逐日看跌看涨比与 SPY 收盘价' }).textContent).toContain('2026-11-27')
  })

  it('成交量激增部分来源失败时提示可能不完整', async () => {
    vi.mocked(fetch).mockImplementation(async () => response({ ...moversFixture, mode: 'surge', partial: true }))
    renderPage()
    expect(await screen.findByText(/本榜可能不完整/)).toBeTruthy()
  })

  it('四个页签的读者文案不出现禁用措辞', async () => {
    for (const tab of ['', '?tab=ipo', '?tab=sectors', '?tab=putcall']) {
      renderPage(`/invest/us-data${tab}`)
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
      expect(document.body.textContent).not.toMatch(/机构|主力|推荐|必涨/)
      cleanup()
    }
  })

  it('加载失败可重试，空日历显示空状态', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => response({ error: '公开数据源暂时不可用' }, 502))
    renderPage()
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('link', { name: 'AAPL' })).toBeTruthy()
    cleanup()

    vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
      if (String(input).includes('kind=usdc-ipo')) return response({ ...ipoFixture, groups: { upcoming: [], priced: [], filed: [], withdrawn: [] } })
      return response(payloadFor(String(input)))
    })
    renderPage('/invest/us-data?tab=ipo')
    expect(await screen.findByText('这个月暂无新股记录')).toBeTruthy()
  })
})
