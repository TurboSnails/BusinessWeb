import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CASH_LABEL } from '../tracking'
import { createEmptyPlan, type PlanDocument, type ResearchPosition } from '../types'
import { DAY, DAY0 } from './modelPortfolioTestData'
import { ModelTrackingView } from './ModelTrackingView'
import { ThemeRiskView } from './ThemeRiskView'

vi.mock('../../portfolio-rebalance/data', async () => (await import('./modelPortfolioTestData')).priceDataMock)
vi.mock('../../../utils/fx', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../utils/fx')>()
  const { TEST_FX: fx } = await import('./modelPortfolioTestData')
  return { ...actual, loadFxTable: vi.fn(async () => ({ data: fx, meta: null, freshness: null })) }
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const NOW = '2026-11-28T12:00:00.000Z'
const fx = { rate: '7.1', asOf: DAY0, source: 'cfets-ccpr' as const }
const r = (id: string, label: string, code: string | null, shares: string | null, amount: string | null, tags: string[] = []): ResearchPosition => ({
  id,
  label,
  mark: amount
    ? { value: { currency: 'CNY', amount: (Number(amount) * 7.1).toFixed(2) }, asOf: DAY0, source: 'manual', verifiedAt: NOW }
    : { value: null, asOf: null, source: 'manual', verifiedAt: null },
  instrument: code ? { market: code === '00700' ? 'hk' : 'us', code } : null,
  candidateRef: null,
  riskTags: tags,
  exposure: { currency: null, market: null, sector: null },
  holding: shares || amount ? { currency: 'USD', amount, cost: amount, shares, fx: amount ? fx : null } : null,
})
// 虚构组合：MSFT 10 股（400 → 412.35）、BTC 0.1 份（90000 → 95123.4）、现金 1000、一只没价格的港股
const doc = (): PlanDocument => ({
  ...createEmptyPlan(NOW, 'p'),
  research: [
    r('m', 'MSFT 微软', 'MSFT', '10', '4000.00', ['云']),
    r('b', 'BTC', null, '0.1', '9000.00', ['加密']),
    r('h', '00700 港股样例', '00700', '100', null, ['互联网']),
    r('n', 'GLD 没份额', 'GLD', null, null),
    r('c', CASH_LABEL, null, null, '1000.00', ['现金']),
  ],
})

describe('ModelTrackingView', () => {
  it('没有记份额的研究持仓时给出指引', () => {
    render(<ModelTrackingView doc={createEmptyPlan(NOW, 'p')} />)
    expect(screen.getByRole('status').textContent).toContain('还没有记了份额的研究持仓')
  })

  it('按份额买入持有，和 QQQ / SPY 同样本金对比；没价格的注明、贡献表可排序、可切美元', async () => {
    render(<ModelTrackingView doc={doc()} />)
    const summary = await screen.findByTestId('ip-track-summary')
    // 起点 1000 + 4000 + 9000 = 14000；截至 1000 + 4123.5 + 9512.34 = 14635.84 → +4.54%
    expect(screen.getByText(/本金 \$14,000\.00（含现金 \$1,000\.00）/)).toBeTruthy()
    expect(summary.textContent).toContain('+4.54%')
    // QQQ 500 → 510 = +2%，超额 2.54 个百分点
    expect(summary.textContent).toContain('+2.54 个百分点')
    expect(summary.textContent).toContain('满一年后显示年化')
    expect(screen.getByTestId('ip-track-excluded').textContent).toContain('00700 港股样例')
    expect(screen.getByText(/没记份额、未计入：GLD 没份额/)).toBeTruthy()
    expect(screen.getByText(/纸面组合/)).toBeTruthy()

    const table = screen.getByRole('table', { name: '每条持仓的收益与贡献' })
    const firstRow = () => within(table).getAllByRole('row')[1].textContent
    expect(firstRow()).toContain('BTC') // 默认按贡献从大到小
    fireEvent.click(within(table).getByRole('button', { name: /收益/ }))
    expect(firstRow()).toContain('BTC')
    fireEvent.click(within(table).getByRole('button', { name: /收益/ }))
    expect(firstRow()).toContain('MSFT')
    expect(within(table).getByText('现金')).toBeTruthy()

    const svg = screen.getByRole('img', { name: /组合与 QQQ、SPY/ })
    fireEvent.keyDown(svg, { key: 'Home' })
    expect(screen.getByTestId('ip-track-tip').textContent).toContain(DAY0)
    fireEvent.click(screen.getByRole('button', { name: '美元市值' }))
    expect(screen.getByRole('img', { name: /美元市值走势/ })).toBeTruthy()
    expect(screen.getByText(/截至 2026-11-27/)).toBeTruthy()
  })

  it('自选起点：同样份额从那天起算，可回到建仓日', async () => {
    render(<ModelTrackingView doc={doc()} />)
    const input = (await screen.findByLabelText('起点')) as HTMLInputElement
    expect(input.value).toBe(DAY0)
    fireEvent.change(input, { target: { value: DAY } })
    await waitFor(() => expect(screen.getByTestId('ip-track-waiting')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '回到建仓日' }))
    expect(await screen.findByTestId('ip-track-summary')).toBeTruthy()
  })
})

describe('研究持仓构成（主题与波动顶部）', () => {
  it('三个环形图：按主题 / 波动档位 / 资产类型，图例有占比和美元金额，悬停图例高亮', async () => {
    render(<ThemeRiskView doc={doc()} />)
    const comp = screen.getByTestId('ip-composition')
    await waitFor(() => expect(within(comp).getByTestId('ip-donut-theme')).toBeTruthy())
    const theme = within(comp).getByTestId('ip-donut-theme')
    // 现价用各自最新收盘：MSFT 4123.5、BTC 0.1 × 96000（周六）= 9600、现金 1000 → 合计 14723.5
    expect(theme.textContent).toContain('加密')
    expect(theme.textContent).toContain('65.2%')
    expect(theme.textContent).toContain('$9,600')
    expect(theme.textContent).toContain('现金')
    const asset = within(comp).getByTestId('ip-donut-asset')
    expect(asset.textContent).toContain('美股个股')
    expect(within(comp).getByTestId('ip-donut-vol').textContent).toContain('暂无')
    expect(comp.textContent).toContain('2 条按现价市值')
    expect(comp.textContent).toContain('没有金额、未计入：00700 港股样例、GLD 没份额')
    const item = within(theme).getByRole('button', { name: /加密/ })
    fireEvent.focus(item)
    expect(theme.getAttribute('data-hot')).toBe('加密')
    expect(item.getAttribute('aria-pressed')).toBe('true')
    fireEvent.blur(item)
    expect(theme.getAttribute('data-hot')).toBeNull()
  })
})
