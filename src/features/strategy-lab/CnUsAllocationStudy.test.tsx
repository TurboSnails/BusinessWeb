import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/cn-us-allocation.json'
import CnUsAllocationStudy from './CnUsAllocationStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-102 A 股与美股按相对估值 / 动量倾斜', () => {
  it('状态与结论来自回测结果：两个候选都「不通过」，一句话结论引用主要数字', () => {
    render(<CnUsAllocationStudy />)
    const card = screen.getByTestId('lab-cn-us-allocation')
    expect(card.id).toBe('lab-cn-us-allocation')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    const answer = screen.getByTestId('lab-cn-us-allocation-answer').textContent ?? ''
    for (const v of [data.main.B.cagr, data.main.B.mdd, data.main.C1.cagr, data.main.C1.mdd, data.main.C2.cagr, data.main.C2.mdd, data.main.U.cagr, data.main.A.cagr]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('门槛与数据一致：C1 防守型 D1 不过（少亏 < 3），C2 进攻型 O1（多赚 < 1）与 O2 不过', () => {
    render(<CnUsAllocationStudy />)
    expect(data.main.C1.mdd - data.main.B.mdd).toBeLessThan(3)
    expect(data.gates.C1.failed).toContain('D1')
    expect(data.main.C2.cagr - data.main.B.cagr).toBeLessThan(1)
    expect(data.gates.C2.failed).toEqual(expect.arrayContaining(['O1', 'O2']))
    for (const [id, c] of [['lab-cn-us-allocation-gates-c1', 'C1'], ['lab-cn-us-allocation-gates-c2', 'C2']] as const) {
      const rows = within(screen.getByTestId(id)).getAllByRole('row').slice(1)
      expect(rows).toHaveLength(9)
      expect(rows.filter(r => r.textContent?.includes('不过'))).toHaveLength(data.gates[c].failed.length)
    }
  })

  it('主表 6 行、近期 4 段、分段与探索全部列出；第二实现一致', () => {
    render(<CnUsAllocationStudy />)
    expect(within(screen.getByTestId('lab-cn-us-allocation-main')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-cn-us-allocation-recent')).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByTestId('lab-cn-us-allocation-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 1)
    expect(within(screen.getByTestId('lab-cn-us-allocation-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
