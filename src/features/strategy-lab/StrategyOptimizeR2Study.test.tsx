import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/strategy-optimize-r2.json'
import StrategyOptimizeR2Study from './StrategyOptimizeR2Study'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-078 综合策略优化第二轮', () => {
  it('状态与结论来自回测结果：R2 历史未证伪、R1 不通过，不改综合策略', () => {
    render(<StrategyOptimizeR2Study />)
    const card = screen.getByTestId('lab-strategy-optimize-r2')
    expect(card.id).toBe('lab-strategy-optimize-r2')
    expect(data.gates.R2.verdict).toBe('历史未证伪')
    expect(data.gates.R1.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-strategy-optimize-r2-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.R2.cagr))
    expect(answer).toContain(pct(data.main.R1.cagr))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.main.H.post2010))
    expect(answer).toContain(pct(data.r2Literal.mdd))
  })

  it('主表 5 行；门槛表 9 行，R1 没有 G9、R2 没有 G8', () => {
    render(<StrategyOptimizeR2Study />)
    const rows = within(screen.getByTestId('lab-strategy-optimize-r2-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    expect(rows[0].textContent).toContain(pct(data.main.R2.mdd))
    expect(rows[1].textContent).toContain(data.main.R1.sharpe.toFixed(2))
    expect(rows[4].textContent).toContain(pct(data.main.H.cagr))

    const gateRows = within(screen.getByTestId('lab-strategy-optimize-r2-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(data.gates.R1.failed).toContain('G1')
    expect(data.gates.R2.failed).toHaveLength(0)
    expect(gateRows[0].textContent).toContain('不过')
    expect(gateRows[7].textContent).toContain('—') // G8 只适用 R1
    expect(gateRows[8].textContent).toContain('—') // G9 只适用 R2
  })

  it('谷底后第一年、2002 年假底、探索网格全部列出', () => {
    render(<StrategyOptimizeR2Study />)
    expect(within(screen.getByTestId('lab-strategy-optimize-r2-bottoms')).getAllByRole('row')).toHaveLength(data.bottoms.length + 1)
    expect(data.bottoms.length).toBe(9)
    expect(within(screen.getByTestId('lab-strategy-optimize-r2-fake')).getAllByRole('row')).toHaveLength(data.fake2002.length + 1)
    const explore = within(screen.getByTestId('lab-strategy-optimize-r2-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(15)
    const x9 = data.explore.find(r => r.id === 'X9')!
    expect(screen.getByTestId('lab-strategy-optimize-r2-x9').textContent).toContain(pct(x9.cagr))
  })
})
