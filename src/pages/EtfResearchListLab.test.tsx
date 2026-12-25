import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EtfWatchPoolLab from './EtfWatchPoolLab'
import EtfResearchListLab from './EtfResearchListLab'

const pool = { asOf: '2026-11-10', rule: '规则原文', items: [{ code: '512480', name: '示例ETF', annual: 33.56, drawdown: -23.46, calmar: 1.43 }] }

function renderPage(response: () => Promise<unknown>, kind: 'macd-good' | 'hs300-timing' = 'hs300-timing') {
  vi.stubGlobal('fetch', vi.fn(response))
  return render(<MemoryRouter><EtfResearchListLab kind={kind} /></MemoryRouter>)
}
const card = () => screen.getByTestId('etf-list-plain')

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('研究名单页', () => {
  it.each([['hs300-timing', '沪深 300 '], ['macd-good', '创业板']] as const)('%s 提示停更并链接到模拟记录', async (kind, index) => {
    renderPage(async () => ({ ok: true, status: 200, json: async () => pool }), kind)
    await screen.findByRole('table')
    expect(card().querySelector('h3')!.textContent).toBe(`11 月 10 日的${index}研究名单。`)
    expect(card().textContent).toContain('停在 2026-11-10，不再更新')
    expect(screen.getByRole('link', { name: '看作者怎样做模拟记录' }).getAttribute('href')).toBe('/invest/my-rules')
    expect(screen.getByText('向左滑动表格，看后面的比较结果。')).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: /最深跌过.*最大回撤/ })).toBeTruthy()
  })

  it('行业名单首屏有记录日期、基金数和滑表提示', async () => {
    const data = { ...pool, asOf: '2025-03-07', items: [{ ...pool.items[0], years: 4 }] }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => data })))
    render(<MemoryRouter><EtfWatchPoolLab /></MemoryRouter>)
    await screen.findByRole('table')
    expect(screen.getByTestId('watch-pool-plain').textContent).toContain('3 月 7 日留下了 1 只行业基金的研究记录。')
    expect(screen.getByText('向左滑动表格，看上市年数和详情。')).toBeTruthy()
  })

  it('还没读到时只有提醒，不编日期和数量', () => {
    renderPage(() => new Promise(() => {}))
    expect(card().querySelectorAll('dl > div')).toHaveLength(0)
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('读取失败时照常提示，提醒仍在', async () => {
    renderPage(async () => ({ ok: false, status: 404, json: async () => null }))
    expect(await screen.findByText('无法加载')).toBeTruthy()
    expect(card().querySelectorAll('dl > div')).toHaveLength(0)
  })
})
