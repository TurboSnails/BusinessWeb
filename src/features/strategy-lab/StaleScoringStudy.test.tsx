import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/stale-scoring.json'
import StaleScoringStudy from './StaleScoringStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const rate = (v: number | null): string => (v == null ? '—' : `${v.toFixed(1)}%`)

describe('研究中 · L-118 低频数据超期不计分', () => {
  it('结论来自回测结果：不采用，不改综合策略', () => {
    render(<StaleScoringStudy />)
    const card = screen.getByTestId('lab-stale-scoring')
    expect(card.id).toBe('lab-stale-scoring')
    expect(data.verdict).toBe('不采用')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-stale-scoring-answer').textContent ?? ''
    expect(answer).toContain(pct(data.replay.B.cagr))
    expect(answer).toContain(rate(data.outage.H_C1))
    expect(answer).toContain(rate(data.outage.H_B))
    expect(data.replay.monthsWithAnyDrop).toBe(0)
    expect(data.replay.C1.cagr).toBe(data.replay.B.cagr)
    expect(data.outage.H_C1!).toBeGreaterThan(data.outage.H_B!)
    expect(data.outage.G_C1!).toBeGreaterThan(data.outage.G_B!)
  })

  it('年龄表 9 项、门槛 12 条且 A1 不过、N 全过', () => {
    render(<StaleScoringStudy />)
    expect(within(screen.getByTestId('lab-stale-scoring-ages')).getAllByRole('row')).toHaveLength(10)
    const g = within(screen.getByTestId('lab-stale-scoring-gates')).getAllByRole('row').slice(1)
    expect(g).toHaveLength(12)
    expect(data.failed).toContain('A1')
    for (const id of ['N0', 'N1', 'N2', 'N3']) expect(data.failed).not.toContain(id)
    expect(g[4].textContent).toContain('不过')
  })

  it('中断模拟、近期分段与探索网格都列出', () => {
    render(<StaleScoringStudy />)
    expect(within(screen.getByTestId('lab-stale-scoring-outage')).getAllByRole('row')).toHaveLength(4)
    const r2015 = data.outage.recent.find(r => r.key === 'outage2015')!
    expect(screen.getByTestId('lab-stale-scoring-recent').textContent).toContain(rate(r2015.H_C1))
    expect(within(screen.getByTestId('lab-stale-scoring-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore.length).toBe(7)
  })
})
