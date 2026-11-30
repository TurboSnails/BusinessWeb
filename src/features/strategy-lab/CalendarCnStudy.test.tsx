import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/calendar-cn.json'
import CalendarCnStudy from './CalendarCnStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-096 A 股日历效应', () => {
  it('状态与结论来自回测结果：C1 历史未证伪、C2 部分成立，不改仓位规则', () => {
    render(<CalendarCnStudy />)
    const card = screen.getByTestId('lab-calendar-cn')
    expect(card.id).toBe('lab-calendar-cn')
    expect(data.verdict.C1).toBe('历史未证伪')
    expect(data.verdict.C2).toBe('部分成立（历史）')
    expect(data.failed.C2).toEqual(['R5'])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改仓位规则')

    const answer = screen.getByTestId('lab-calendar-cn-answer').textContent ?? ''
    for (const k of ['H', 'C1', 'Bavg', 'C2']) expect(answer).toContain(pct(row(k).cagr))
    expect(answer).toContain(pct(row('C1').mdd))
    expect(answer).toContain(pct(row('H').mdd))
  })

  it('主表 5 行、分段 5 行；门槛 9 行，C1 全过，C2 只有成本翻倍不过', () => {
    render(<CalendarCnStudy />)
    expect(within(screen.getByTestId('lab-calendar-cn-main')).getAllByRole('row').slice(1)).toHaveLength(5)
    expect(within(screen.getByTestId('lab-calendar-cn-periods')).getAllByRole('row').slice(1)).toHaveLength(5)
    const gateRows = within(screen.getByTestId('lab-calendar-cn-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(data.gates.C1.every(g => g.pass)).toBe(true)
    expect(data.gates.C2.filter(g => !g.pass).map(g => g.id)).toEqual(['R5'])
    expect(gateRows[0].textContent).toContain('过，+16.80')
    expect(row('C1').mdd - row('H').mdd).toBeGreaterThanOrEqual(10)
    expect(row('C1').cagr).toBeGreaterThan(row('Bavg').cagr)
  })

  it('大跌段、春节说明、分开报告与探索网格全部列出', () => {
    render(<CalendarCnStudy />)
    expect(within(screen.getByTestId('lab-calendar-cn-crisis')).getAllByRole('row')).toHaveLength(data.crisis.length + 1)
    expect(data.crisis.length).toBe(4)
    const cny = screen.getByTestId('lab-calendar-cn-cny').textContent ?? ''
    expect(cny).toContain(`${data.cny.positive} 次`)
    expect(within(screen.getByTestId('lab-calendar-cn-others')).getAllByRole('row').slice(1)).toHaveLength(3)
    const explore = within(screen.getByTestId('lab-calendar-cn-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(15)
    expect(screen.getByTestId('lab-calendar-cn').textContent).toContain('不能据此采用')
  })
})
