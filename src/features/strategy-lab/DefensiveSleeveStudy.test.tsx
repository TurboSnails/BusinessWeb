import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/defensive-sleeve.json'
import DefensiveSleeveStudy from './DefensiveSleeveStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-085 非股票部分按状态选防守资产', () => {
  it('状态与结论来自回测结果：两个进攻型候选都不通过，不改综合策略', () => {
    render(<DefensiveSleeveStudy />)
    const card = screen.getByTestId('lab-defensive-sleeve')
    expect(card.id).toBe('lab-defensive-sleeve')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(data.gates.C1.type).toBe('进攻型')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-defensive-sleeve-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain(pct(data.main.B.cagr))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.gates.C1.placeboMedian))
  })

  it('主表 6 行；门槛表 8 行，O1、R3 两个候选都不过', () => {
    render(<DefensiveSleeveStudy />)
    const rows = within(screen.getByTestId('lab-defensive-sleeve-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[1].textContent).toContain(data.main.C2.sharpe.toFixed(2))
    expect(rows[2].textContent).toContain(pct(data.main.R2.cagr))
    expect(rows[5].textContent).toContain(pct(data.main.H.cagr))

    const gateRows = within(screen.getByTestId('lab-defensive-sleeve-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
    for (const c of ['C1', 'C2'] as const) {
      expect(data.gates[c].failed).toContain('O1')
      expect(data.gates[c].failed).toContain('R3')
      expect(data.gates[c].failed).not.toContain('O2')
    }
    expect(gateRows[0].textContent).toContain('不过')
    expect(gateRows[1].textContent).toContain('过')
  })

  it('按状态拆分、大跌段与探索网格全部列出', () => {
    render(<DefensiveSleeveStudy />)
    expect(within(screen.getByTestId('lab-defensive-sleeve-states')).getAllByRole('row')).toHaveLength(6)
    expect(within(screen.getByTestId('lab-defensive-sleeve-episodes')).getAllByRole('row')).toHaveLength(data.episodes.length + 1)
    expect(data.episodes.length).toBe(9)
    const explore = within(screen.getByTestId('lab-defensive-sleeve-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(17)
    const x2 = data.explore.find(r => r.id === 'X2')!
    expect(screen.getByTestId('lab-defensive-sleeve-x2').textContent).toContain(pct(x2.cagr))
  })
})
