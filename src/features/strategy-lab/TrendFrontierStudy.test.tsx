import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/trend-frontier.json'
import TrendFrontierStudy from './TrendFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-131 趋势防下跌族前沿复查', () => {
  it('结论来自回测结果：两个确认候选都不通过，规则不变', () => {
    render(<TrendFrontierStudy />)
    const card = screen.getByTestId('lab-trend-frontier')
    expect(card.id).toBe('lab-trend-frontier')
    const [c1, c2] = data.candidates
    expect(c1.verdict).toBe('不通过')
    expect(c2.verdict).toBe('不通过')
    expect(c1.failed).toContain('D1')
    expect(c2.failed).toContain('D1')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('规则不变')
    const answer = screen.getByTestId('lab-trend-frontier-answer').textContent ?? ''
    expect(answer).toContain(pct(c1.cand.cagr))
    expect(answer).toContain(pct(c1.hold.mdd))
    expect(answer).toContain(c2.mddDiff.toFixed(2))
  })

  it('主表 4 行、门槛表 9 行（D1–D3、R1–R6）', () => {
    render(<TrendFrontierStudy />)
    const rows = within(screen.getByTestId('lab-trend-frontier-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.candidates[0].cand.mdd))
    expect(rows[3].textContent).toContain(pct(data.candidates[1].hold.cagr))
    const gates = within(screen.getByTestId('lab-trend-frontier-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(9)
    expect(gates[0].textContent).toContain('不过')
  })

  it('逐项前沿检索覆盖本族 8 项研究，探索表全部列出', () => {
    render(<TrendFrontierStudy />)
    const fr = within(screen.getByTestId('lab-trend-frontier-frontier')).getAllByRole('row').slice(1)
    expect(fr).toHaveLength(8)
    expect(data.frontier.map(f => f.id)).toContain('lab-crypto-l039')
    expect(within(screen.getByTestId('lab-trend-frontier-crypto')).getAllByRole('row')).toHaveLength(data.cryptoExplore.length + 1)
    expect(within(screen.getByTestId('lab-trend-frontier-other')).getAllByRole('row')).toHaveLength(data.otherExplore.length + 1)
    expect(screen.getByTestId('lab-trend-frontier-tranche').textContent).toContain(pct(data.tranche.cagrMin))
    const x3 = data.cryptoExplore.find(r => r.id === 'X3')!
    expect(screen.getByTestId('lab-trend-frontier-x3').textContent).toContain(pct(x3.btc.mdd))
  })
})
