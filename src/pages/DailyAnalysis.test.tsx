import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DailyAnalysis from './DailyAnalysis'
import { dailySnapshot } from '../features/daily-analysis/fixtures'

vi.mock('../components/pulse/HeatmapSection', () => ({ default: () => null }))
vi.mock('../services/api', () => ({ fetchMarketDataByType: async () => [], fetchSectorCategories: async () => [], fetchUSSectorCategories: async () => [] }))

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear() })
const mount = () => render(<MemoryRouter><DailyAnalysis /></MemoryRouter>)
function respond(snapshot = dailySnapshot()) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('/api/daily-analysis') ? snapshot : { schemaVersion: 1, snapshots: [] }))))
}

describe('新版每日分析', () => {
  it('进入页面自动展示市场数据并链接旧版，不改写手工复盘', async () => {
    const original = JSON.stringify([{ date: '2026-09-30', ztCount: 99 }])
    localStorage.setItem('pulse_daily_reviews', original)
    respond(); mount()
    expect(await screen.findByText('2026-10-12', { selector: 'time' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /历史旧版/ }).getAttribute('href')).toBe('/daily-analysis/legacy')
    expect(screen.queryByRole('button', { name: /录入今日/ })).toBeNull()
    expect(within(screen.getByRole('region', { name: '涨跌停与连板' })).getByText('69')).toBeTruthy()
    expect(within(screen.getAllByRole('region', { name: '成交金额前五' })[0]).getByText('中际旭创')).toBeTruthy()
    expect(localStorage.getItem('pulse_daily_reviews')).toBe(original)
  })

  it('刷新失败保留上次行情并显示失败状态，缺失值不显示为零', async () => {
    respond(); mount()
    await screen.findByText('2026-10-12', { selector: 'time' })
    await waitFor(() => expect(screen.getByRole('button', { name: /刷新数据/ }).hasAttribute('disabled')).toBe(false))
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })))
    fireEvent.click(screen.getByRole('button', { name: /刷新数据/ }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('2026-10-12', { selector: 'time' })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '涨跌停与连板' })).getByText('69')).toBeTruthy()
    const rate = screen.getByText('跌停封板率').closest('div')!
    expect(rate.textContent).toContain('—')
  })

  it('可以查看自动归档的历史交易日，历史选择不会被后台刷新跳走', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('/api/daily-analysis') ? dailySnapshot() : { schemaVersion: 1, snapshots: [dailySnapshot('2026-10-09')] }))))
    mount()
    await screen.findByRole('option', { name: /2026-10-09/ })
    fireEvent.change(screen.getByRole('combobox', { name: '查看交易日' }), { target: { value: '2026-10-09' } })
    expect(screen.getByText('2026-10-09', { selector: 'time' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /刷新数据/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /刷新数据/ }).hasAttribute('disabled')).toBe(false))
    expect(screen.getByText('2026-10-09', { selector: 'time' })).toBeTruthy()
  })

  it('全无数据时显示可重试状态，不呈现一整页假零值', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })))
    mount()
    expect(await screen.findByText('暂未取得复盘数据')).toBeTruthy()
    expect(screen.getByRole('button', { name: /刷新数据/ })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '涨跌停与连板' })).toBeNull()
    expect(screen.queryByTestId('daily-plain')).toBeNull()
  })

  it('大白话卡片按当天数据下结论；缺的写「没拿到」，各块收起只留一句', async () => {
    const before = dailySnapshot('2026-10-09'); before.metrics.volume = 16000
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('/api/daily-analysis') ? dailySnapshot() : { schemaVersion: 1, snapshots: [before] }))))
    mount()
    await screen.findByRole('option', { name: /2026-10-09/ })
    const card = screen.getByTestId('daily-plain')
    expect(card.textContent).toContain('10 月 12 日：涨停 69 只，跌停 8 只。沪深成交比前一交易日少')
    expect(card.textContent).toContain('上涨 / 下跌没拿到')
    expect(card.textContent).toContain('沪深两市比前一交易日少 622 亿元')
    expect(screen.getByRole('region', { name: '市场概况' }).querySelector('details')!.open).toBe(true)
    const stats = screen.getByRole('region', { name: '涨跌停与连板' })
    expect(stats.querySelector('details')!.open).toBe(false)
    expect(stats.textContent).toContain('涨停 69 只、跌停 8 只，连续涨停的有 13 只。')
    fireEvent.change(screen.getByRole('combobox', { name: '查看交易日' }), { target: { value: '2026-10-09' } })
    expect(screen.getByTestId('daily-plain').textContent).toContain('你在看 10 月 9 日的历史记录')
  })

  it('盘中数据写明还会变，也不和前一天比成交额', async () => {
    const live = dailySnapshot(); live.session = 'intraday'; live.metrics.upCount = 3000; live.metrics.downCount = 2000
    respond(live); mount()
    const card = await screen.findByTestId('daily-plain')
    expect(card.textContent).toContain('10 月 12 日盘中：上涨的股票比下跌的多')
    expect(card.textContent).toContain('现在是盘中，还会变')
    expect(card.textContent).toContain('3000 家 / 2000 家')
    expect(card.textContent).toContain('还没收盘，不比')
  })

  it('超时后恢复刷新按钮，不会永久停留在加载状态', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })))
    mount()
    await act(() => vi.advanceTimersByTimeAsync(20000))
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: /刷新数据/ }).hasAttribute('disabled')).toBe(false)
  })

  it('实时接口超时时仍加载已成功下载的静态历史快照', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((url: string, options: RequestInit) => {
      if (!String(url).includes('/api/daily-analysis')) return Promise.resolve(new Response(JSON.stringify({ schemaVersion: 1, snapshots: [dailySnapshot('2026-10-09')] })))
      return new Promise((_resolve, reject) => options.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))
    }))
    mount()
    await act(() => vi.advanceTimersByTimeAsync(20000))
    expect(screen.getByText('2026-10-09', { selector: 'time' })).toBeTruthy()
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: /刷新数据/ }).hasAttribute('disabled')).toBe(false)
  })

  it('部分行情源失败时保留同日已取得的完整数据，并提示失败', async () => {
    respond(); mount()
    await screen.findByText('2026-10-12', { selector: 'time' })
    await waitFor(() => expect(screen.getByRole('button', { name: /刷新数据/ }).hasAttribute('disabled')).toBe(false))
    const partial = dailySnapshot()
    partial.fetchedAt = '2026-10-12T09:30:00.000Z'
    partial.metrics.ztCount = null
    partial.upStocks = []; partial.ladder = []
    partial.sources.find(source => source.id === 'limitUp')!.status = 'unavailable'
    partial.sources.find(source => source.id === 'turnoverRank')!.status = 'ready'
    respond(partial)
    fireEvent.click(screen.getByRole('button', { name: /刷新数据/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /刷新数据/ }).hasAttribute('disabled')).toBe(false))
    expect((await screen.findByRole('alert')).textContent).toMatch(/^涨停、成交额排名这次没取全/)
    expect(within(screen.getByRole('region', { name: '涨跌停与连板' })).getByText('69')).toBeTruthy()
  })

  it('开盘前的上一交易日快照不会阻止开盘后的自动刷新', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-12T01:14:00.000Z'))
    const previous = dailySnapshot('2026-10-09'); previous.session = 'previous'
    respond(previous); mount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    const initial = vi.mocked(fetch).mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(120000))
    expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(initial)
  })
})
