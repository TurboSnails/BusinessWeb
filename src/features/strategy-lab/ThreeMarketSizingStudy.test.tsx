import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/three-market-sizing.json'
import ThreeMarketSizingStudy from './ThreeMarketSizingStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('L-117 三地分仓位（A 股、港股四票定仓位）', () => {
  it('状态与结论来自回测结果：C1「历史未证伪」、C2「不通过」，一句话结论引用主要数字', () => {
    render(<ThreeMarketSizingStudy />)
    const card = screen.getByTestId('lab-three-market-sizing')
    expect(card.id).toBe('lab-three-market-sizing')
    expect(data.gates.C1.verdict).toBe('历史未证伪')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    const answer = screen.getByTestId('lab-three-market-sizing-answer').textContent ?? ''
    for (const v of [data.main.C1.cagr, data.main.C1.mdd, data.main.B.cagr, data.main.B.mdd, data.main.C2.mdd]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('门槛与数据一致：C1 九条全过，C2 的 D1 回撤浅不到 10 个百分点', () => {
    render(<ThreeMarketSizingStudy />)
    expect(data.main.C1.mdd - data.main.B.mdd).toBeGreaterThanOrEqual(10)
    expect(data.main.C1.cagr).toBeGreaterThan(data.main.K1.cagr)
    expect(data.gates.C1.failed).toHaveLength(0)
    expect(data.main.C2.mdd - data.main.B.mdd).toBeLessThan(10)
    expect(data.gates.C2.failed).toContain('D1')
    for (const [id, c] of [['lab-three-market-sizing-gates-c1', 'C1'], ['lab-three-market-sizing-gates-c2', 'C2']] as const) {
      const rows = within(screen.getByTestId(id)).getAllByRole('row').slice(1)
      expect(rows).toHaveLength(9)
      expect(rows.filter(r => r.textContent?.includes('不过'))).toHaveLength(data.gates[c].failed.length)
    }
  })

  it('主表 7 行、近期 3 段、逐年与探索全部列出；第二实现一致', () => {
    render(<ThreeMarketSizingStudy />)
    expect(within(screen.getByTestId('lab-three-market-sizing-main')).getAllByRole('row')).toHaveLength(8)
    expect(within(screen.getByTestId('lab-three-market-sizing-recent')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-three-market-sizing-years')).getAllByRole('row')).toHaveLength(data.years.length + 1)
    expect(within(screen.getByTestId('lab-three-market-sizing-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(screen.getByTestId('lab-three-market-sizing-report').textContent).toContain(pct(data.report.p2.C1.mdd))
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
