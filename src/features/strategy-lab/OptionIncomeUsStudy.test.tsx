import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/option-income-us.json'
import OptionIncomeUsStudy from './OptionIncomeUsStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-091 卖期权收入策略当股票部分', () => {
  it('状态与结论来自回测结果：两个防守型候选都不通过，不改综合策略', () => {
    render(<OptionIncomeUsStudy />)
    const card = screen.getByTestId('lab-option-income-us')
    expect(card.id).toBe('lab-option-income-us')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('防守型')
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-option-income-us-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.B.cagr))
    expect(answer).toContain(pct(data.main.C2.mdd))
    expect(answer).toContain(pct(data.main.H.mdd))
    // 年化落后超过事先容差（综合策略 0.5、单独持有 1.0 个百分点）
    expect(data.main.C1.cagr - data.main.B.cagr).toBeLessThan(-0.5)
    expect(data.main.C2.cagr - data.main.H.cagr).toBeLessThan(-1)
    expect(data.gates.C1.failed).toContain('D2')
    expect(data.gates.C2.failed).toContain('D2')
  })

  it('主表 6 行；门槛表 9 行（D1–D3、R1–R6），C2 的回撤门槛 D1 过、C1 不过', () => {
    render(<OptionIncomeUsStudy />)
    const rows = within(screen.getByTestId('lab-option-income-us-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[2].textContent).toContain(pct(data.main.K1.mdd))
    const gateRows = within(screen.getByTestId('lab-option-income-us-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(gateRows[0].textContent).toContain('不过')
    expect(data.gates.C2.rows.find(r => r.id === 'D1')!.pass).toBe(true)
    expect(data.gates.C1.rows.find(r => r.id === 'D1')!.pass).toBe(false)
  })

  it('危机段、分段（含 2015 / 2020 / 2023 年起）、利率分组、ETF 与探索网格全部列出', () => {
    render(<OptionIncomeUsStudy />)
    expect(within(screen.getByTestId('lab-option-income-us-crises')).getAllByRole('row')).toHaveLength(data.crises.length + 1)
    expect(data.crises.map(c => c.key)).toEqual(['1987', '2000-02', '2008', '2020', '2022'])
    expect(data.segments.map(s => s.key)).toEqual(expect.arrayContaining(['2015', '2020', '2023']))
    expect(within(screen.getByTestId('lab-option-income-us-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 1)
    expect(within(screen.getByTestId('lab-option-income-us-rates')).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByTestId('lab-option-income-us-etf')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-option-income-us-explore')).getAllByRole('row').slice(1)).toHaveLength(10)
    const x6 = data.explore.find(r => r.id === 'X6')!
    expect(screen.getByTestId('lab-option-income-us-x6').textContent).toContain(pct(x6.mdd))
    const c2020 = data.crises.find(c => c.key === '2020')!
    expect(c2020.PUT_gross).toBeLessThan(c2020.H)
  })
})
