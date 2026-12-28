import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../utils/dataJson'
import EtfUptrendLab from './EtfUptrendLab'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  resetDataJsonCache()
})

const INDEX = {
  days: [{ d: '2026-11-26', asof: '2026-11-26', at: '2026-11-26T15:00:00', st: 'ok', n: { all: 2 }, notes: [] }],
  status: {},
  schedule: { times: [], tz: 'Asia/Shanghai' },
  source_page: '',
}

const DAY = {
  d: '2026-11-26',
  cats: ['t0', 'industry', 'broad_index', 'trend_retracement', 'new_pool', 'unique_rep'],
  rows: [
    ['20:510300', '沪深300ETF', 0],
    ['20:159915', '创业板ETF', 1 << 3],
  ],
}

function stubFetch(index = INDEX): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('index.json')) return { ok: true, status: 200, json: async () => index }
    if (url.includes('detail.json')) return { ok: true, status: 200, json: async () => ({}) }
    if (url.includes('/days/')) return { ok: true, status: 200, json: async () => DAY }
    if (url.includes('reconstructed')) return { ok: false, status: 404, json: async () => ({}) }
    return { ok: false, status: 404, json: async () => ({}) }
  }))
}

describe('EtfUptrendLab 页签键盘', () => {
  it('只有当前分类在 Tab 顺序里；方向键 / Home / End 切换并更新 aria-selected', async () => {
    stubFetch()
    render(<MemoryRouter><EtfUptrendLab /></MemoryRouter>)
    const list = await screen.findByRole('tablist', { name: '分类' })
    await waitFor(() => expect(screen.getByRole('tab', { name: /全部/ }).getAttribute('aria-selected')).toBe('true'))

    expect(screen.getByRole('tab', { name: /全部/ }).getAttribute('tabindex')).toBe('0')
    expect(screen.getByRole('tab', { name: /T\+0/ }).getAttribute('tabindex')).toBe('-1')

    fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: /T\+0/ }).getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /T\+0/ }))

    fireEvent.keyDown(list, { key: 'End' })
    expect(screen.getByRole('tab', { name: /宽基指数/ }).getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(list, { key: 'Home' })
    expect(screen.getByRole('tab', { name: /全部/ }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('EtfUptrendLab 顶部结论', () => {
  const renderPage = () => render(<MemoryRouter><EtfUptrendLab /></MemoryRouter>)

  it('读到名单后先说结论，名单与口径收起', async () => {
    stubFetch()
    renderPage()
    const card = await screen.findByTestId('up-plain')
    expect(card.textContent).toContain('同花顺 11 月 26 日的名单收录了 2 只基金。')
    expect(card.textContent).toContain('你不用跟着买')
    expect(document.querySelector('#up-snapshot > details .pf-plain')?.textContent).toBe('2026-11-26 这天共 2 只，点开可以按代码或名称搜。')
    expect(document.querySelector<HTMLDetailsElement>('#up-snapshot > details')!.open).toBe(false)
    expect(document.querySelector<HTMLDetailsElement>('#up-limit > details')!.open).toBe(false)
  })

  it('切换行情日后，首屏显示所选日期和基金数', async () => {
    const earlier = { ...INDEX.days[0], d: '2026-11-25', asof: '2026-11-25', n: { all: 1 } }
    stubFetch({ ...INDEX, days: [earlier, ...INDEX.days] })
    renderPage()
    const select = await screen.findByRole('combobox', { name: '行情日' })
    fireEvent.change(select, { target: { value: earlier.d } })
    await waitFor(() => expect(screen.getByTestId('up-plain').textContent).toContain('同花顺 11 月 25 日的名单收录了 1 只基金。'))
  })

  it('没有存档时不出结论卡片', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ...INDEX, days: [] }) })))
    renderPage()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByTestId('up-plain')).toBeNull()
  })

  it('读取失败时不出结论卡片', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })))
    renderPage()
    expect(screen.queryByTestId('up-plain')).toBeNull()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByTestId('up-plain')).toBeNull()
  })
})

describe('EtfUptrendLab 历史区间按需读取', () => {
  const period = (start_day: string) => ({ start_day, end_day: start_day, duration: 1, period_rise: 2, step_signal_count: 0, step_signal_dates: [] })
  const envelope = (periods: unknown[], reasons?: unknown) => ({ schemaVersion: 1, source: [], data: { '20:510300': { periods, reasons } } })

  it('列表只读切片，展开一行才读完整文件', async () => {
    const urls: string[] = []
    const files: Record<string, unknown> = {
      'index.json': INDEX, '2026-11-26.json': DAY,
      'detail-latest.json': envelope([period('2026-11-02')]),
      'detail.json': envelope([period('2026-11-02'), period('2025-03-04')], { '2026-11-02': [{ title: '资金流入', content: '' }] }),
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const name = String(input).split('/').at(-1)!
      urls.push(name)
      return name in files ? { ok: true, status: 200, json: async () => files[name] } : { ok: false, status: 404, json: async () => ({}) }
    }))
    render(<MemoryRouter><EtfUptrendLab /></MemoryRouter>)
    const row = (await screen.findByText('沪深300ETF')).closest('tr')!
    expect(row.textContent).toContain('2026-11-02')
    expect(urls).not.toContain('detail.json')
    fireEvent.click(row)
    expect(await screen.findByText('资金流入')).toBeTruthy()
    expect(screen.getAllByText('2025-03-04').length).toBeGreaterThan(0)
  })
})
