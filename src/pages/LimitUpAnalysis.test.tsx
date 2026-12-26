import React from 'react'
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LimitUpAnalysis from './LimitUpAnalysis'
const valid = { code: 200, data: { plate_stock: [{ secu_name: '医药', change: .02, plate_stock_up_num: 1, stock_list: [{ secu_code: 'sz000710', secu_name: '贝瑞基因', time: '2026-09-30 09:33:06', last_px: 10, change: .1, cmc: 100000000, up_num: '4天2板' }] }] } }
afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals() })
async function show(date: string, response: unknown, status = 200) {
  vi.useFakeTimers(); vi.setSystemTime(new Date(`${date}T08:00:00Z`))
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(response), { status }))
  vi.stubGlobal('fetch', fetcher)
  await act(async () => { render(<MemoryRouter><LimitUpAnalysis /></MemoryRouter>) })
  return fetcher
}
describe('每日涨停状态展示', () => {
  it('休市显示最近交易日和真实股票，切换模式重新请求', async () => {
    const fetcher = await show('2026-10-02', valid)
    expect(screen.getByRole('status').textContent).toContain('休市')
    expect(screen.getByRole('status').textContent).toContain('数据日期：2026-09-30')
    expect(screen.getByText('贝瑞基因')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: '只看涨停' })))
    expect(String(fetcher.mock.calls[fetcher.mock.calls.length - 1]?.[0])).toContain('up_limit=0')
  })
  it('默认显示涨停梯队，可切到板块明细并点梯队里的概念跳转', async () => {
    await show('2026-09-30', valid)
    expect(screen.getByRole('region', { name: '涨停梯队图' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: '概念板块' })).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: '板块明细' })))
    expect(screen.getByRole('group', { name: '概念板块' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '涨停梯队图' })).toBeNull()
  })
  it('接口故障显示错误而不显示无数据结论', async () => {
    await show('2026-09-30', { error: '失败' }, 502)
    expect(screen.getByRole('status').textContent).toContain('接口失败')
    expect(screen.getByText(/HTTP 502/)).toBeTruthy()
    expect(screen.queryByText('暂无涨停股票数据')).toBeNull()
  })
  it('交易日空列表明确显示数据源为空', async () => {
    await show('2026-09-30', { code: 200, data: { plate_stock: [] } })
    expect(screen.getByRole('status').textContent).toContain('为交易日，数据源返回空列表')
    expect(screen.queryByText(/HTTP 502/)).toBeNull()
  })
})

it('离开再回来保留日期、模式和缓存，不重新请求', async () => {
  const fetcher = await show('2026-10-02', valid)
  await act(async () => fireEvent.click(screen.getByRole('checkbox', { name: '只看涨停' })))
  expect(fetcher).toHaveBeenCalledTimes(2)
  cleanup()
  await act(async () => { render(<MemoryRouter><LimitUpAnalysis /></MemoryRouter>) })
  expect(screen.getByText('贝瑞基因')).toBeTruthy()
  expect((screen.getByRole('checkbox', { name: '只看涨停' }) as HTMLInputElement).checked).toBe(false)
  expect((screen.getByLabelText('查询日期') as HTMLInputElement).value).toBe('2026-10-02')
  expect(fetcher).toHaveBeenCalledTimes(2)
})
it('手动刷新失败保留已有数据和原获取时间', async () => {
  const fetcher = await show('2026-09-30', valid)
  const originalTime = screen.getByText(/数据来源：财联社/).textContent
  vi.setSystemTime(new Date('2026-09-30T08:03:00Z'))
  fetcher.mockRejectedValueOnce(new Error('网络断开'))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '刷新数据' })))
  expect(screen.getByText('贝瑞基因')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toContain('刷新失败')
  expect(screen.getByText(/网络断开/)).toBeTruthy()
  expect(screen.getByText(/数据来源：财联社/).textContent).toBe(originalTime)
})
it('缓存过期返回页面先保留旧数据，再刷新', async () => {
  const fetcher = await show('2026-09-30', valid)
  cleanup(); vi.setSystemTime(new Date('2026-09-30T08:06:00Z'))
  fetcher.mockRejectedValueOnce(new Error('网络断开'))
  await act(async () => { render(<MemoryRouter><LimitUpAnalysis /></MemoryRouter>) })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(screen.getByText('贝瑞基因')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toContain('刷新失败')
})

it('损坏缓存不导致页面崩溃，而是重新加载', async () => {
  sessionStorage.setItem('limit-up:data:v1', JSON.stringify({ '2026-09-30:1': { status: 'ready', dataDate: '2026-09-30', fetchedAt: '2026-09-30T08:00:00Z', concepts: [{ name: '损坏板块', stocks: [] }] } }))
  const fetcher = await show('2026-09-30', valid)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(screen.getByText('贝瑞基因')).toBeTruthy()
})

describe('涨停分析页签键盘', () => {
  it('只有当前页签在 Tab 顺序里；方向键切换；Tab 能离开页签', async () => {
    await show('2026-09-30', valid)
    const list = screen.getByRole('tablist', { name: '涨停视图' })
    const ladder = screen.getByRole('tab', { name: '涨停梯队' })
    const plates = screen.getByRole('tab', { name: '板块明细' })
    expect(ladder.getAttribute('tabindex')).toBe('0')
    expect(plates.getAttribute('tabindex')).toBe('-1')

    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(plates.getAttribute('aria-selected')).toBe('true')
    expect(plates.getAttribute('tabindex')).toBe('0')
    expect(document.activeElement).toBe(plates)

    fireEvent.keyDown(list, { key: 'Home' })
    expect(ladder.getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(list, { key: 'End' })
    expect(plates.getAttribute('aria-selected')).toBe('true')

    // Tab 离开：下一个可聚焦控件不应仍是页签
    plates.focus()
    const focusables = Array.from(
      document.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
    ).filter(el => el.tabIndex >= 0)
    const idx = focusables.indexOf(plates)
    const next = focusables[idx + 1]
    expect(next).toBeTruthy()
    expect(next?.getAttribute('role')).not.toBe('tab')
  })

})

it('板块明细表头可排序，复制本板块写入剪贴板', async () => {
  const two = { code: 200, data: { plate_stock: [{ secu_name: '医药', change: .02, plate_stock_up_num: 2, stock_list: [
    { secu_code: 'sz000710', secu_name: '贝瑞基因', time: '2026-09-30 09:33:06', last_px: 10, change: .1, cmc: 100000000, up_num: '1天1板' },
    { secu_code: 'sz000001', secu_name: '平安银行', time: '2026-09-30 09:31:00', last_px: 20, change: .1, cmc: 200000000, up_num: '1天1板' },
  ] }] } }
  await show('2026-09-30', two)
  const writeText = vi.fn(async () => undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  await act(async () => fireEvent.click(screen.getByRole('tab', { name: '板块明细' })))
  const order = (): string[] => screen.getAllByText(/贝瑞基因|平安银行/).map(el => el.textContent ?? '')
  expect(order()).toEqual(['贝瑞基因', '平安银行'])
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /现价/ })))
  expect(order()).toEqual(['平安银行', '贝瑞基因'])
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /现价/ })))
  expect(order()).toEqual(['贝瑞基因', '平安银行'])
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '复制本板块' })))
  expect(writeText).toHaveBeenCalledWith('贝瑞基因(000710)、平安银行(000001)')
})

describe('涨停页的大白话结论', () => {
  it('有数据：先说几只涨停、最多几天，梯队按层收起', async () => {
    await show('2026-09-30', valid)
    const card = screen.getByTestId('limitup-plain')
    expect(card.textContent).toContain('9 月 30 日1 只股票涨到当天上限。')
    expect(card.textContent).toContain('这里只回看当天行情。今天不用跟着买。')
    expect(card.textContent).toContain('医药（1 只）')
    expect(screen.getByText('4 天里涨停 2 次：贝瑞基因。')).toBeTruthy()
    expect(document.querySelectorAll('details.pf-fold[open]')).toHaveLength(0)
  })

  it('休市时卡片用数据日期，其他只报数量', async () => {
    await show('2026-10-02', { ...valid, data: { plate_stock: [{ ...valid.data.plate_stock[0], secu_name: '其他' }] } })
    const card = screen.getByTestId('limitup-plain')
    expect(card.querySelector('time')?.dateTime).toBe('2026-09-30')
    expect(card.textContent).toContain('未单列题材的股票1 只')
    expect(card.textContent).not.toContain('涨停最多的板块')
  })

  it('空列表和接口失败都不出结论', async () => {
    await show('2026-09-30', { code: 200, data: { plate_stock: [] } })
    expect(screen.queryByTestId('limitup-plain')).toBeNull()
    cleanup(); sessionStorage.clear()
    await show('2026-09-30', { error: '失败' }, 502)
    expect(screen.queryByTestId('limitup-plain')).toBeNull()
  })
})

it('含 ST 股时写明几只，没有就不写；并说明为什么不用跟', async () => {
  const base = valid.data.plate_stock[0]
  const st = { ...base.stock_list[0], secu_code: 'sz000001', secu_name: '*ST样本' }
  await show('2026-09-30', { code: 200, data: { plate_stock: [{ ...base, plate_stock_up_num: 2, stock_list: [...base.stock_list, st] }] } })
  const card = screen.getByTestId('limitup-plain').textContent
  expect(card).toContain('2 只股票涨到当天上限')
  expect(card).toContain('含 1 只 ST（风险警示）股票')
  expect(card).toContain('没有检验过能赚钱')
  cleanup(); sessionStorage.clear()
  await show('2026-09-30', valid)
  expect(screen.getByTestId('limitup-plain').textContent).not.toContain('风险警示')
})
