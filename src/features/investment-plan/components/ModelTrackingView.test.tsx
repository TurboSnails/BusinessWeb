import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ownerMarks } from '../ownerMarks'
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
  it('给了档位：多一列「档位」并默认按档排序，占比下写目标、偏离大的标出；点档位卡片只看这一档，选主题会清掉档位筛选', async () => {
    // MSFT 目标 20%（实际约 28%，偏离大）、BTC 目标 65%
    const tiers = { m: { tier: 2, label: '第二档', target: 20 }, b: { tier: 1, label: '第一档', target: 65 } }
    render(<ModelTrackingView doc={doc()} tiers={tiers} pendingSlot={{ label: '中概股', tier: 2, target: 8 }} />)
    await screen.findByTestId('ip-track-summary')
    const table = screen.getByTestId('ip-holdings-table')
    expect(within(table).getByRole('columnheader', { name: /档位/ }).getAttribute('aria-sort')).toBe('ascending')
    const codes = within(table).getAllByRole('rowheader').map(h => h.textContent)
    expect(codes[0]).toContain('BTC')
    expect(codes[1]).toContain('MSFT')
    const msftRow = within(table).getAllByRole('row').find(row => row.textContent?.includes('MSFT'))!
    expect(msftRow.querySelector('.ip-target.is-drift')?.textContent).toMatch(/目标 20% ↑/)

    const strip = screen.getByTestId('ip-tiers')
    expect(within(strip).getByRole('button', { name: /第二档/ }).textContent).toContain('中概股待选 · 预留 8%')
    expect(table.textContent).not.toContain('中概股')
    const first = within(strip).getByRole('button', { name: /第一档/ })
    fireEvent.click(first)
    expect(first.getAttribute('aria-pressed')).toBe('true')
    expect(within(table).getAllByRole('rowheader').map(h => h.textContent).join()).not.toContain('MSFT')
    expect(within(table).getByText(/「第一档」小计/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^云/ }))
    expect(first.getAttribute('aria-pressed')).toBe('false')
    expect(within(table).getAllByRole('rowheader').map(h => h.textContent).join()).toContain('MSFT')
  })

  it('给了 linkFor：持仓的代码和名称链到站内公司页，现金不链', async () => {
    render(
      <MemoryRouter>
        <ModelTrackingView doc={doc()} linkFor={code => (code === 'MSFT' ? { href: '/research-notes/us/MSFT', title: '打开站内研究页' } : null)} />
      </MemoryRouter>,
    )
    await screen.findByTestId('ip-track-summary')
    const table = screen.getByTestId('ip-holdings-table')
    const link = within(table).getByRole('link', { name: /MSFT/ })
    expect(link.getAttribute('href')).toBe('/research-notes/us/MSFT')
    expect(within(table).getAllByRole('link')).toHaveLength(1)
  })

  it('没有记份额的研究持仓时给出指引', () => {
    render(<ModelTrackingView doc={createEmptyPlan(NOW, 'p')} />)
    expect(screen.getByRole('status').textContent).toContain('还没有记了份额的研究持仓')
  })

  it('按份额买入持有，和 QQQ / SPY 同样本金对比：关键数字、持仓表（可排序、可筛选）、没价格的注明、可切美元', async () => {
    render(<ModelTrackingView doc={doc()} />)
    const summary = await screen.findByTestId('ip-track-summary')
    const kpis = screen.getByTestId('ip-kpis')
    // 起点 1000 + 4000 + 9000 = 14000；截至 1000 + 4123.5 + 9512.34 = 14635.84 → +4.54%
    expect(screen.getByText(/本金 \$14,000\.00（含现金 \$1,000\.00）/)).toBeTruthy()
    expect(summary.textContent).toContain('+4.54%')
    expect(summary.textContent).toContain('+$636')
    // QQQ 500 → 510 = +2%，超额 2.54 个百分点
    expect(kpis.textContent).toContain('+2.54 个百分点')
    expect(summary.textContent).toContain('满一年后显示年化')
    expect(kpis.textContent).toContain('$14,636')
    expect(screen.getByTestId('ip-track-excluded').textContent).toContain('00700 港股样例')
    expect(screen.getByText(/没记份额、未计入收益：GLD 没份额/)).toBeTruthy()
    expect(screen.getByText(/纸面组合/)).toBeTruthy()

    const table = screen.getByTestId('ip-holdings-table')
    const bodyRows = () => within(table).getAllByRole('row').filter(r => r.closest('tbody'))
    const firstRow = () => bodyRows()[0].textContent
    expect(firstRow()).toContain('BTC') // 默认按市值从大到小
    const btc = bodyRows()[0]
    expect(btc.textContent).toContain('$90,000.00') // 成本价 = 9000 / 0.1
    expect(btc.textContent).toContain('$95,123.40')
    expect(btc.querySelector('td.is-up')).toBeTruthy() // 涨红
    fireEvent.click(within(table).getByRole('button', { name: /^收益/ }))
    expect(firstRow()).toContain('BTC')
    fireEvent.click(within(table).getByRole('button', { name: /^收益/ }))
    expect(firstRow()).toContain('MSFT')
    expect(within(table).getByRole('button', { name: /^收益/ }).closest('th')!.getAttribute('aria-sort')).toBe('ascending')
    // 没有价格的照样列出（现价、收益为 —），现金固定在最后
    expect(table.textContent).toContain('00700')
    expect(bodyRows()[bodyRows().length - 1].textContent).toContain('现金')

    const filter = screen.getByRole('group', { name: '按主题筛选持仓' })
    fireEvent.click(within(filter).getByRole('button', { name: /^加密/ }))
    expect(bodyRows()).toHaveLength(1)
    fireEvent.click(within(filter).getByRole('button', { name: /^全部/ }))
    expect(bodyRows().length).toBeGreaterThan(1)

    expect(screen.getByText('起点都当作 100')).toBeTruthy()
    const svg = screen.getByRole('img', { name: /组合与 QQQ、SPY/ })
    fireEvent.keyDown(svg, { key: 'Home' })
    expect(screen.getByTestId('ip-track-tip').textContent).toContain(DAY0)
    fireEvent.click(screen.getByRole('button', { name: '美元市值' }))
    expect(screen.queryByText('起点都当作 100')).toBeNull()
    expect(screen.getByText('市值（美元）')).toBeTruthy()
    expect(screen.getByRole('img', { name: /美元市值走势/ })).toBeTruthy()
    expect(screen.getByText(/截至 2026-11-27/)).toBeTruthy()
  })

  it('建仓日之后还没有收盘价：关键数字显示建仓时的值，不留空图', async () => {
    render(<ModelTrackingView doc={doc()} />)
    const input = (await screen.findByLabelText('起点')) as HTMLInputElement
    fireEvent.change(input, { target: { value: DAY } })
    expect(await screen.findByTestId('ip-track-waiting')).toBeTruthy()
    const kpis = screen.getByTestId('ip-kpis')
    expect(kpis.getAttribute('data-waiting')).toBe('true')
    expect(kpis.textContent).toContain('下一个收盘后开始计算')
    expect(screen.queryByRole('img', { name: /组合与 QQQ、SPY/ })).toBeNull()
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

it('总览与明细按美元计盈亏，含现金算组合比例，筛选和改图表日期不会重置累计盈亏', () => {
  const plan = doc()
  plan.research = [r('m', 'MSFT 微软', 'MSFT', '10', '4000.00', ['云']), r('g', 'GOOG 谷歌', 'GOOG', '5', '1000.00', ['云']), r('c', CASH_LABEL, null, null, '1000.00', ['现金'])]
  const entry = { asOf: DAY0 + ' 14:00:00', prices: { MSFT: 400, GOOG: 200, SPY: 600, QQQ: 500 } }
  const marks = ownerMarks(entry, {}, {
    asOf: DAY + ' 11:20:00', prices: { MSFT: 410, GOOG: 190, SPY: 610, QQQ: 510 },
    previousClose: { MSFT: 420, GOOG: 185, SPY: 610, QQQ: 510 },
  })
  render(<ModelTrackingView marks={marks} doc={plan} />)
  const summary = screen.getByRole('group', { name: '持仓盈亏' })
  expect(summary.textContent).toMatch(/当日盈亏.*−\$75.00.*−1.22%/)
  expect(summary.textContent).toMatch(/累计盈亏.*\+\$50.00.*\+0.83%/)
  const table = screen.getByTestId('ip-holdings-table')
  fireEvent.click(within(table).getByRole('button', { name: '当日盈亏' }))
  expect(table.querySelector('tbody tr')?.textContent).toMatch(/GOOG.*\+\$25.00.*−\$50.00/)
  fireEvent.click(within(table).getByRole('button', { name: '累计盈亏' }))
  expect(table.querySelector('tbody tr')?.textContent).toMatch(/MSFT.*−\$100.00.*\+\$100.00/)
  fireEvent.click(screen.getByRole('button', { name: /^云/ }))
  expect(table.querySelector('tfoot')?.textContent).toMatch(/−\$75.00.*−1.46%.*\+\$50.00.*\+1.00%/)
  fireEvent.change(screen.getByLabelText('起点'), { target: { value: DAY } })
  expect(summary.textContent).toContain('+$50.00')
  expect(table.querySelector('tfoot')?.textContent).toContain('−$75.00')
})

it('没有行情时不报零盈亏，只有现价时仍能算累计盈亏', () => {
  const plan = doc()
  plan.research = [r('m', 'MSFT 微软', 'MSFT', '10', '4000.00', ['云'])]
  const entry = { asOf: DAY0 + ' 14:00:00', prices: { MSFT: 400, SPY: 600, QQQ: 500 } }
  const { rerender } = render(<ModelTrackingView doc={plan} marks={ownerMarks(entry, {}, null)} />)
  const metrics = () => [...screen.getByRole('group', { name: '持仓盈亏' }).querySelectorAll('strong')].map(s => s.textContent)
  expect(metrics()).toEqual(['$4,000.00', '—', '—'])
  const latest = { asOf: DAY + ' 14:00:00', prices: { ...entry.prices, MSFT: 405.5 } }
  rerender(<ModelTrackingView doc={plan} marks={ownerMarks(entry, {}, latest)} />)
  expect(metrics()).toEqual(['$4,055.00', '—', '+$55.00 +1.38%'])
})
