import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/predictor-zoo-us.json'
import PredictorZooUsStudy from './PredictorZooUsStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-090 美股预测变量全集 + 组合预测', () => {
  it('状态与结论来自回测结果：两个候选都不通过，不改综合策略', () => {
    render(<PredictorZooUsStudy />)
    const card = screen.getByTestId('lab-predictor-zoo-us')
    expect(card.id).toBe('lab-predictor-zoo-us')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(data.gates.C1.type).toBe('防守型')
    expect(data.gates.C2.type).toBe('进攻型')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-predictor-zoo-us-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.C2.cagr))
    expect(answer).toContain(pct(data.main.B.cagr))
    expect(answer).toContain(pct(data.main.C2.mdd))
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.pools.find(p => p.id === 'POOL')!.P3))
  })

  it('变量表 22 行、组合表 7 行；最近一段组合为负，技术信号全为负', () => {
    render(<PredictorZooUsStudy />)
    expect(within(screen.getByTestId('lab-predictor-zoo-us-vars')).getAllByRole('row').slice(1)).toHaveLength(22)
    expect(within(screen.getByTestId('lab-predictor-zoo-us-pools')).getAllByRole('row').slice(1)).toHaveLength(7)
    const pool = data.pools.find(p => p.id === 'POOL')!
    expect(pool.P1).toBeGreaterThan(0)
    expect(pool.P2).toBeGreaterThan(0)
    expect(pool.P3).toBeLessThan(0)
    expect(data.variables.filter(v => v.group === 'tech').every(v => v.P3 < 0)).toBe(true)
    expect(screen.getByTestId('lab-predictor-zoo-us-recent').textContent).toContain(`${data.dSharePos.P3}%`)
  })

  it('主表 5 行；两张门槛表各 9 行，未过项与 JSON 一致', () => {
    render(<PredictorZooUsStudy />)
    const rows = within(screen.getByTestId('lab-predictor-zoo-us-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(rows[1].textContent).toContain(pct(data.main.C2.cagr))
    expect(rows[4].textContent).toContain(pct(data.main.H.cagr))

    const g1 = within(screen.getByTestId('lab-predictor-zoo-us-gates-c1')).getAllByRole('row').slice(1)
    const g2 = within(screen.getByTestId('lab-predictor-zoo-us-gates-c2')).getAllByRole('row').slice(1)
    expect(g1).toHaveLength(9)
    expect(g2).toHaveLength(9)
    expect(data.gates.C1.failed).toEqual(['D1', 'R2', 'R3', 'R5'])
    expect(data.gates.C2.failed).toEqual(['O1', 'O2', 'R2', 'R5'])
    expect(g1[0].textContent).toContain('不过')
    expect(g2[2].textContent).toContain('过：')
    expect(g1[8].textContent).toContain('R6')
  })

  it('危机段与探索表来自 JSON；「预期为负才降档」从未触发', () => {
    render(<PredictorZooUsStudy />)
    expect(within(screen.getByTestId('lab-predictor-zoo-us-crisis')).getAllByRole('row').slice(1)).toHaveLength(data.crisis.length)
    expect(within(screen.getByTestId('lab-predictor-zoo-us-explore')).getAllByRole('row').slice(1)).toHaveLength(data.explore.length)
    const x2 = data.explore.find(e => e.id === 'X2')!
    expect(x2.dB).toBe(0)
    expect(x2.dMdd).toBe(0)
    expect(screen.getByTestId('lab-predictor-zoo-us-x2').textContent).toContain('从没低于 0')
  })
})
