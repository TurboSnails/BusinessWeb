import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/late-cycle-frontier.json'
import LateCycleFrontierStudy from './LateCycleFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-130 牛市后期前沿复查', () => {
  it('状态与结论来自回测结果：两个候选都不通过，不改综合策略', () => {
    render(<LateCycleFrontierStudy />)
    const card = screen.getByTestId('lab-late-cycle-frontier')
    expect(card.id).toBe('lab-late-cycle-frontier')
    expect(data.C1.verdict).toBe('超预算探索（门槛读数不通过）')
    expect(data.C2.verdict).toBe('超预算探索（门槛读数不通过）')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')
    const answer = screen.getByTestId('lab-late-cycle-frontier-answer').textContent ?? ''
    expect(answer).toContain(pct(data.C1.main.cagr))
    expect(answer).toContain(pct(data.C2.main.mdd))
    expect(answer).toContain(pct(data.B.cagr))
    expect(answer).toContain(pct(data.crisis[5].C2))
  })

  it('主表 4 行；门槛表 9 行且 D1 两个都不过', () => {
    render(<LateCycleFrontierStudy />)
    const rows = within(screen.getByTestId('lab-late-cycle-frontier-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[1].textContent).toContain(data.C2.main.sharpe.toFixed(2))
    expect(rows[3].textContent).toContain(pct(data.H.mdd))
    const gates = within(screen.getByTestId('lab-late-cycle-frontier-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(9)
    expect(data.C1.gates[0].pass).toBe(false)
    expect(data.C2.gates[0].pass).toBe(false)
    expect(gates[0].textContent).toContain('不过')
  })

  it('危机段、前沿逐项、探索网格与现读数全部列出', () => {
    render(<LateCycleFrontierStudy />)
    expect(within(screen.getByTestId('lab-late-cycle-frontier-crisis')).getAllByRole('row')).toHaveLength(data.crisis.length + 1)
    const fr = within(screen.getByTestId('lab-late-cycle-frontier-frontier')).getAllByRole('row').slice(1)
    expect(fr).toHaveLength(9)
    const ex = within(screen.getByTestId('lab-late-cycle-frontier-explore')).getAllByRole('row').slice(1)
    expect(ex).toHaveLength(data.explore.length)
    const e9 = data.explore.find(r => r.id === 'E9')!
    expect(screen.getByTestId('lab-late-cycle-frontier-e9').textContent).toContain(pct(e9.cagr))
    expect(screen.getByTestId('lab-late-cycle-frontier-now').textContent).toContain('电脑硬件')
  })
})
