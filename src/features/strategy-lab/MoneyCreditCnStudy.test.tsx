import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/money-credit-cn.json'
import MoneyCreditCnStudy from './MoneyCreditCnStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-082 A 股货币与信用择时', () => {
  it('状态与结论来自回测结果：C1、C2 都不通过，不改仓位规则', () => {
    render(<MoneyCreditCnStudy />)
    const card = screen.getByTestId('lab-money-credit-cn')
    expect(card.id).toBe('lab-money-credit-cn')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改仓位规则')

    const answer = screen.getByTestId('lab-money-credit-cn-answer').textContent ?? ''
    expect(answer).toContain(pct(row('H').mdd))
    expect(answer).toContain(pct(row('C1').mdd))
    expect(answer).toContain(pct(row('C1').cagr))
    expect(answer).toContain(pct(row('C1avg').cagr))
    expect(answer).toContain(pct(row('E1').cagr))
    expect(answer).toContain(data.placebo.E1p.toFixed(2))
  })

  it('主表 7 行；门槛表 8 行，C1 只过回撤、晚一个月与去掉最好一段，C2 回撤不过', () => {
    render(<MoneyCreditCnStudy />)
    const rows = within(screen.getByTestId('lab-money-credit-cn-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(7)
    expect(rows[0].textContent).toContain(pct(row('H').cagr))
    expect(rows[1].textContent).toContain('防守型')

    const gateRows = within(screen.getByTestId('lab-money-credit-cn-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
    const passed = data.gates.C1.rows.filter(r => r.pass).map(r => r.id)
    expect(passed).toEqual(['D1', 'R2', 'R4'])
    expect(data.gates.C2.rows.find(r => r.id === 'D1')!.pass).toBe(false)
    expect(gateRows[0].textContent).toContain('过：+12.11')
  })

  it('危机段与探索网格全部列出，剪刀差标明不能采用', () => {
    render(<MoneyCreditCnStudy />)
    expect(within(screen.getByTestId('lab-money-credit-cn-episodes')).getAllByRole('row')).toHaveLength(data.episodes.length + 1)
    expect(data.episodes.length).toBe(4)
    const explore = within(screen.getByTestId('lab-money-credit-cn-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(13)
    const e1 = screen.getByTestId('lab-money-credit-cn-e1').textContent ?? ''
    expect(e1).toContain('不能采用')
    expect(e1).toContain(pct(data.e1.reportCagr))
  })
})
