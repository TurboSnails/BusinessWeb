import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/sell-in-may-intl.json'
import SellInMayIntlStudy from './SellInMayIntlStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-104 五月卖出半仓多市场确认', () => {
  it('状态与结论来自回测结果：C1 部分成立（R3 不过）、C2 历史通过，普遍成立，不改仓位规则与 L-096', () => {
    render(<SellInMayIntlStudy />)
    const card = screen.getByTestId('lab-sell-in-may-intl')
    expect(card.id).toBe('lab-sell-in-may-intl')
    expect(data.verdict.C1).toBe('部分成立（历史）')
    expect(data.verdict.C2).toBe('历史通过')
    expect(data.answer).toBe('普遍成立')
    expect(data.failed.C1).toEqual(['R3'])
    expect(data.failed.C2).toEqual([])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改 L-096 的结论')

    const answer = screen.getByTestId('lab-sell-in-may-intl-answer').textContent ?? ''
    for (const k of ['H', 'C1', 'Bavg']) expect(answer).toContain(pct(row(k).cagr))
    expect(answer).toContain(`${data.count} 个市场`)
    expect(answer).toContain(data.verdict.C2)
  })

  it('主表 3 行、分段 7 行、逐市场 20 行；C1 门槛 9 行只有 R3 不过，C2 门槛 7 行全过', () => {
    render(<SellInMayIntlStudy />)
    expect(within(screen.getByTestId('lab-sell-in-may-intl-main')).getAllByRole('row').slice(1)).toHaveLength(3)
    expect(within(screen.getByTestId('lab-sell-in-may-intl-periods')).getAllByRole('row').slice(1)).toHaveLength(7)
    expect(within(screen.getByTestId('lab-sell-in-may-intl-markets')).getAllByRole('row').slice(1)).toHaveLength(20)
    const g1 = within(screen.getByTestId('lab-sell-in-may-intl-gates-c1')).getAllByRole('row').slice(1)
    expect(g1).toHaveLength(9)
    expect(data.gates.C1.filter(g => !g.pass).map(g => g.id)).toEqual(['R3'])
    const g2 = within(screen.getByTestId('lab-sell-in-may-intl-gates-c2')).getAllByRole('row').slice(1)
    expect(g2).toHaveLength(7)
    expect(data.gates.C2.every(g => g.pass)).toBe(true)
    expect(data.count).toBeGreaterThanOrEqual(data.X)
    expect(data.markets.filter(m => m.D1 && m.D2 && m.D3)).toHaveLength(data.count)
    expect(row('C1').mdd - row('H').mdd).toBeGreaterThanOrEqual(10)
    expect(row('C1').cagr).toBeGreaterThan(row('Bavg').cagr)
  })

  it('敏感性、大跌段与探索全部列出，探索标明不能采用', () => {
    render(<SellInMayIntlStudy />)
    expect(within(screen.getByTestId('lab-sell-in-may-intl-sensitivity')).getAllByRole('row').slice(1)).toHaveLength(data.sensitivity.length)
    expect(within(screen.getByTestId('lab-sell-in-may-intl-crisis')).getAllByRole('row')).toHaveLength(data.crisis.length + 1)
    expect(within(screen.getByTestId('lab-sell-in-may-intl-explore')).getAllByRole('row').slice(1)).toHaveLength(3)
    expect(screen.getByTestId('lab-sell-in-may-intl').textContent).toContain('不能据此采用')
  })
})
