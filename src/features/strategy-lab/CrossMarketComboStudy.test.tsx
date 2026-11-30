import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/cross-market-combo.json'
import CrossMarketComboStudy from './CrossMarketComboStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-106 跨市场组合（美股 v2.2 + 港股高股息 + A 股五月卖出）', () => {
  it('状态与结论来自回测结果：两个候选都「不通过」，一句话结论引用主要数字', () => {
    render(<CrossMarketComboStudy />)
    const card = screen.getByTestId('lab-cross-market-combo')
    expect(card.id).toBe('lab-cross-market-combo')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    const answer = screen.getByTestId('lab-cross-market-combo-answer').textContent ?? ''
    for (const v of [data.main.C1.cagr, data.main.C1.mdd, data.main.C2.cagr, data.main.C2.mdd, data.main.B.cagr, data.main.B.mdd, data.main.SPXi.cagr, data.main.H300.cagr]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('门槛与数据一致：D1 回撤浅不到 10 个百分点而不过，D2、D3 过', () => {
    render(<CrossMarketComboStudy />)
    for (const c of ['C1', 'C2'] as const) {
      expect(data.main[c].mdd - data.main.B.mdd).toBeLessThan(10)
      expect(data.main[c].mdd - data.main.B.mdd).toBeGreaterThan(0)
      expect(data.gates[c].failed).toContain('D1')
      expect(data.gates[c].failed).not.toContain('D2')
      expect(data.gates[c].failed).not.toContain('D3')
    }
    for (const [id, c] of [['lab-cross-market-combo-gates-c1', 'C1'], ['lab-cross-market-combo-gates-c2', 'C2']] as const) {
      const rows = within(screen.getByTestId(id)).getAllByRole('row').slice(1)
      expect(rows).toHaveLength(9)
      expect(rows.filter(r => r.textContent?.includes('不过'))).toHaveLength(data.gates[c].failed.length)
    }
  })

  it('主表 10 行、分段 5 段、相关 4 行、近期 3 段与探索全部列出；拆分恒等式成立；第二实现一致', () => {
    render(<CrossMarketComboStudy />)
    expect(within(screen.getByTestId('lab-cross-market-combo-main')).getAllByRole('row')).toHaveLength(11)
    expect(within(screen.getByTestId('lab-cross-market-combo-segments')).getAllByRole('row')).toHaveLength(6)
    expect(within(screen.getByTestId('lab-cross-market-combo-corr')).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByTestId('lab-cross-market-combo-recent')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-cross-market-combo-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    const d = data.decomp.mdd
    expect(Math.abs(d.comp + d.divC1 - d.c1VsAvg)).toBeLessThan(0.02)
    expect(screen.getByTestId('lab-cross-market-combo-decomp').textContent).toContain(pct(d.WA_B))
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
