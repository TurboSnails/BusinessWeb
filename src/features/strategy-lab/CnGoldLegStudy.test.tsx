import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/cn-gold-leg.json'
import CnGoldLegStudy from './CnGoldLegStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-103 人民币组合放黄金', () => {
  it('状态与结论来自回测结果：C1 部分成立（R3 不过）、C2 不通过（D2 不过），不改规则', () => {
    render(<CnGoldLegStudy />)
    const card = screen.getByTestId('lab-cn-gold-leg')
    expect(card.id).toBe('lab-cn-gold-leg')
    expect(data.verdict.C1).toBe('部分成立（历史）')
    expect(data.verdict.C2).toBe('不通过')
    expect(data.failedMain.C1).toEqual([])
    expect(data.failedRobust.C1).toEqual(['R3'])
    expect(data.failedMain.C2).toEqual(['D2'])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何规则')

    const answer = screen.getByTestId('lab-cn-gold-leg-answer').textContent ?? ''
    for (const k of ['B', 'C1', 'C2']) expect(answer).toContain(pct(row(k).cagr))
    for (const k of ['B', 'C1', 'K1', 'C2']) expect(answer).toContain(pct(row(k).mdd))
    expect(answer).toContain('不能算数')
  })

  it('黄金本身让回撤更深：C 对同股票比例、黄金换国债的组合回撤差为负', () => {
    render(<CnGoldLegStudy />)
    expect(data.goldEffect.C1.mddVsK).toBeLessThan(0)
    expect(data.goldEffect.C2.mddVsK).toBeLessThan(0)
    expect(row('K1').mdd).toBeGreaterThan(row('C1').mdd)
    expect(screen.getByTestId('lab-cn-gold-leg-effect').textContent).toContain('回撤深 2.15')
  })

  it('主表 8 行；门槛 9 行，C1 只有 R3 不过、C2 的 D2 不过', () => {
    render(<CnGoldLegStudy />)
    expect(within(screen.getByTestId('lab-cn-gold-leg-main')).getAllByRole('row').slice(1)).toHaveLength(8)
    const gateRows = within(screen.getByTestId('lab-cn-gold-leg-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(data.gates.C1.filter(g => !g.pass).map(g => g.id)).toEqual(['R3'])
    expect(data.gates.C2.filter(g => !g.pass).map(g => g.id)).toEqual(['D2', 'R1', 'R2', 'R3', 'R5'])
    expect(gateRows[1].textContent).toContain('D2 年化不低于对照 − 0.5：不过')
    expect(gateRows[5].textContent).toContain('R3 黄金涨跌时间随机错开（安慰剂）：不过')
  })

  it('R6 与 2020 / 2023 年起分段、大跌月份、危机段与探索网格全部列出', () => {
    render(<CnGoldLegStudy />)
    expect(within(screen.getByTestId('lab-cn-gold-leg-periods')).getAllByRole('row').slice(1)).toHaveLength(data.periods.length)
    for (const k of ['2015 年起', '2020 年起', '2023 年起', '2008 年', '2022 年']) expect(data.periods.some(p => p.label === k)).toBe(true)
    expect(within(screen.getByTestId('lab-cn-gold-leg-down')).getAllByRole('row').slice(1)).toHaveLength(5)
    expect(within(screen.getByTestId('lab-cn-gold-leg-crisis')).getAllByRole('row').slice(1)).toHaveLength(4)
    expect(within(screen.getByTestId('lab-cn-gold-leg-explore')).getAllByRole('row').slice(1)).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(19)
    expect(screen.getByTestId('lab-cn-gold-leg').textContent).toContain('不能据此采用')
    expect(screen.getByTestId('lab-cn-gold-leg-drop').textContent).toContain('判定不变')
  })
})
