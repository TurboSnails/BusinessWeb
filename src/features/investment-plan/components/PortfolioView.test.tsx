import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createEmptyPlan, type Allocation, type Exposure } from '../types'
import { PortfolioView } from './PortfolioView'

afterEach(() => cleanup())

const NOW = '2026-11-14T12:00:00.000Z'
const row = (id: string, label: string, amount: string, exposure: Exposure = { currency: null, market: null, sector: null }): Allocation => ({
  id,
  label,
  targetBps: null,
  relativeBandBps: null,
  mark: { value: { currency: 'CNY', amount }, asOf: '2026-11-01', source: 'manual', verifiedAt: NOW },
  riskTags: [],
  exposure,
  holding: null,
})

describe('PortfolioView', () => {
  it('没有金额时说明原因', () => {
    render(<PortfolioView doc={createEmptyPlan(NOW, 'p')} />)
    expect(screen.getByRole('status').textContent).toContain('还算不出敞口')
  })

  it('列出币种与市场分组、外币占比、未标注与压力测试', () => {
    const doc = {
      ...createEmptyPlan(NOW, 'p'),
      core: [row('a', '债券类', '5000.00'), row('b', '标普500', '3000.00'), row('c', '股票类', '2000.00')],
    }
    render(<PortfolioView doc={doc} />)
    const byCurrency = screen.getByRole('table', { name: '按定价币种' })
    expect(within(byCurrency).getByText('人民币')).toBeTruthy()
    expect(within(byCurrency).getByText('美元')).toBeTruthy()
    expect(within(byCurrency).getByText(/未标注/).textContent).toContain('未标注')
    expect(within(byCurrency).getByText('（股票类）')).toBeTruthy()
    expect(screen.getByRole('table', { name: '按市场' })).toBeTruthy()
    expect(screen.getByText(/非人民币定价约/).textContent).toContain('30%')
    expect(screen.getByText(/如果历史重演/)).toBeTruthy()
  })
})
