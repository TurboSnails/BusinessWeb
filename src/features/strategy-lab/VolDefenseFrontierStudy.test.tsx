import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/vol-defense-frontier.json'
import VolDefenseFrontierStudy from './VolDefenseFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-132 波动与防守资产前沿复查', () => {
  it('状态与一句话结论来自回测结果：C2 表面部分成立、C1 不通过，超预算只按探索、不改综合策略', () => {
    render(<VolDefenseFrontierStudy />)
    const card = screen.getByTestId('lab-vol-defense-frontier')
    expect(card.id).toBe('lab-vol-defense-frontier')
    expect(data.verdict.C2.surface).toBe('部分成立（历史）')
    expect(data.verdict.C2.failed).toEqual(['R2'])
    expect(data.verdict.C1.surface).toBe('不通过')
    expect(data.verdict.C1.official).toContain('超预算')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')
    const answer = screen.getByTestId('lab-vol-defense-frontier-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain(pct(data.main.C2.mdd))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.recent['2015'].C1.cagr))
  })

  it('主表 4 行、门槛 9 行、危机 4 段', () => {
    render(<VolDefenseFrontierStudy />)
    const rows = within(screen.getByTestId('lab-vol-defense-frontier-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C2.mdd))
    expect(rows[3].textContent).toContain(pct(data.main.H.cagr))
    const gates = within(screen.getByTestId('lab-vol-defense-frontier-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(9)
    expect(gates[4].textContent).toContain('不过') // R2
    expect(within(screen.getByTestId('lab-vol-defense-frontier-crises')).getAllByRole('row')).toHaveLength(5)
  })

  it('前沿文献逐项 11 条、探索 9 格、敏感性 15 格', () => {
    render(<VolDefenseFrontierStudy />)
    const items = within(screen.getByTestId('lab-vol-defense-frontier-frontier')).getAllByRole('listitem')
    expect(items).toHaveLength(11)
    expect(within(screen.getByTestId('lab-vol-defense-frontier-explore')).getAllByRole('row')).toHaveLength(10)
    expect(data.sensitivity).toHaveLength(15)
    const x4 = data.explore.find(r => r.id === 'X4')!
    expect(screen.getByTestId('lab-vol-defense-frontier-x4').textContent).toContain(pct(x4.cagr))
  })
})
