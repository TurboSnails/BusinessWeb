import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/cbond-double-low.json'
import CbondDoubleLowStudy from './CbondDoubleLowStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-093 可转债双低轮动', () => {
  it('状态与结论来自回测结果：两个候选都部分成立（未过 R1），按门槛不算通过', () => {
    render(<CbondDoubleLowStudy />)
    const card = screen.getByTestId('lab-cbond-double-low')
    expect(card.id).toBe('lab-cbond-double-low')
    for (const k of ['C1', 'C2'] as const) {
      expect(data.gates[k].verdict).toBe('部分成立（历史）')
      expect(data.gates[k].failed).toEqual(['R1'])
    }
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('按门槛不算通过')
    expect(card.textContent).toContain('不改任何仓位规则')

    const answer = screen.getByTestId('lab-cbond-double-low-answer').textContent ?? ''
    for (const v of [data.main.C1.cagr, data.main.C1.mdd, data.main.C2.cagr, data.main.H.cagr, data.main.H.mdd]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('进攻门槛：O1–O3 都过，年化差 ≥ 2、回撤不深超 3；门槛表 9 行', () => {
    render(<CbondDoubleLowStudy />)
    for (const k of ['C1', 'C2'] as const) {
      expect(data.main[k].cagr - data.main.H.cagr).toBeGreaterThanOrEqual(2)
      expect(data.main[k].mdd - data.main.H.mdd).toBeGreaterThanOrEqual(-3)
      expect(data.main[k].sharpe).toBeGreaterThanOrEqual(data.main.H.sharpe)
      expect(data.report.r1[k].half1[1]).toBeLessThan(-6)
    }
    const rows = within(screen.getByTestId('lab-cbond-double-low-gates')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(9)
    expect(rows[0].textContent).toContain('过：')
    expect(rows[3].textContent).toContain('不过')
  })

  it('主表 5 行、必报逐段 6 段、探索网格与核对全部列出', () => {
    render(<CbondDoubleLowStudy />)
    const rows = within(screen.getByTestId('lab-cbond-double-low-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    expect(rows[0].textContent).toContain(pct(data.main.C1.cagr))
    expect(rows[3].textContent).toContain(pct(data.main.H.mdd))
    expect(data.segments).toHaveLength(6)
    expect(within(screen.getByTestId('lab-cbond-double-low-segments')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-cbond-double-low-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore.length).toBe(15)
    expect(screen.getByTestId('lab-cbond-double-low-report').textContent).toContain(pct(data.report.selfCapW.coupon.cagr))
    expect(screen.getByTestId('lab-cbond-double-low-recent').textContent).toContain(pct(data.segments[5].C1))
    expect(data.replication.maxDiff).toBeLessThan(1e-6)
  })
})
