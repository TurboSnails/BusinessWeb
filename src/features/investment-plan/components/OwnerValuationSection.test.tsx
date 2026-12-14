// 「估值与财报」：每只的市盈率 / 远期 / 相对标普、下次财报，组合综合读数，公司名链到站内公司页；数据读不到时提示失败。
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadDataJson } from '../../../utils/dataJson'
import { OwnerValuationSection } from './OwnerValuationSection'

vi.mock('../ownerPortfolio', () => ({
  OWNER_LINES: [
    { code: 'AAA', name: '甲', theme: 't', tier: 1, target: 10, shares: '10', price: '1', costUsd: '10' },
    { code: 'BBB', name: '乙', theme: 't', tier: 1, target: 10, shares: '10', price: '1', costUsd: '10' },
    { code: 'CCC', name: '丙', theme: 't', tier: 1, target: 10, shares: '10', price: '1', costUsd: '10' },
  ],
}))
vi.mock('../../../utils/dataJson', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../utils/dataJson')>()
  return { ...actual, loadDataJson: vi.fn() }
})

// 甲：市值 1000、盈利 50（20×，远期 10×）；乙：市值 1000、盈利 100（10×）；丙：市值 1000、亏损 −50，远期 12.5×
const FILE = {
  schemaVersion: 1,
  generatedAt: '2026-12-14T08:00:00Z',
  asOf: '2026-12-14',
  items: {
    AAA: { status: 'ok', price: 100, trailingEps: 5, forwardEps: 10, nextEarnings: '2026-12-20', nextEarningsEstimate: false },
    BBB: { status: 'ok', price: 100, trailingEps: 10, forwardEps: 10, nextEarnings: '2027-02-01', nextEarningsEstimate: true },
    CCC: { status: 'ok', price: 100, trailingEps: -5, forwardEps: 8, nextEarnings: null, nextEarningsEstimate: null },
  },
  spx: { trailing: 25, forward: 20, trailingAsOf: '2026-12-13', forwardAsOf: '2026-12-13', updated: '2026-12-13' },
}

afterEach(() => cleanup())

const renderIt = () =>
  render(
    <MemoryRouter>
      <OwnerValuationSection today="2026-12-14" linkFor={code => (code === 'AAA' ? { href: '/research-notes/us/AAA', title: '打开站内研究页' } : null)} />
    </MemoryRouter>,
  )

describe('OwnerValuationSection', () => {
  it('每只的读数、组合综合（亏损计入 / 只算盈利）对比标普，最近的财报和链接', async () => {
    vi.mocked(loadDataJson).mockResolvedValue(FILE)
    renderIt()
    const table = await screen.findByTestId('ip-valuation-table')
    const row = (name: RegExp) => within(table).getAllByRole('row').find(r => name.test(r.textContent ?? ''))!
    expect(row(/AAA甲/).textContent).toContain('20.0×')
    expect(row(/AAA甲/).textContent).toContain('−20%') // 20 ÷ 25 − 1
    expect(row(/AAA甲/).textContent).toContain('6 天后')
    expect(row(/BBB乙/).textContent).toContain('预计')
    expect(row(/CCC丙/).textContent).toContain('亏损')
    expect(row(/CCC丙/).textContent).toContain('未公布')
    // 综合：3000 ÷ 100 = 30×（比标普 +20%）；远期 3000 ÷ 280 ≈ 10.7×；只算盈利 2000 ÷ 150 ≈ 13.3×
    expect(row(/亏损也计入/).textContent).toContain('30.0×')
    expect(row(/亏损也计入/).textContent).toContain('+20%')
    expect(row(/亏损也计入/).textContent).toContain('10.7×')
    expect(row(/只算盈利公司/).textContent).toContain('13.3×')
    expect(row(/标普 500/).textContent).toContain('25.0×')
    const summary = screen.getByTestId('ip-valuation-summary').textContent ?? ''
    expect(summary).toContain('比标普贵 20%')
    expect(summary).toContain('AAA 甲 2026-12-20')
    expect(within(table).getByRole('link', { name: /AAA/ }).getAttribute('href')).toBe('/research-notes/us/AAA')
    expect(within(table).queryByRole('link', { name: /BBB/ })).toBeNull()
  })

  it('数据读取失败时提示', async () => {
    vi.mocked(loadDataJson).mockRejectedValue(new Error('x'))
    renderIt()
    expect(await screen.findByText('估值数据读取失败，稍后再试。')).toBeTruthy()
  })
})
