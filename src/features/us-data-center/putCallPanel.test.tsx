import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { putCallFixture } from './fixtures'
import PutCallPanel from './PutCallPanel'

/** 2024-12-02 起约两年的工作日；股票期权比值在 0.5–0.79 之间循环，最后一天（静态文件）0.70 */
function historyFile(): unknown {
  const rows: unknown[][] = []
  for (let t = Date.UTC(2024, 11, 2), i = 0; t <= Date.UTC(2026, 10, 25); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10)
    if ([0, 6].includes(new Date(t).getUTCDay())) continue
    const equity = 0.5 + (i % 30) / 100
    rows.push([date, Math.round((equity + 0.3) * 100) / 100, equity, 1.2, 900, 1000, 600, 1000, 1200, 1000])
    i++
  }
  return {
    schemaVersion: 1, source: [{ id: 'cboe', url: null, fetchedAt: null }], asOf: '2026-11-25', generatedAt: '2026-11-26T00:00:00Z',
    frequency: 'daily', expectedLagDays: 3, calendar: 'us', units: {}, currency: null, status: 'complete',
    sourceNote: 'n', segments: [{ source: 'daily-page', from: '2019-10-07', to: '2026-11-25', label: 'x', url: 'https://www.cboe.com/' }],
    missing: ['2026-11-21'], rows,
  }
}

const spyFile = { dates: ['2026-11-24', '2026-11-25'], close: [670, 675] }

function serve({ history = true, live = true }: { history?: boolean; live?: boolean } = {}): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url.includes('/api/grid-market')) return live ? json(putCallFixture) : json({ error: '公开数据源暂时不可用' }, 502)
    if (url.endsWith('/data/cboe-putcall-daily.json')) return history ? json(historyFile()) : new Response('nope', { status: 404 })
    if (url.endsWith('/data/portfolio-prices/SPY.json')) return json(spyFile)
    return new Response('not found', { status: 404 })
  }))
}

beforeEach(() => resetDataJsonCache())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('PutCallPanel', () => {
  it('合并长历史与现取：最新值来自接口，分位与白话句按数据计算，表格默认可见且可排序、可再显示', async () => {
    serve()
    render(<PutCallPanel />)
    const chart = await screen.findByRole('img', { name: /近1 年每日看跌看涨比走势/ })
    expect(screen.getByText(/统计日期：2026-11-27/)).toBeTruthy()
    // 接口 2026-11-27 股票期权 0.58，在近一年 0.50–0.79 的循环里偏低
    expect(screen.getByText(/股票期权比值处在近一年 \d+% 分位/)).toBeTruthy()
    expect(screen.getByRole('table', { name: /历史分位/ }).textContent).toMatch(/股票期权 0\.58/)

    const table = screen.getByRole('table', { name: '逐日看跌看涨比与 SPY 收盘价' })
    const firstRow = () => within(table).getAllByRole('row')[1]!.textContent ?? ''
    expect(firstRow()).toContain('2026-11-27')
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    fireEvent.click(screen.getByRole('button', { name: /再显示 20 行/ }))
    expect(within(table).getAllByRole('row')).toHaveLength(41)
    // 按股票期权从高到低
    const equityHead = within(table).getByRole('columnheader', { name: /^股票期权/ })
    fireEvent.click(within(equityHead).getByRole('button'))
    expect(equityHead.getAttribute('aria-sort')).toBe('descending')
    expect(firstRow()).toContain('0.79')

    // 区间切到 1 个月：表格只剩一个月；图的读屏说明跟着变
    fireEvent.click(screen.getByRole('button', { name: '1 个月' }))
    expect(screen.getByRole('img', { name: /近1 个月每日看跌看涨比走势/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /逐日数值（1 个月，\d+ 个交易日）/ })).toBeTruthy()
    expect(within(screen.getByRole('table', { name: '逐日看跌看涨比与 SPY 收盘价' })).getAllByRole('row').length).toBeLessThan(25)
    // 5 年 / 全部日值太密，均线默认打开；用户关掉后按用户的
    const maBtn = screen.getByRole('button', { name: '10 日均线' })
    expect(maBtn.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    expect(maBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(maBtn)
    fireEvent.click(screen.getByRole('button', { name: '5 年' }))
    expect(maBtn.getAttribute('aria-pressed')).toBe('false')
    void chart
  })

  it('图表键盘可用：方向键逐日移动读数，Esc 回到最新；序列开关与均线', async () => {
    serve()
    render(<PutCallPanel />)
    const chart = await screen.findByRole('img', { name: /每日看跌看涨比走势/ })
    const readout = () => document.querySelector('.usdc-pc-readout')!.textContent ?? ''
    expect(readout()).toMatch(/最新：2026-11-27/)
    chart.focus()
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(readout()).toMatch(/2026-11-25/)
    expect(document.querySelector('.usdc-pc-tip')?.textContent).toMatch(/2026-11-25.*SPY 690\.00.*本次现取/)
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(readout()).not.toMatch(/2026-11/)
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(readout()).toMatch(/最新：2026-11-27/)

    const indexBtn = screen.getByRole('button', { name: '指数期权' })
    expect(indexBtn.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(indexBtn)
    expect(indexBtn.getAttribute('aria-pressed')).toBe('false')
    expect(document.querySelector('.usdc-pc-line--index')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '10 日均线' }))
    expect(document.querySelectorAll('.usdc-pc-line--ma')).toHaveLength(2)
    expect(readout()).toMatch(/10 日均/)
  })

  it('长历史读不到时只用现取的几周；现取失败时用存档并说明', async () => {
    serve({ history: false })
    render(<PutCallPanel />)
    expect(await screen.findByText(/长历史文件暂时没读到/)).toBeTruthy()
    expect(screen.getByText(/近一年历史不足/)).toBeTruthy()
    cleanup()
    resetDataJsonCache()
    serve({ live: false })
    render(<PutCallPanel />)
    expect(await screen.findByText(/最近几周现取失败，显示已存档数据/)).toBeTruthy()
    expect(screen.getByText(/统计日期：2026-11-25/)).toBeTruthy()
  })
})
