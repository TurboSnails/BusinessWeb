import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/rotation-generalize.json'
import RotationGeneralizeStudy from './RotationGeneralizeStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-099 动量轮动换池检验', () => {
  it('状态与结论来自回测结果：两个候选不通过，判「不能推广」，不改仓位规则', () => {
    render(<RotationGeneralizeStudy />)
    const card = screen.getByTestId('lab-rotation-generalize')
    expect(card.id).toBe('lab-rotation-generalize')
    expect(data.C1.verdict).toBe('不通过')
    expect(data.C2.verdict).toBe('不通过')
    expect(data.generalize).toBe('不能推广')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何仓位规则')
    const answer = screen.getByTestId('lab-rotation-generalize-answer').textContent ?? ''
    expect(answer).toContain(pct(data.C1.C.cagr))
    expect(answer).toContain(pct(data.C1.H.cagr))
    expect(answer).toContain(pct(data.C2.C.cagr))
    expect(answer).toContain(pct(data.l092.cagr))
    expect(answer).toContain(`第 ${data.x4.l092Rank} 名`)
  })

  it('进攻门槛：C1 年化低于 SPY、C2 多不到 2 个百分点；门槛表 10 行', () => {
    render(<RotationGeneralizeStudy />)
    expect(data.C1.C.cagr).toBeLessThan(data.C1.H.cagr)
    expect(data.C2.C.cagr - data.C2.H.cagr).toBeLessThan(2)
    expect(data.C1.failed).toContain('O1')
    expect(data.C2.failed).toContain('O1')
    expect(data.C2.failed).toContain('R6')
    const rows = within(screen.getByTestId('lab-rotation-generalize-gates')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(10)
    expect(rows[0].textContent).toContain('不过：')
  })

  it('主表 7 行、分段含 2015 / 2020 / 2023 起、组合排名与回看期曲线、第二实现一致', () => {
    render(<RotationGeneralizeStudy />)
    expect(within(screen.getByTestId('lab-rotation-generalize-main')).getAllByRole('row').slice(1)).toHaveLength(7)
    expect(data.C1.segments.map(s => s.key)).toEqual(['half1', 'half2', 'since2013H2', 'since2015', 'since2020', 'since2023'])
    expect(within(screen.getByTestId('lab-rotation-generalize-segments')).getAllByRole('row').slice(1)).toHaveLength(6)
    const combos = screen.getByTestId('lab-rotation-generalize-combos').textContent ?? ''
    expect(combos).toContain(pct(data.x4.since2015.median))
    expect(data.x4.l092Pct).toBeGreaterThanOrEqual(90)
    const lb = within(screen.getByTestId('lab-rotation-generalize-lookback')).getAllByRole('row')
    expect(lb).toHaveLength(data.lookback.rows.length + 1)
    expect(data.lookback.looks).toEqual([10, 20, 25, 40, 60, 120, 250])
    expect(within(screen.getByTestId('lab-rotation-generalize-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.replication.allOk).toBe(true)
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
