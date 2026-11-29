import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/hk-timing.json'
import HkTimingStudy from './HkTimingStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-083 港股趋势择时', () => {
  it('状态与结论来自回测结果：两个候选都不通过，不改仓位规则', () => {
    render(<HkTimingStudy />)
    const card = screen.getByTestId('lab-hk-timing')
    expect(card.id).toBe('lab-hk-timing')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何仓位规则')

    const answer = screen.getByTestId('lab-hk-timing-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain(pct(data.main.H.cagr))
    expect(answer).toContain(pct(data.main.H.mdd))
    expect(answer).toContain(pct(data.main.B1.cagr))
  })

  it('防守门槛：D1 过、D2 与 D3 不过；门槛表 8 行', () => {
    render(<HkTimingStudy />)
    for (const k of ['C1', 'C2'] as const) {
      expect(data.gates[k].failed).toContain('D2')
      expect(data.gates[k].failed).toContain('D3')
      expect(data.gates[k].failed).not.toContain('D1')
      expect(data.main[k].mdd - data.main.H.mdd).toBeGreaterThanOrEqual(10)
      expect(data.main.H.cagr - data.main[k].cagr).toBeGreaterThan(1)
    }
    const gateRows = within(screen.getByTestId('lab-hk-timing-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
    expect(gateRows[0].textContent).toContain('过：')
    expect(gateRows[1].textContent).toContain('不过')
  })

  it('主表 4 行、七段大跌、探索网格与补充核对全部列出', () => {
    render(<HkTimingStudy />)
    const rows = within(screen.getByTestId('lab-hk-timing-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[3].textContent).toContain(pct(data.main.H.cagr))
    expect(data.segments).toHaveLength(7)
    expect(within(screen.getByTestId('lab-hk-timing-segments')).getAllByRole('row')).toHaveLength(8)
    expect(within(screen.getByTestId('lab-hk-timing-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore.length).toBe(20)
    expect(screen.getByTestId('lab-hk-timing-report').textContent).toContain(pct(data.report.tradable.C1.cagr))
    expect(screen.getByTestId('lab-hk-timing-daily').textContent).toContain(pct(data.report.dailyMdd.H))
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
