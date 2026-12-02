// 「仓位控制建议」组件：赔率、胜率输入、手填赔率、林奇分类对照。持仓与研究数据全是虚构的。
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument } from '../types'
import type { HoldingResearch } from '../holdingResearch'
import { FAKE_OWNER_ROWS } from './modelPortfolioTestData'
import { PositionSizingSection, type SizingLine } from './PositionSizingSection'

vi.mock('../../portfolio-rebalance/data', async () => (await import('./modelPortfolioTestData')).priceDataMock)

const doc: PlanDocument = { ...createEmptyPlan('2026-11-25T21:00:00.000Z', 'sizing'), research: FAKE_OWNER_ROWS.map(r => ({ ...r })) }
const LINES: SizingLine[] = [
  { code: 'MSFT', name: '微软', theme: '科技', label: 'MSFT 微软', target: 14 },
  { code: 'GOOGL', name: '谷歌', theme: '科技', label: 'GOOGL 谷歌', target: 9 },
  { code: 'BTC', name: '比特币', theme: '加密', label: 'BTC 比特币', target: 12, kind: 'crypto' },
]
const RESEARCH: Record<string, HoldingResearch> = {
  // b = (520 − 400) ÷ (400 − 340) = 2
  MSFT: { scenario: { market: 'us', price: 400, priceDate: '2026-11-27', bear: 340, base: 520 }, lynch: { t: '稳健型', g: 10, rg: 12, pe: 30 } },
  // 现价高于基准：没有可用情景
  GOOGL: { scenario: { market: 'us', price: 180, priceDate: '2026-11-27', bear: 100, base: 150 }, lynch: { t: '缓慢增长型', g: -60, rg: 25, pe: 600 } },
  BTC: { scenario: null, lynch: null },
}

const renderIt = () =>
  render(
    <MemoryRouter>
      <PositionSizingSection doc={doc} lines={LINES} themeCap={0.2} drawdownLine={0.25} loadResearch={async () => RESEARCH} />
    </MemoryRouter>,
  )
const rowOf = (code: string) => within(screen.getByTestId('ip-sizing-table')).getByRole('row', { name: new RegExp(code) })

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('PositionSizingSection', () => {
  it('从研究情景算赔率与凯利；没有可用情景的显示原因并可手填赔率', async () => {
    renderIt()
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    // p = 50%，b = 2 → 全凯利 25%，半凯利 12.5%；档位 14%（科技合计 23% > 20% → 主题分摊 20 × 14/23 ≈ 12.2%）
    const msft = rowOf('MSFT')
    expect(msft.textContent).toContain('25.0%')
    expect(msft.textContent).toContain('12.5%')
    expect(msft.textContent).toContain('主题分摊 12.2%')
    expect(msft.textContent).toContain('胜率要高于 33% 凯利才大于 0')

    const googl = rowOf('GOOGL')
    expect(googl.textContent).toContain('没有可用情景')
    expect(googl.textContent).toContain('现价已不低于基准情景价')
    expect(googl.textContent).toContain('没有赔率，只按硬上限')
    fireEvent.change(within(googl).getByRole('spinbutton', { name: 'GOOGL 赔率 b（手填）' }), { target: { value: '3' } })
    // b = 3，p = 50% → 全凯利 33.3%
    expect(rowOf('GOOGL').textContent).toContain('33.3%')
    expect(JSON.parse(localStorage.getItem('ip-position-sizing-v1')!).b).toEqual({ GOOGL: 3 })

    expect(rowOf('BTC').textContent).toContain('不是公司，没有研究页情景')
  })

  it('胜率是主观输入：改了重算并记在本机', async () => {
    renderIt()
    await waitFor(() => expect(rowOf('MSFT').textContent).toContain('2.00'))
    fireEvent.change(within(rowOf('MSFT')).getByRole('spinbutton', { name: /MSFT 胜率/ }), { target: { value: '30' } })
    // p = 30%，b = 2 → 0.3 − 0.7/2 < 0 → 0
    expect(rowOf('MSFT').textContent).toContain('0.0%')
    expect(JSON.parse(localStorage.getItem('ip-position-sizing-v1')!).p).toEqual({ MSFT: 30 })
    cleanup()
    renderIt()
    await waitFor(() => expect((within(rowOf('MSFT')).getByRole('spinbutton', { name: /MSFT 胜率/ }) as HTMLInputElement).value).toBe('30'))
  })

  it('林奇分类对照：未分类、分类存疑、持仓只数与他的建议并列，基金分布标明不是给个人的建议', async () => {
    renderIt()
    const cls = screen.getByTestId('ip-sizing-class')
    await waitFor(() => expect(cls.textContent).toContain('稳健型'))
    expect(cls.textContent).toContain('他自己基金的分布，不是给个人的建议')
    expect(within(cls).getByRole('row', { name: /未分类/ }).textContent).toContain('BTC')
    expect(screen.getByTestId('ip-sizing-odd').textContent).toContain('GOOGL 显示为缓慢增长型')
    expect(screen.getByTestId('ip-sizing-compare').textContent).toContain('持仓 3 只（含比特币）')
    expect(screen.getByText(/他没有给个人开过百分比配方/)).toBeTruthy()
  })
})
