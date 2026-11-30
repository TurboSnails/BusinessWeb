import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/cn-cta.json'
import CnCtaStudy from './CnCtaStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-101 国内商品期货趋势作 A 股组合分散腿', () => {
  it('状态与结论来自回测结果：两个候选都不通过，不改规则', () => {
    render(<CnCtaStudy />)
    const card = screen.getByTestId('lab-cn-cta')
    expect(card.id).toBe('lab-cn-cta')
    expect(data.verdict.C1).toBe('不通过')
    expect(data.verdict.C2).toBe('不通过')
    expect(data.failedMain.C1).toEqual(['D1'])
    expect(data.failedMain.C2).toEqual(['O1'])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何规则')

    const answer = screen.getByTestId('lab-cn-cta-answer').textContent ?? ''
    for (const k of ['B', 'C1', 'C2']) expect(answer).toContain(pct(row(k).cagr))
    expect(answer).toContain(pct(row('C1').mdd))
    expect(answer).toContain('不能')
  })

  it('主表 5 行、分段 10 行；门槛 9 行，C1 的 D1 与 C2 的 O1 不过', () => {
    render(<CnCtaStudy />)
    expect(within(screen.getByTestId('lab-cn-cta-main')).getAllByRole('row').slice(1)).toHaveLength(5)
    expect(within(screen.getByTestId('lab-cn-cta-periods')).getAllByRole('row').slice(1)).toHaveLength(10)
    const gateRows = within(screen.getByTestId('lab-cn-cta-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(gateRows[0].textContent).toContain('D1 回撤比对照浅 ≥ 3 个百分点：不过')
    expect(gateRows[0].textContent).toContain('O1 年化比对照高 ≥ 1 个百分点：不过')
    expect(row('C1').mdd - row('B').mdd).toBeLessThan(3)
    expect(row('C2').cagr - row('B').cagr).toBeLessThan(1)
    for (const k of ['2008', '2015', '2018', '2022', '2024']) expect(data.periods.some(p => p.label.includes(k))).toBe(true)
  })

  it('期货腿、大跌段与探索网格全部列出', () => {
    render(<CnCtaStudy />)
    expect(within(screen.getByTestId('lab-cn-cta-sleeve')).getAllByRole('row').slice(1)).toHaveLength(4)
    expect(within(screen.getByTestId('lab-cn-cta-crisis')).getAllByRole('row')).toHaveLength(data.crisis.length + 1)
    expect(data.crisis.length).toBe(3)
    expect(within(screen.getByTestId('lab-cn-cta-explore')).getAllByRole('row').slice(1)).toHaveLength(13)
    expect(screen.getByTestId('lab-cn-cta').textContent).toContain('不能据此采用')
  })
})
