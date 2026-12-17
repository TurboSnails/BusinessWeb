import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import RatingsPanel from './RatingsPanel'

const recent = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)

/** 对照真实快照口径的夹具：默认筛、维持、首次覆盖、目标价缺失、评级与目标价反向 */
const ratings = {
  schemaVersion: 1, source: 'Yahoo', sourceUrl: 'https://finance.yahoo.com/', fetchedAt: `${recent}T22:00:00Z`, asOf: recent, windowDays: 10,
  universe: { label: '站内美股公司库', count: 580, failed: 1 }, truncated: false,
  counts: { up: 2, down: 1, init: 1, targetUp: 1, targetDown: 2 },
  symbols: {
    AAPL: { m: 'us', n: '苹果' },
    BKR: { m: 'us', n: 'Baker Hughes' },
    ZTS: { m: 'us', n: 'Zoetis' },
    MAIN: { m: 'us', n: '维持样例' },
    INIT: { m: 'us', n: '首覆样例' },
    NULLT: { m: 'us', n: '无目标价' },
  },
  rows: [
    // 评级上调 + 目标价上调
    { date: recent, symbol: 'AAPL', firm: 'Alpha', action: 'up', fromGrade: 'Hold', toGrade: 'Buy', priorTarget: 200, target: 250 },
    // 评级上调 + 目标价下调（真实样本口径：BKR/UBS）
    { date: recent, symbol: 'BKR', firm: 'UBS', action: 'up', fromGrade: 'Neutral', toGrade: 'Buy', priorTarget: 69, target: 64 },
    // 维持 = 档位不变、只改目标价
    { date: recent, symbol: 'MAIN', firm: 'TD Cowen', action: 'main', fromGrade: 'Buy', toGrade: 'Buy', priorTarget: 114, target: 119 },
    // 首次覆盖：无前评级、无前目标价
    { date: recent, symbol: 'INIT', firm: 'Canaccord', action: 'init', fromGrade: null, toGrade: 'Buy', priorTarget: null, target: 490 },
    // 目标价缺失：显示 —，不能当成 $0.00
    { date: recent, symbol: 'NULLT', firm: 'Wolfe', action: 'up', fromGrade: 'Peer Perform', toGrade: 'Outperform', priorTarget: null, target: null },
    // 评级下调（凑齐 counts.down）
    { date: recent, symbol: 'ZTS', firm: 'Beta', action: 'down', fromGrade: 'Buy', toGrade: 'Hold', priorTarget: 250, target: 220 },
  ],
}

function serve(files: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const name = String(url).split('/data/')[1]
    if (!(name in files)) return new Response('not found', { status: 404 })
    return new Response(JSON.stringify(files[name]), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
}

beforeEach(() => resetDataJsonCache())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('RatingsPanel 口径与筛选', () => {
  it('单列未取到的代码，筛出评级与目标价反向变化的记录', async () => {
    serve({ 'us-analyst-ratings.json': { ...ratings, universe: { ...ratings.universe, failedSymbols: ['ERIE'] } } })
    render(<MemoryRouter><RatingsPanel /></MemoryRouter>)
    await screen.findByText(/ERIE/)
    fireEvent.click(screen.getByRole('button', { name: '方向相反' }))
    expect(screen.getByRole('link', { name: 'BKR' })).toBeTruthy()
    for (const name of ['AAPL', 'NULLT', 'MAIN', 'INIT', 'ZTS']) expect(screen.queryByRole('link', { name })).toBeNull()
  })

  it('默认「评级上下调」：隐藏维持与首次覆盖；状态计数是筛选前合计', async () => {
    serve({ 'us-analyst-ratings.json': ratings })
    render(<MemoryRouter><RatingsPanel /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: 'AAPL' })).toBeTruthy()
    expect(screen.getByText(/最新评级日：.*（UTC）/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'BKR' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'NULLT' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'MAIN' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'INIT' })).toBeNull()
    expect(screen.getByText(/默认显示评级上调和下调/)).toBeTruthy()
    expect(screen.getByText(/选择「全部」可查看首次覆盖和只调整目标价的记录/)).toBeTruthy()
    // 四个统计是快照 counts，不是当前筛出的行数
    const stats = document.querySelector('.usdc-daily-stats')!
    const valueOf = (label: string) => within(stats as HTMLElement).getByText(label).closest('.ui-stat')!.querySelector('.ui-stat__value')!.textContent
    expect(valueOf('评级上调')).toBe('2')
    expect(valueOf('评级下调')).toBe('1')
    expect(valueOf('首次覆盖')).toBe('1')
    expect(valueOf('目标价 上调 / 下调')).toBe('1 / 2')
    expect(within(stats as HTMLElement).getAllByText('筛选前合计')).toHaveLength(4)
  })

  it('「目标价变动」露出维持；「首次覆盖」「全部」口径分开', async () => {
    serve({ 'us-analyst-ratings.json': ratings })
    render(<MemoryRouter><RatingsPanel /></MemoryRouter>)
    await screen.findByRole('link', { name: 'AAPL' })

    fireEvent.click(screen.getByRole('button', { name: '目标价变动' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'MAIN' })).toBeTruthy())
    expect(within(screen.getByRole('link', { name: 'MAIN' }).closest('tr')!).getByText('维持')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'INIT' })).toBeNull() // 首覆无 prior→target 变化，不进目标价筛
    expect(screen.queryByRole('link', { name: 'NULLT' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '首次覆盖' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'INIT' })).toBeTruthy())
    expect(screen.queryByRole('link', { name: 'MAIN' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'AAPL' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'MAIN' })).toBeTruthy())
    expect(screen.getByRole('link', { name: 'INIT' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'NULLT' })).toBeTruthy()
  })

  it('目标价缺失显示 — 而不是 $0；评级上调可与目标价下调同色反向', async () => {
    serve({ 'us-analyst-ratings.json': ratings })
    render(<MemoryRouter><RatingsPanel /></MemoryRouter>)
    await screen.findByRole('link', { name: 'NULLT' })

    const nullRow = screen.getByRole('link', { name: 'NULLT' }).closest('tr')!
    expect(within(nullRow).queryByText(/\$0/)).toBeNull()
    const nullCells = within(nullRow).getAllByRole('cell')
    expect(nullCells.some(cell => cell.textContent === '—')).toBe(true)

    const bkr = screen.getByRole('link', { name: 'BKR' }).closest('tr')!
    expect(within(bkr).getByText('上调')).toBeTruthy()
    expect(within(bkr).getByText(/原 \$69\.00/)).toBeTruthy()
    expect(within(bkr).getByText(/新 \$64\.00/)).toBeTruthy()
    expect(within(bkr).getByText('−7.25%')).toBeTruthy()
    const actionCell = [...bkr.querySelectorAll('td')].find(td => td.textContent === '上调')!
    const targetCell = [...bkr.querySelectorAll('td')].find(td => td.textContent?.includes('69.00'))!
    expect(actionCell.getAttribute('data-change')).toBe('up')
    expect(targetCell.getAttribute('data-change')).toBe('down')
  })

  it('名词解释区分维持=改目标价与首次覆盖', async () => {
    serve({ 'us-analyst-ratings.json': ratings })
    render(<MemoryRouter><RatingsPanel /></MemoryRouter>)
    await screen.findByRole('link', { name: 'AAPL' })
    expect(screen.getByText('维持 / 重申')).toBeTruthy()
    expect(screen.getByText(/评级档位没变，但目标价改了/)).toBeTruthy()
    expect(screen.getByText(/这家券商第一次开始研究并给这只股票评级/)).toBeTruthy()
    expect(screen.getByText(/两者可以相反/)).toBeTruthy()
  })
})
