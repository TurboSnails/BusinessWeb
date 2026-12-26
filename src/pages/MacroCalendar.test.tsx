import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MacroCalendar from './MacroCalendar'
import { loadDataset } from '../utils/dataJson'

vi.mock('../utils/dataJson', async original => ({
  ...await original<typeof import('../utils/dataJson')>(),
  loadDataset: vi.fn(),
}))

const load = vi.mocked(loadDataset)
const base = { kind: 'data', timeKnown: true, unit: '%', actual: null, forecast: null, previous: null, revised: null, url: 'https://wallstreetcn.com/calendar/X/overview' }
const body = {
  fetchedAt: '2026-12-18T02:00:00Z', window: { from: '2026-12-11', to: '2027-01-22' }, status: 'ok',
  items: [
    { ...base, id: 'p', at: '2026-12-16T13:30:00Z', day: '2026-12-16', country: '美国', region: 'us', title: '11月零售销售环比', importance: 3, actual: '0', forecast: '0.1', previous: '0.2' },
    { ...base, id: 'c', at: '2026-12-19T13:30:00Z', day: '2026-12-19', country: '美国', region: 'us', title: '11月CPI同比', importance: 3, forecast: '2.9', previous: '3' },
    { ...base, id: 'l', at: '2026-12-20T01:00:00Z', day: '2026-12-20', country: '中国', region: 'cn', title: '12月一年期LPR', importance: 3, forecast: '3', previous: '3', note: '人民银行没有事先公布的议息日；LPR 由报价行在政策利率（7 天逆回购）上加点报出，每月 20 日（遇节假日顺延）9 点公布' },
    { ...base, id: 'm', at: '2026-12-19T15:00:00Z', day: '2026-12-19', country: '美国', region: 'us', title: '成屋销售', importance: 2, unit: '万户' },
    { ...base, id: 'f', kind: 'event', at: '2026-12-30T19:00:00Z', day: '2026-12-31', country: '美国', region: 'us', title: '美联储公布 FOMC 12 月会议纪要', importance: 3, unit: null, url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', manual: true, note: '手动补录：按美联储「决议后三周发布」推算' },
    { ...base, id: 'e', kind: 'event', at: '2026-12-19T04:02:00Z', day: '2026-12-19', timeKnown: false, country: '日本', region: 'jp', title: '日本央行公布利率决议', importance: 4, unit: null },
  ],
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T04:00:00Z'))
  load.mockResolvedValue({ data: body, meta: null, freshness: null })
})

afterEach(() => {
  cleanup()
  load.mockReset()
  vi.useRealTimers()
})

const page = (url = '/invest/macro-calendar') => render(<MemoryRouter initialEntries={[url]}><MacroCalendar /></MemoryRouter>)

describe('宏观数据日历页', () => {
  it('默认看接下来的重要条目：北京时间、预期与前值、待定时间、央行事件', async () => {
    page()
    const day = await screen.findByRole('region', { name: /12 月 20 日/ })
    expect(within(day).getByText('12月一年期LPR')).toBeTruthy()
    expect(within(day).getByText(/人民银行没有事先公布的议息日/)).toBeTruthy()
    const friday = screen.getByRole('region', { name: /12 月 19 日/ })
    expect(within(friday).getByText('21:30')).toBeTruthy()
    expect(within(friday).getByText('2.9%')).toBeTruthy()
    expect(within(friday).getByText('待定')).toBeTruthy()
    expect(within(friday).getByText('宏观事件')).toBeTruthy()
    expect(screen.queryByText('成屋销售')).toBeNull()
    expect(screen.queryByText('11月零售销售环比')).toBeNull()
    expect(screen.getByRole('link', { name: '11月CPI同比' }).getAttribute('href')).toBe('https://wallstreetcn.com/calendar/X/overview')
  })

  it('手动补录的 FOMC 条目标出依据，链到美联储官网', async () => {
    page()
    const row = (await screen.findByText('美联储公布 FOMC 12 月会议纪要')).closest('li')!
    expect(within(row).getByText('03:00')).toBeTruthy()
    expect(within(row).getByText('手动补录：按美联储「决议后三周发布」推算')).toBeTruthy()
    expect(within(row).getByRole('link').getAttribute('href')).toContain('federalreserve.gov')
  })

  it('切到已公布、全部、按地区筛选', async () => {
    page()
    await screen.findByText('11月CPI同比')
    fireEvent.click(screen.getByRole('button', { name: '已公布' }))
    expect(screen.getByText('11月零售销售环比')).toBeTruthy()
    expect(screen.getByText('低于预期')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '接下来' }))
    fireEvent.click(screen.getByRole('button', { name: '全部条目' }))
    expect(screen.getByText('成屋销售')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '地区' })).getByRole('button', { name: '中国' }))
    expect(screen.getByText('12月一年期LPR')).toBeTruthy()
    expect(screen.queryByText('11月CPI同比')).toBeNull()
  })

  it('读取失败时给出重试', async () => {
    load.mockRejectedValueOnce(new Error('404'))
    page()
    expect(await screen.findByText('宏观日历暂时取不到，请稍后重试。')).toBeTruthy()
  })
})

it('一月把经济数据覆盖期和较远的央行日程分别标出', async () => {
  vi.setSystemTime(new Date('2027-01-02T04:00:00Z'))
  load.mockResolvedValue({ data: { ...body, items: [{ ...body.items[4], day: '2027-02-18', at: '2027-02-17T19:00:00Z' }] }, meta: null, freshness: null })
  page()
  expect(await screen.findByText(/数据日程 2026-12-11 至 2027-01-22 · 央行日程至 2027-02-18/)).toBeTruthy()
})
