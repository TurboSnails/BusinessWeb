import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/factor-sleeve-us.json'
import FactorSleeveUsStudy from './FactorSleeveUsStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-081 股票部分换大市值因子组合', () => {
  it('状态与结论来自回测结果：两个进攻型候选都不通过，不改综合策略', () => {
    render(<FactorSleeveUsStudy />)
    const card = screen.getByTestId('lab-factor-sleeve-us')
    expect(card.id).toBe('lab-factor-sleeve-us')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('进攻型')
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-factor-sleeve-us-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain(pct(data.main.B.cagr))
    expect(answer).toContain(pct(data.main.C1.post2010))
    // 年化增量都不到事先要求的 1 个百分点
    expect(data.main.C1.cagr - data.main.B.cagr).toBeLessThan(1)
    expect(data.main.C2.cagr - data.main.B.cagr).toBeLessThan(1)
  })

  it('主表 4 行；门槛表 8 行，O1 两个候选都不过', () => {
    render(<FactorSleeveUsStudy />)
    const rows = within(screen.getByTestId('lab-factor-sleeve-us-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[1].textContent).toContain(data.main.C2.sharpe.toFixed(2))
    expect(rows[3].textContent).toContain(pct(data.main.H.cagr))

    const gateRows = within(screen.getByTestId('lab-factor-sleeve-us-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
    expect(data.gates.C1.failed).toContain('O1')
    expect(data.gates.C2.failed).toContain('O1')
    expect(gateRows[0].textContent).toContain('不过')
  })

  it('分段、2009 年、ETF 对照与探索网格全部列出', () => {
    render(<FactorSleeveUsStudy />)
    expect(within(screen.getByTestId('lab-factor-sleeve-us-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 1)
    expect(data.segments.map(s => s.key)).toEqual(['post2000', 'postPubMom', 'postPubProf', 'post2010'])
    expect(within(screen.getByTestId('lab-factor-sleeve-us-crash')).getAllByRole('row')).toHaveLength(3)
    expect(within(screen.getByTestId('lab-factor-sleeve-us-etf')).getAllByRole('row')).toHaveLength(data.etf.rows.length + 1)
    const explore = within(screen.getByTestId('lab-factor-sleeve-us-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(7)
    const x3 = data.explore.find(r => r.id === 'X3')!
    expect(screen.getByTestId('lab-factor-sleeve-us-x3').textContent).toContain(pct(x3.cagr))
  })
})
