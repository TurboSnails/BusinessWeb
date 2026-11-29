import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FlashNewsPanel, { FLASH_REFRESH_MS } from './FlashNewsPanel'
import MemoryPricePanel from './MemoryPricePanel'
import UsNewsPanel from './UsNewsPanel'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
const mount = (node: React.ReactElement) => render(<MemoryRouter>{node}</MemoryRouter>)

describe('美股新闻面板', () => {
  const file = {
    schemaVersion: 1, fetchedAt: new Date().toISOString(), source: 'Yahoo', sourceUrl: 'https://finance.yahoo.com/', status: { searchFailed: [] },
    items: [
      { id: 'a', title: 'Nvidia leads chip rally', url: 'https://x.test/a', publisher: 'Reuters', time: new Date(Date.now() - 3_600_000).toISOString(), tickers: ['NVDA', '^GSPC'] },
      { id: 'b', title: 'S&P 500 hits record', url: 'https://x.test/b', publisher: 'Bloomberg', time: new Date(Date.now() - 7_200_000).toISOString(), tickers: ['^GSPC', 'SPY'] },
      { id: 'c', title: 'Nvidia earnings preview', url: 'https://x.test/c', publisher: null, time: new Date(Date.now() - 9_000_000).toISOString(), tickers: ['NVDA'] },
    ],
  }

  it('列出新闻，代码链接到个股查询，按代码筛选', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(file)))
    mount(<UsNewsPanel />)
    expect((await screen.findByText('Nvidia leads chip rally')).getAttribute('href')).toBe('https://x.test/a')
    expect(screen.getAllByRole('link', { name: 'NVDA' })[0].getAttribute('href')).toBe('/research-notes?tab=lookup&s=NVDA')
    expect(screen.queryByRole('link', { name: '^GSPC' })).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: '按相关代码筛选' })).getByRole('button', { name: '标普 500' }))
    expect(screen.queryByText('Nvidia earnings preview')).toBeNull()
    expect(screen.getByText('S&P 500 hits record')).toBeTruthy()
    expect(screen.getByText(/不构成买卖建议/)).toBeTruthy()
  })

  it('超过 12 小时未更新给出提示；读取失败显示重试', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ ...file, fetchedAt: new Date(Date.now() - 20 * 3_600_000).toISOString() })))
    mount(<UsNewsPanel />)
    expect(await screen.findByText(/已有 20 小时没有更新/)).toBeTruthy()
    cleanup()
    vi.stubGlobal('fetch', vi.fn(() => json({ error: 'x' }, 404)))
    mount(<UsNewsPanel />)
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
  })
})

describe('全球快讯面板', () => {
  const payload = (items: { code: string; title: string; titleColor?: number }[]) => ({
    code: '1', message: 'success',
    data: { fastNewsList: items.map(item => ({ summary: `【${item.title}】正文`, showTime: '2026-11-29 18:01:53', titleColor: 0, ...item })) },
  })

  it('显示快讯与重要标记，可只看重要；后台时暂停自动刷新，回到前台补刷并标出新条目', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => json(payload([{ code: '1', title: '普通快讯' }, { code: '2', title: '重要快讯', titleColor: 3 }])))
      .mockImplementation(() => json(payload([{ code: '3', title: '最新快讯' }, { code: '1', title: '普通快讯' }, { code: '2', title: '重要快讯', titleColor: 3 }])))
    vi.stubGlobal('fetch', fetchMock)
    mount(<FlashNewsPanel />)
    expect(await screen.findByText('普通快讯')).toBeTruthy()
    expect(String(fetchMock.mock.calls[0][0])).toContain('np-listapi.eastmoney.com')
    expect(screen.getByText('重要', { selector: '.usdcf-badge' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /只看重要/ }))
    expect(screen.queryByText('普通快讯')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '全部' }))

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    await act(async () => { vi.advanceTimersByTime(FLASH_REFRESH_MS * 2) })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(await screen.findByText('最新快讯')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByText('新', { selector: '.usdcf-badge' })).toBeTruthy()

    // 关闭自动刷新后不再定时请求
    fireEvent.click(screen.getByRole('checkbox', { name: /自动刷新/ }))
    await act(async () => { vi.advanceTimersByTime(FLASH_REFRESH_MS * 3) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('首次失败时给出源站链接；已有内容时刷新失败保留旧内容', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    mount(<FlashNewsPanel />)
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: /东方财富 7×24 快讯/ }).some(link => link.closest('p')?.classList.contains('usdc-fallback-link'))).toBe(true)
    cleanup()

    const fetchMock = vi.fn()
      .mockImplementationOnce(() => json(payload([{ code: '1', title: '保留的快讯' }])))
      .mockImplementation(() => json({}, 502))
    vi.stubGlobal('fetch', fetchMock)
    mount(<FlashNewsPanel />)
    expect(await screen.findByText('保留的快讯')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    expect(await screen.findByText(/最近一次刷新失败/)).toBeTruthy()
    expect(screen.getByText('保留的快讯')).toBeTruthy()
  })
})

describe('存储芯片价格面板', () => {
  const today = new Date().toISOString().slice(0, 10)
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
  const file = (dramDate: string) => ({
    schemaVersion: 1, fetchedAt: new Date().toISOString(), source: 'DRAMeXchange', sourceUrl: 'https://www.dramexchange.com/', unit: 'USD',
    groups: [
      { id: 'dram', label: 'DRAM 颗粒现货', note: '日更', cadence: 'daily', date: dramDate, time: '18:10', rangeLabel: '日内高 / 低' },
      { id: 'wafer', label: 'NAND 晶圆现货', note: '周更', cadence: 'weekly', date: dramDate, time: '14:40', rangeLabel: '周内高 / 低' },
    ],
    items: [
      { id: 'dram:ddr5', group: 'dram', name: 'DDR5 16Gb', latest: { date: dramDate, avg: 60, high: 71, low: 45, change: -0.71 }, history: [[daysAgo(31), 50], [daysAgo(8), 55], [daysAgo(1), 59], [dramDate, 60]] },
      { id: 'wafer:512', group: 'wafer', name: '512Gb TLC', latest: { date: dramDate, avg: 14.238, high: 19, low: 12, change: -0.2 }, history: [[daysAgo(14), 15], [dramDate, 14.238]] },
    ],
  })

  it('按分组列出均价与 1 日 / 1 周 / 1 月涨跌，点品项切换走势图', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(file(today))))
    mount(<MemoryPricePanel />)
    const table = await screen.findByRole('table', { name: /DRAM 颗粒现货/ })
    const row = within(table).getByRole('row', { name: /DDR5 16Gb/ })
    expect(within(row).getByText('+1.69%')).toBeTruthy() // 60 / 59
    expect(within(row).getByText('+9.09%')).toBeTruthy() // 60 / 55
    expect(within(row).getByText('+20.00%')).toBeTruthy() // 60 / 50
    expect(screen.getByRole('img', { name: /DDR5 16Gb 现货均价走势/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '512Gb TLC' }))
    expect(screen.getByRole('img', { name: /512Gb TLC 现货均价走势/ })).toBeTruthy()
    const wafer = within(screen.getByRole('table', { name: /NAND 晶圆现货/ })).getByRole('row', { name: /512Gb TLC/ })
    expect(within(wafer).getAllByText('—')).toHaveLength(2) // 周更品项没有 1 日、1 月对比
    expect(screen.queryByText(/没有更新/)).toBeNull()
  })

  it('DRAM 报价超过 7 天未更新时提示', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(file(daysAgo(10)))))
    mount(<MemoryPricePanel />)
    await waitFor(() => expect(screen.getByText(/已有 10 天没有更新/)).toBeTruthy())
  })
})
