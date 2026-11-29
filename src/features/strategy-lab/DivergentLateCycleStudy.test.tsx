import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/divergent-late-cycle.json'
import DivergentLateCycleStudy from './DivergentLateCycleStudy'

const pct = (value: number, digits = 2): string => `${(value * 100).toFixed(digits)}%`

describe('研究中 · L-072 牛市后期 / 过热 / 预警发散再研究', () => {
  it('结论为不通过，主表、门槛和探索网格的数字来自回测结果', () => {
    render(<DivergentLateCycleStudy />)
    const card = screen.getByTestId('lab-divergent-late-cycle')
    expect(card.id).toBe('lab-divergent-late-cycle')
    expect(card.textContent).toContain('不通过')

    const c1 = data.main.find(r => r.id === 'C1')!
    const hold = data.main.find(r => r.id === 'hold')!
    const trend = data.main.find(r => r.id === 'T')!
    const answer = screen.getByTestId('lab-divergent-late-cycle-answer').textContent ?? ''
    expect(answer).toContain(pct(c1.cagr))
    expect(answer).toContain(pct(hold.cagr))
    expect(answer).toContain(pct(trend.cagr))
    expect(c1.cagr).toBeLessThan(hold.cagr)

    const rows = within(screen.getByTestId('lab-divergent-late-cycle-table')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(data.main.length)
    expect(rows[0].textContent).toContain(pct(c1.maxDd).replace('-', '−'))

    const gates = within(screen.getByTestId('lab-divergent-late-cycle-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(data.gates.length + 1)
    expect(gates.at(-1)?.textContent).toContain(data.verdict.C1)
    expect(data.verdict.C1.startsWith('不通过')).toBe(true)
    expect(data.verdict.C2.startsWith('不通过')).toBe(true)

    expect(within(screen.getByTestId('lab-divergent-late-cycle-describe')).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByTestId('lab-divergent-late-cycle-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(within(screen.getByTestId('lab-divergent-late-cycle-ideas')).getAllByRole('row')).toHaveLength(10)
  })
})
