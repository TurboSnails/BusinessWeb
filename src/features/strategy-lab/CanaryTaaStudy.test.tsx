import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/canary-taa.json'
import CanaryTaaStudy from './CanaryTaaStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-089 金丝雀战术资产配置', () => {
  it('状态与结论来自回测结果：两个候选都不通过，不改综合策略', () => {
    render(<CanaryTaaStudy />)
    const card = screen.getByTestId('lab-canary-taa')
    expect(card.id).toBe('lab-canary-taa')
    expect(data.verdicts.C1.verdict).toBe('不通过')
    expect(data.verdicts.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-canary-taa-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.mdd))
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.B.cagr))
    expect(answer).toContain(pct(data.main.C1.post.cagr))
    expect(answer).toContain(pct(data.main.H.post.cagr))
    expect(answer).toContain(pct(data.main.C2.mdd))
  })

  it('主表 4 行、分段 5 行、门槛 9 行（两个候选并排）', () => {
    render(<CanaryTaaStudy />)
    const rows = within(screen.getByTestId('lab-canary-taa-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[3].textContent).toContain(pct(data.main.H.cagr))

    const segs = within(screen.getByTestId('lab-canary-taa-segments')).getAllByRole('row').slice(1)
    expect(segs).toHaveLength(5)
    expect(segs[1].textContent).toContain(pct(data.main.C1.post.cagr))

    const gates = within(screen.getByTestId('lab-canary-taa-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(9)
    expect(data.gates.C1.map(g => g.id)).toEqual(['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'])
    expect(data.gates.C2.map(g => g.id)).toEqual(['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'])
    expect(data.verdicts.C1.failed).toContain('D2')
    expect(data.verdicts.C2.failed).toContain('O2')
    expect(gates[1].textContent).toContain('不过')
  })

  it('危机段、原文策略、探索网格全部列出', () => {
    render(<CanaryTaaStudy />)
    expect(within(screen.getByTestId('lab-canary-taa-crisis')).getAllByRole('row')).toHaveLength(data.crisis.length + 1)
    expect(data.crisis.length).toBe(5)
    const sa = within(screen.getByTestId('lab-canary-taa-standalone')).getAllByRole('row').slice(1)
    expect(sa).toHaveLength(8)
    expect(data.standalone.every(r => r.post.cagr < r.post.H)).toBe(true)
    expect(screen.getByTestId('lab-canary-taa-decay').textContent).toContain('全部')
    const ex = within(screen.getByTestId('lab-canary-taa-explore')).getAllByRole('row').slice(1)
    expect(ex).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(8)
    const x8 = data.explore.find(r => r.id === 'X8')!
    expect(screen.getByTestId('lab-canary-taa-x8').textContent).toContain(pct(x8.cagr))
  })
})
