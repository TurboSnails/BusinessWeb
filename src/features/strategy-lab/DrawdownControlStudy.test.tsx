import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/drawdown-control.json'
import DrawdownControlStudy from './DrawdownControlStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-105 按自己账户回撤减仓', () => {
  it('状态与结论来自回测结果：两个候选都不通过、都不是新证据，不改综合策略', () => {
    render(<DrawdownControlStudy />)
    const card = screen.getByTestId('lab-drawdown-control')
    expect(card.id).toBe('lab-drawdown-control')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(data.increment.C1.newEvidence).toBe(false)
    expect(data.increment.C2.newEvidence).toBe(false)
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')
    expect(card.textContent).toContain('不是新证据')

    const answer = screen.getByTestId('lab-drawdown-control-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.C2.mdd))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.comparators.C2.K.cagr))
  })

  it('主表 5 行，门槛表 9 行，C2 的主门槛 D1–D3 都不过', () => {
    render(<DrawdownControlStudy />)
    const rows = within(screen.getByTestId('lab-drawdown-control-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[2].textContent).toContain(pct(data.main.B.cagr))
    expect(rows[4].textContent).toContain(pct(data.main.H.mdd))

    const gateRows = within(screen.getByTestId('lab-drawdown-control-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(data.gates.C2.failed).toEqual(expect.arrayContaining(['D1', 'D2', 'D3']))
    expect(gateRows[0].textContent).toContain('不过')
  })

  it('重合率、反弹代价、分段、探索和沪深 300 附表全部列出', () => {
    render(<DrawdownControlStudy />)
    const overlap = screen.getByTestId('lab-drawdown-control-overlap').textContent ?? ''
    expect(overlap).toContain(`${data.increment.C2.overlap}%`)
    expect(within(screen.getByTestId('lab-drawdown-control-rebound')).getAllByRole('row')).toHaveLength(data.rebound.length + 1)
    expect(data.rebound.length).toBe(6)
    expect(within(screen.getByTestId('lab-drawdown-control-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 1)
    const explore = within(screen.getByTestId('lab-drawdown-control-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(11)
    expect(screen.getByTestId('lab-drawdown-control-cn').textContent).toContain(pct(data.cn.C2.mdd))
    expect(screen.getByTestId('lab-drawdown-control-path').textContent).toContain(`${data.path['120'].C2.shareBetter}%`)
  })
})
