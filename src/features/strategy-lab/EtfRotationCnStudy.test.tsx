import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/etf-rotation-cn.json'
import EtfRotationCnStudy from './EtfRotationCnStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-092 国内社区 ETF 动量轮动', () => {
  it('状态与结论来自回测结果：C1 历史未证伪、C2 部分成立，不改仓位规则', () => {
    render(<EtfRotationCnStudy />)
    const card = screen.getByTestId('lab-etf-rotation-cn')
    expect(card.id).toBe('lab-etf-rotation-cn')
    expect(data.gates.C1.verdict).toBe('历史未证伪')
    expect(data.gates.C2.verdict).toBe('部分成立（历史）')
    expect(data.gates.C2.failed).toEqual(['R3'])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何仓位规则')

    const answer = screen.getByTestId('lab-etf-rotation-cn-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C1.cagr))
    expect(answer).toContain(pct(data.main.C1.mdd))
    expect(answer).toContain(pct(data.main.H.cagr))
    expect(answer).toContain(pct(data.main.EW5.cagr))
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain('不是样本外确认')
  })

  it('进攻门槛：C1 十道全过、C2 只有 R3 不过；门槛表 10 行', () => {
    render(<EtfRotationCnStudy />)
    expect(data.main.C1.cagr - data.main.H.cagr).toBeGreaterThanOrEqual(2)
    expect(data.main.C1.cagr).toBeGreaterThan(data.main.EW5.cagr)
    expect(data.main.C1.mdd - data.main.H.mdd).toBeGreaterThanOrEqual(-3)
    expect(data.gates.C1.rows.every(r => r.pass)).toBe(true)
    const gateRows = within(screen.getByTestId('lab-etf-rotation-cn-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(10)
    expect(gateRows[0].textContent).toContain('过：')
    expect(gateRows[6].textContent).toContain('不过')
  })

  it('主表 6 行、分段 6 行（含 2015 / 2020 / 2023 起）、执行问题与探索网格全部列出', () => {
    render(<EtfRotationCnStudy />)
    const rows = within(screen.getByTestId('lab-etf-rotation-cn-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6)
    expect(rows[0].textContent).toContain(pct(data.main.C1.cagr))
    expect(rows[5].textContent).toContain(pct(data.main.H.mdd))
    const segs = within(screen.getByTestId('lab-etf-rotation-cn-segments')).getAllByRole('row').slice(1)
    expect(segs).toHaveLength(6)
    expect(data.segments.map(s => s.key)).toEqual(['half1', 'half2', 'since2013H2', 'since2015', 'since2020', 'since2023'])
    const recent = screen.getByTestId('lab-etf-rotation-cn-recent').textContent ?? ''
    expect(recent).toContain(pct(data.segments[5].C1.cagr))
    expect(screen.getByTestId('lab-etf-rotation-cn-report').textContent).toContain(pct(data.report.etf.C1a.cagr))
    expect(screen.getByTestId('lab-etf-rotation-cn-premium').textContent).toContain(String(data.report.premium.suspendedDays['2025']))
    expect(within(screen.getByTestId('lab-etf-rotation-cn-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore.length).toBe(19)
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
