import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/options-calendar-frontier.json'
import OptionsCalendarFrontierStudy from './OptionsCalendarFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-133 期权、情绪、日历与恐慌信号前沿复查', () => {
  it('状态与结论来自回测结果：两个确认候选都不通过，不改综合策略', () => {
    render(<OptionsCalendarFrontierStudy />)
    const card = screen.getByTestId('lab-options-calendar-frontier')
    expect(card.id).toBe('lab-options-calendar-frontier')
    expect(data.C1.verdict).toBe('不通过')
    expect(data.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')
    const answer = screen.getByTestId('lab-options-calendar-frontier-answer').textContent ?? ''
    const c2 = data.C2.mainRows.find(r => r.key === 'C2')!
    const h = data.C2.mainRows.find(r => r.key === 'H')!
    expect(answer).toContain(pct(c2.cagr))
    expect(answer).toContain(pct(h.cagr))
    expect(answer).toContain(pct(c2.mdd))
    expect(answer).toContain(`只有 ${data.C1.K} 个`)
    expect(data.C1.K).toBeLessThan(data.C1.X)
  })

  it('主表 3 行、逐市场 10 行，达标市场数与 K 一致；门槛表 7 行', () => {
    render(<OptionsCalendarFrontierStudy />)
    const rows = within(screen.getByTestId('lab-options-calendar-frontier-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain(pct(data.C2.mainRows[0].mdd))
    const mk = within(screen.getByTestId('lab-options-calendar-frontier-markets')).getAllByRole('row').slice(1)
    expect(mk).toHaveLength(data.C1.N)
    expect(data.markets.filter(m => m.pass)).toHaveLength(data.C1.K)
    expect(data.markets.every(m => m.sMdd > m.hMdd)).toBe(true)
    const gates = within(screen.getByTestId('lab-options-calendar-frontier-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(7)
    expect(gates[0].textContent).toContain('不过')
  })

  it('前沿逐项覆盖本族 9 项研究，探索 9 格全部列出', () => {
    render(<OptionsCalendarFrontierStudy />)
    const items = within(screen.getByTestId('lab-options-calendar-frontier-frontier')).getAllByRole('listitem')
    expect(items).toHaveLength(9)
    expect(data.frontier.map(f => f.id)).toContain('lab-gsr-silver-forward')
    const explore = within(screen.getByTestId('lab-options-calendar-frontier-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(9)
    expect(screen.getByTestId('lab-options-calendar-frontier-recent').textContent).toContain('2015-01 起')
  })
})
