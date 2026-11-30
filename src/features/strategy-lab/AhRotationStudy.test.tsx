import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/ah-rotation.json'
import AhRotationStudy from './AhRotationStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-100 A / H 股同股不同价的轮动', () => {
  it('状态与结论来自回测结果：两个候选都「不通过」，一句话结论引用主要数字', () => {
    render(<AhRotationStudy />)
    const card = screen.getByTestId('lab-ah-rotation')
    expect(card.id).toBe('lab-ah-rotation')
    expect(data.gates.C1.verdict).toBe('不通过')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    const answer = screen.getByTestId('lab-ah-rotation-answer').textContent ?? ''
    for (const v of [data.main.C1.C.cagr, data.main.C1.H.cagr, data.main.C1.A.cagr, data.main.C2.C.cagr, data.main.C2.A.cagr, data.decay[0].C2.cagr]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('进攻型门槛：O1 两个候选都差不到 2 个百分点；门槛表 10 行，失败项与数据一致', () => {
    render(<AhRotationStudy />)
    for (const c of ['C1', 'C2'] as const) {
      const B = data.gates[c].B as 'A' | 'H'
      expect(data.main[c].C.cagr - data.main[c][B].cagr).toBeLessThan(2)
      expect(data.gates[c].failed).toContain('O1')
    }
    const rows = within(screen.getByTestId('lab-ah-rotation-gates')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(10)
    expect(rows[0].textContent).toContain('不过')
  })

  it('主表 8 行、近期 3 段、分段、发布前后、股息敏感性与探索全部列出；第二实现一致', () => {
    render(<AhRotationStudy />)
    expect(within(screen.getByTestId('lab-ah-rotation-main')).getAllByRole('row')).toHaveLength(9)
    expect(within(screen.getByTestId('lab-ah-rotation-recent')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-ah-rotation-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 1)
    expect(within(screen.getByTestId('lab-ah-rotation-decay')).getAllByRole('row')).toHaveLength(3)
    expect(within(screen.getByTestId('lab-ah-rotation-dividend')).getAllByRole('row')).toHaveLength(data.dividend.length + 1)
    expect(within(screen.getByTestId('lab-ah-rotation-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
