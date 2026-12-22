import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type Allocation, type Exposure, type ResearchPosition } from '../types'
import { PortfolioView } from './PortfolioView'

// 个股价格：AVGO 有 2010 年起的日线（每天跌一点），其余没有价格文件
const days: string[] = []
for (let t = Date.parse('2010-01-04'); t <= Date.parse('2023-01-31'); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10))
vi.mock('./usePriceData', () => ({
  usePriceData: (symbols: readonly string[], active: boolean) => ({
    status: active ? 'done' : 'idle',
    book: active && symbols.includes('AVGO') ? { AVGO: { dates: days, adjClose: days.map((_, i) => 100 * 0.9997 ** i) } } : {},
    names: {},
  }),
}))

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
  it('研究持仓有自己的价格就用自己的；价格覆盖不到的窗口按宽基近似并注明', () => {
    const research = {
      id: 'r1', label: '博通', instrument: { market: 'us', code: 'AVGO' }, candidateRef: null,
      mark: { value: { currency: 'CNY', amount: '5000.00' }, asOf: '2026-11-01', source: 'manual', verifiedAt: NOW },
      riskTags: [], exposure: { currency: null, market: null, sector: null }, holding: null,
    } as unknown as ResearchPosition
    const doc = { ...createEmptyPlan(NOW, 'p'), core: [row('a', '债券类', '5000.00')], research: [research] }
    render(<PortfolioView doc={doc} />)
    const table = screen.getByText(/如果历史重演/).closest('.ip-stress') as HTMLElement
    // 表里只给短的覆盖读数；逐只的近似明细在表下「说明与近似明细」里
    const gfc = within(table).getByText('2008 全球金融危机').closest('tr') as HTMLElement
    expect(gfc.textContent).toContain('1 只按宽基近似')
    const hike = within(table).getByText(/2022 美联储加息/).closest('tr') as HTMLElement
    expect(hike.textContent).not.toContain('按宽基近似')
    const notes = within(table).getByTestId('ip-stress-proxied')
    expect(notes.textContent).toContain('2008 全球金融危机：0 只用自身价格；没有当时的价格、按宽基近似：博通→标普500')
    expect(notes.textContent).not.toContain('2022')
    expect(within(table).queryByText(/全程近似/)).toBeNull()
    // 新旧两种口径都在：主列按倍数放大，另有一列是直接按宽基 1 倍的原算法
    expect(within(table).getByRole('columnheader', { name: /原算法/ })).toBeTruthy()
    expect(within(table).getByTestId('ip-stress-betas').textContent).toContain('博通：标普500的')
    const base = gfc.querySelector('.ip-stress-base')!.textContent!
    const main = gfc.querySelectorAll('td')[2].textContent!
    expect(parseFloat(main.slice(1))).toBeGreaterThan(parseFloat(base.slice(1)))
  })
})
