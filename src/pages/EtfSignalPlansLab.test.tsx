import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EtfSignalPlansLab from './EtfSignalPlansLab'
import { loadPlanBundle } from '../features/etf-signal-plans/load-plans'

vi.mock('../features/etf-signal-plans/load-plans', () => ({ loadPlanBundle: vi.fn() }))
vi.mock('../features/etf-signal-plans/PlanPriceChart', () => ({ PlanPriceChart: () => <div /> }))

const load = vi.mocked(loadPlanBundle)
const show = () => render(<MemoryRouter><EtfSignalPlansLab /></MemoryRouter>)
afterEach(() => { cleanup(); load.mockReset() })

describe('三方案回测', () => {
  it('数据没到时不出结论', () => {
    load.mockReturnValue(new Promise(() => {}))
    show()
    expect(screen.queryByTestId('etf-plans-card')).toBeNull()
  })

  it('读取失败时只给失败提示', async () => {
    load.mockRejectedValue(new Error('网络错误'))
    show()
    expect(await screen.findByText('这次没算出来')).toBeTruthy()
    expect(screen.queryByTestId('etf-plans-card')).toBeNull()
  })

  it('基金代码与测试日期排在结果之前，区分累计收益和最后一天的持有状态', async () => {
    const bars = Array.from({ length: 300 }, (_, i) => {
      const close = 1 + Math.sin(i / 9) * 0.1 + i * 0.001
      return { date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), open: close, high: close * 1.01, low: close * 0.99, close }
    })
    const plans = (['cyb', 'hs', 'macd'] as const).map(key => ({ key, name: `方案 ${key}`, holding: false, signals: [], pendingBuy: null, pendingSell: null }))
    load.mockResolvedValue({ source: '测试', bars, plans, bullR2: () => true, bullH1: () => true } as unknown as Awaited<ReturnType<typeof loadPlanBundle>>)
    show()
    const card = await screen.findByTestId('etf-plans-card')
    expect(screen.getByRole('textbox', { name: '代码' }).compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card.textContent).toContain('半导体ETF国联安（512480）的 3 种买卖规则')
    expect(card.textContent).toContain(`测试从 ${bars[120].date} 到 ${bars.at(-1)!.date}`)
    expect(card.textContent).toMatch(/按规则累计[赚亏] [\d.]+%。一直拿着累计赚 [\d.]+%/)
    expect(card.textContent).toContain('规则最后一天没有持有')
    expect(card.textContent).toContain('最多跌过')
    for (const id of ['etf-plan-cyb', 'etf-plan-hs', 'etf-plan-macd', 'etf-plans-chart']) expect(document.querySelector(`#${id} > details`)).toHaveProperty('open', false)
  })
})
