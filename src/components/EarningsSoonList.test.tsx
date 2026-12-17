// 候选池「财报临近」：池里未来 14 天有财报的公司；没有时不渲染；earnings=7 显示筛选状态与取消；未就绪不报 0。
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import EarningsSoonList from './EarningsSoonList'
import type { EarningsCalendar, EarningsItem } from '../features/earnings/model'

const entry = (over: Partial<EarningsItem>): EarningsItem => ({ market: 'us', code: 'NVDA', name: '英伟达', date: '2026-11-19', time: 'amc', confirmed: true, dateSource: 'yahoo', period: 'FY2027Q3', consensus: null, lastYear: null, history: [], result: null, marketCap: null, research: null, asOf: '2026-11-14', ...over })
const CAL = { schemaVersion: 1, generatedAt: '2026-11-14T12:22:01Z', today: '2026-11-14', window: { start: '2026-10-31', end: '2026-12-26' }, sources: {}, seasons: {}, cnNotices: [],
  items: [entry({}), entry({ code: 'WMT', name: '沃尔玛', date: '2026-12-20' })] } as EarningsCalendar

const NOW = new Date('2026-11-14T17:00:00Z')
const ITEMS = [{ market: 'ndx' as const, code: 'NVDA', addedAt: '2026-10-01T00:00:00Z' }, { market: 'us' as const, code: 'WMT', addedAt: '2026-10-01T00:00:00Z' }]
const EMPTY = [{ market: 'cn' as const, code: '600519', addedAt: '2026-10-01T00:00:00Z' }]

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => { vi.restoreAllMocks() })

describe('EarningsSoonList', () => {
  it('列出池里 14 天内的财报，链接公司页与 /earnings', () => {
    render(<MemoryRouter><EarningsSoonList items={ITEMS} cal={CAL} now={NOW} /></MemoryRouter>)
    expect(screen.getByRole('region', { name: '财报临近' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '英伟达 NVDA' }).getAttribute('href')).toBe('/research-notes/ndx/NVDA')
    expect(screen.getByText('11-19 盘后公布 FY2027Q3（5 天后，已确认）')).toBeTruthy()
    expect(screen.queryByText(/沃尔玛/)).toBeNull()
    expect(screen.getByRole('link', { name: '财报前瞻' }).getAttribute('href')).toBe('/earnings')
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })
  it('没有临近财报或日历读不到时不渲染', () => {
    const { container } = render(<MemoryRouter><EarningsSoonList items={EMPTY} cal={CAL} now={NOW} /></MemoryRouter>)
    expect(container.innerHTML).toBe('')
    const none = render(<MemoryRouter><EarningsSoonList items={[{ market: 'us', code: 'NVDA', addedAt: '2026-10-01T00:00:00Z' }]} cal={null} now={NOW} /></MemoryRouter>)
    expect(none.container.innerHTML).toBe('')
  })
  it('已核实披露的条目不进列表', () => {
    const cal = { ...CAL, items: [entry({ result: { epsActual: 2.5, epsEstimate: 2.4, surprisePct: 4, revenueActual: 1e9, revenueYoY: 1, currency: 'USD', asOf: '2026-11-14', source: 'yahoo' } })] } as EarningsCalendar
    const { container } = render(<MemoryRouter><EarningsSoonList items={[{ market: 'ndx', code: 'NVDA', addedAt: '2026-10-01T00:00:00Z' }]} cal={cal} now={NOW} /></MemoryRouter>)
    expect(container.innerHTML).toBe('')
  })
  it('days=7 只列 7 日内；带 onClearFilter 时显示筛选状态与取消，并滚入视口', () => {
    const onClear = vi.fn()
    const cal = { ...CAL, items: [entry({}), entry({ code: 'COST', name: '开市客', date: '2026-11-24' })] } as EarningsCalendar
    render(<MemoryRouter><EarningsSoonList items={[...ITEMS, { market: 'us', code: 'COST', addedAt: '2026-10-01T00:00:00Z' }]} cal={cal} now={NOW} days={7} onClearFilter={onClear} /></MemoryRouter>)
    expect(screen.getByText(/财报临近 · 1/)).toBeTruthy()
    expect(screen.getByText('未来 7 天')).toBeTruthy()
    expect(screen.getByText(/已筛未来 7 天/)).toBeTruthy()
    expect(screen.queryByText(/开市客/)).toBeNull()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(screen.getByRole('region', { name: '财报临近' }).classList.contains('cand-earnings')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })
  it('days=7 且无临近时仍显示筛选状态与取消，不整段消失', () => {
    const onClear = vi.fn()
    render(<MemoryRouter><EarningsSoonList items={EMPTY} cal={CAL} now={NOW} days={7} onClearFilter={onClear} /></MemoryRouter>)
    expect(screen.getByRole('region', { name: '财报临近' })).toBeTruthy()
    expect(screen.getByText('这 7 天内没有临近财报。')).toBeTruthy()
    expect(screen.getByText(/财报临近 · 0/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })
  it('直达筛选：loading 不写 0 家或没有临近，保留取消', () => {
    const onClear = vi.fn()
    render(<MemoryRouter><EarningsSoonList items={ITEMS} cal={null} now={NOW} days={7} loading onClearFilter={onClear} /></MemoryRouter>)
    expect(screen.queryByText(/财报临近 · 0/)).toBeNull()
    expect(screen.queryByText(/没有临近财报/)).toBeNull()
    expect(screen.getByText('正在读取财报日历…')).toBeTruthy()
    expect(screen.getByRole('button', { name: '取消' })).toBeTruthy()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })
  it('直达筛选：日历 null 不写 0 家', () => {
    render(<MemoryRouter><EarningsSoonList items={ITEMS} cal={null} now={NOW} days={7} onClearFilter={() => {}} /></MemoryRouter>)
    expect(screen.queryByText(/财报临近 · 0/)).toBeNull()
    expect(screen.queryByText(/没有临近财报/)).toBeNull()
    expect(screen.getByText(/未能读取/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '取消' })).toBeTruthy()
  })
  it('直达筛选：日历过期不写 0 家', () => {
    const staleNow = new Date('2026-11-20T12:00:00Z')
    render(<MemoryRouter><EarningsSoonList items={ITEMS} cal={CAL} now={staleNow} days={7} onClearFilter={() => {}} /></MemoryRouter>)
    expect(screen.queryByText(/财报临近 · 0/)).toBeNull()
    expect(screen.queryByText(/没有临近财报/)).toBeNull()
    expect(screen.getByText(/已过期/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '取消' })).toBeTruthy()
  })
})
