import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/calendar-us.json'
import CalendarUsStudy from './CalendarUsStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-079 日历效应作仓位规则（美股）', () => {
  it('状态与结论来自回测结果：两个候选都不通过，不改综合策略', () => {
    render(<CalendarUsStudy />)
    const card = screen.getByTestId('lab-calendar-us')
    expect(card.id).toBe('lab-calendar-us')
    expect(data.verdict.C1).toBe('不通过')
    expect(data.verdict.C2).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-calendar-us-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.mdd))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain(pct(data.indep.C1.mdd))
    expect(answer).toContain(String(data.indepRank))
  })

  it('主表 4 行、门槛表各 8 行；1973–2026 主门槛没过，1871–1972 防守写法全过', () => {
    render(<CalendarUsStudy />)
    const rows = within(screen.getByTestId('lab-calendar-us-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C1.cagr))
    expect(rows[2].textContent).toContain(pct(data.main.B.cagr))

    const g = within(screen.getByTestId('lab-calendar-us-gates')).getAllByRole('row').slice(1)
    expect(g).toHaveLength(8)
    expect(data.gates.main.C1.failed).toContain('D1')
    expect(data.gates.main.C2.failed).toContain('O1')
    expect(g[0].textContent).toContain('不过')

    const gi = within(screen.getByTestId('lab-calendar-us-indep-gates')).getAllByRole('row').slice(1)
    expect(gi).toHaveLength(8)
    expect(data.gates.indep.C1.allPass).toBe(true)
    expect(data.gates.indep.C2.failed).toContain('O1')
    expect(within(screen.getByTestId('lab-calendar-us-indep')).getAllByRole('row')).toHaveLength(6)
  })

  it('冬夏差、探索网格、原始万圣节与月末月初都列出', () => {
    render(<CalendarUsStudy />)
    expect(within(screen.getByTestId('lab-calendar-us-seasons')).getAllByRole('row')).toHaveLength(data.seasons.length + 1)
    expect(data.seasons.length).toBe(7)
    expect(within(screen.getByTestId('lab-calendar-us-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore.length).toBe(6)
    const x4a = data.x4.find(r => r.id === 'X4a')!
    expect(screen.getByTestId('lab-calendar-us-x4').textContent).toContain(pct(x4a.main.cagr))
    expect(screen.getByTestId('lab-calendar-us-tom').textContent).toContain(pct(data.tom.pre.X6a.mdd))
  })
})
