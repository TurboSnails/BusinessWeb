import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/strategy-optimize.json'
import StrategyOptimizeStudy from './StrategyOptimizeStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-077 综合策略组合优化', () => {
  it('标为不通过，结论与主表数字来自回测结果', () => {
    render(<StrategyOptimizeStudy />)
    const card = screen.getByTestId('lab-strategy-optimize')
    expect(card.id).toBe('lab-strategy-optimize')
    expect(card.textContent).toContain('不通过')
    expect(card.textContent).toContain(data.prereg)

    const answer = screen.getByTestId('lab-strategy-optimize-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.K1.cagr))
    expect(answer).toContain(pct(data.main.K2.cagr))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.main.H.post2010))

    const rows = within(screen.getByTestId('lab-strategy-optimize-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.K1.mdd))
    expect(rows[1].textContent).toContain(data.main.K2.sharpe.toFixed(2))
    expect(rows[3].textContent).toContain(pct(data.main.H.cagr))
  })

  it('门槛表与预注册一致：K1 有 8 条、K2 没有长窗口；两个候选都因回撤不过', () => {
    render(<StrategyOptimizeStudy />)
    const gateRows = within(screen.getByTestId('lab-strategy-optimize-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(data.gates.K1.rows.length)
    expect(data.gates.K1.verdict).toBe('不通过')
    expect(data.gates.K2.verdict).toBe('不通过')
    expect(data.gates.K1.failed).toContain('G2')
    expect(data.gates.K2.failed).toContain('G2')
    expect(gateRows[1].textContent).toContain('不过')
    expect(gateRows.at(-1)?.textContent).toContain('—')
  })

  it('探索网格全部列出，E3 与可投资性说明带数字', () => {
    render(<StrategyOptimizeStudy />)
    const explore = within(screen.getByTestId('lab-strategy-optimize-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(15)
    const e3 = data.explore.find(r => r.id === 'E3')!
    expect(screen.getByTestId('lab-strategy-optimize-e3').textContent).toContain(pct(e3.cagr))
    expect(screen.getByTestId('lab-strategy-optimize-e3').textContent).toContain(data.e3.timeP.toFixed(2))
    expect(screen.getByTestId('lab-strategy-optimize-etf').textContent).toContain(pct(data.etf.K1etf))
    expect(within(screen.getByTestId('lab-strategy-optimize-crises')).getAllByRole('row')).toHaveLength(data.crises.length + 2)
  })
})
