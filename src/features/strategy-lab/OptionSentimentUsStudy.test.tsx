import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/option-sentiment-us.json'
import OptionSentimentUsStudy from './OptionSentimentUsStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-080 期权市场读数', () => {
  it('状态与结论来自回测结果：C1、C2 都不通过，不改综合策略', () => {
    render(<OptionSentimentUsStudy />)
    const card = screen.getByTestId('lab-option-sentiment-us')
    expect(card.id).toBe('lab-option-sentiment-us')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(data.gates.C1.failed).toEqual(['O2', 'R5'])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-option-sentiment-us-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.C1.mdd))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.main.C2.cagr))
  })

  it('主表 4 行；门槛表 8 行，O2 两个都不过', () => {
    render(<OptionSentimentUsStudy />)
    const rows = within(screen.getByTestId('lab-option-sentiment-us-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C1.cagr))
    expect(rows[3].textContent).toContain(pct(data.main.H.mdd))

    const gateRows = within(screen.getByTestId('lab-option-sentiment-us-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
    expect(gateRows[0].textContent).toContain('过：')
    expect(gateRows[1].textContent).toContain('不过：')
    expect(gateRows[1].textContent).toContain('−3.73')
  })

  it('危机段、回归、探索网格全部列出', () => {
    render(<OptionSentimentUsStudy />)
    expect(within(screen.getByTestId('lab-option-sentiment-us-crises')).getAllByRole('row')).toHaveLength(data.crises.length + 1)
    expect(within(screen.getByTestId('lab-option-sentiment-us-reg')).getAllByRole('row')).toHaveLength(data.regressions.length + 1)
    const explore = within(screen.getByTestId('lab-option-sentiment-us-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(16)
    const x12 = data.explore.find(r => r.id === 'X12')!
    expect(screen.getByTestId('lab-option-sentiment-us-x12').textContent).toContain(pct(x12.mdd))
    expect(screen.getByTestId('lab-option-sentiment-us-x12').textContent).toContain(pct(data.main.B.mdd))
  })
})
