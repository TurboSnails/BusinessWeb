import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SectorRotation from './SectorRotation'

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); window.location.hash = '' })

const stock = (code: string, date: string) => ({ secu_code: code, secu_name: `股${code}`, time: `${date} 09:31:00`, last_px: 10, change: 0.1, cmc: 1e8, up_num: '2天2板' })
/** 所有日期都返回同一个板块「机器人」：前一天涨停 sz1、sz2，之后只剩 sz1 */
function stubPayload(): void {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const m = String(url).match(/date(?:%3D|=)(\d{8})/)!
    const d = m[1]; const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    const codes = date >= '2026-09-30' ? ['sz1'] : ['sz1', 'sz2']
    return new Response(JSON.stringify({ code: 200, data: { plate_stock: [
      { secu_name: '机器人', change: 0.02, plate_stock_up_num: codes.length, stock_list: codes.map(c => stock(c, date)) },
      { secu_name: 'ST板块', change: 0.05, plate_stock_up_num: 1, stock_list: [stock('sz9', date)] },
    ] } }), { status: 200 })
  }))
}

describe('板块排行标签', () => {
  it('切到板块排行显示矩阵说明，并可回到板块轮动', async () => {
    stubPayload()
    await act(async () => { render(<SectorRotation />) })
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: '板块排行' })))
    expect(screen.getByText(/近 20 个交易日出现涨停的概念板块/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: '板块轮动' })))
    expect(screen.getByRole('tab', { name: '板块轮动' }).getAttribute('aria-selected')).toBe('true')
  })
  it('#plate-ranking 直达排行视图', async () => {
    stubPayload()
    window.location.hash = '#plate-ranking'
    await act(async () => { render(<SectorRotation />) })
    expect(screen.getByRole('tab', { name: '板块排行' }).getAttribute('aria-selected')).toBe('true')
  })
  it('每格显示涨幅、涨停板数与连板率；日期新到旧；不含 ST 板块', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-30T08:00:00Z'))
    stubPayload()
    window.location.hash = '#plate-ranking'
    await act(async () => { render(<SectorRotation />) })
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy(), { timeout: 4000 })
    const table = screen.getByRole('table')
    const heads = within(table).getAllByRole('columnheader').slice(1).map(h => h.textContent)
    expect([...heads].sort().reverse()).toEqual(heads)
    expect(within(table).queryByText('ST板块')).toBeNull()
    const row = within(table).getByText('机器人').closest('tr')!
    expect(row.textContent).toContain('+2.00%')
    expect(row.textContent).toMatch(/涨停板\s*1/)
    expect(row.textContent).toMatch(/连板率\s*50\.0%/)
  })
})

describe('板块轮动结论卡', () => {
  it('有数据：写最近一天涨得最多的板块和上榜板块涨跌，长说明收在折叠里', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-30T08:00:00Z'))
    stubPayload()
    await act(async () => { render(<SectorRotation />) })
    const card = await screen.findByTestId('sector-plain')
    expect(card.querySelector('time')?.textContent).toBe('9 月 30 日')
    expect(card.textContent).toContain('在有股票涨停的概念板块里，机器人涨幅第一。')
    expect(card.textContent).toContain('1 个涨，0 个跌')
    expect(card.textContent).toContain('今天只回看行情，不用追买。')
    const note = screen.getByText('为什么别追、这张表怎么读').closest('details')!
    expect(note.open).toBe(false)
    expect(note.textContent).toContain('只用亏掉也不影响生活的一小部分钱')
  })
  it('没数据或请求失败：不出结论卡', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await act(async () => { render(<SectorRotation />) })
    await waitFor(() => expect(screen.getByText('暂无数据')).toBeTruthy(), { timeout: 4000 })
    expect(screen.queryByTestId('sector-plain')).toBeNull()
    vi.restoreAllMocks()
  })
})

describe('板块页的结论和原因', () => {
  it('板块排行最上面写最新一天涨停股最多的板块，说明收在折叠里', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-29T08:00:00Z'))
    stubPayload()
    window.location.hash = '#plate-ranking'
    await act(async () => { render(<SectorRotation />) })
    const card = await screen.findByTestId('plate-rank-plain')
    expect(card.textContent).toContain('涨停股最多的板块是机器人（2 只）。')
    expect(card.textContent).toContain('不用跟着买。哪个板块涨停多，没有检验过能赚钱。')
    expect(screen.getByText(/近 20 个交易日出现涨停的概念板块/).closest('details')!.open).toBe(false)
  })
  it('轮动表写原因，板块名旁不再有看不懂的红圆点数字', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-30T08:00:00Z'))
    stubPayload()
    await act(async () => { render(<SectorRotation />) })
    expect((await screen.findByTestId('sector-plain')).textContent).toContain('没有检验过能赚钱')
    expect(document.querySelector('.sector-count')).toBeNull()
    expect(document.querySelector('.sector-pick__name')!.textContent).toBe('机器人')
  })
})
