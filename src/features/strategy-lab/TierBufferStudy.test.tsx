import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/tier-buffer.json'
import TierBufferStudy from './TierBufferStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-115 宏观攻守档位缓冲带', () => {
  it('结论来自回测结果：不通过，不改综合策略', () => {
    render(<TierBufferStudy />)
    const card = screen.getByTestId('lab-tier-buffer')
    expect(card.id).toBe('lab-tier-buffer')
    expect(data.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改综合策略')

    const answer = screen.getByTestId('lab-tier-buffer-answer').textContent ?? ''
    expect(answer).toContain(pct(data.main.B.mdd))
    expect(answer).toContain(pct(data.main.C1.mdd))
    expect(answer).toContain(String(data.main.B.aba))
    expect(answer).toContain(String(data.main.C1.aba))
    expect(data.main.C1.switchesPerYear).toBeLessThan(data.main.B.switchesPerYear)
    expect(data.main.C1.mdd).toBeLessThan(data.main.B.mdd)
  })

  it('主表 3 行、门槛 9 条且 D1 不过、R6 过', () => {
    render(<TierBufferStudy />)
    const rows = within(screen.getByTestId('lab-tier-buffer-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain(pct(data.main.C1.cagr))
    expect(rows[1].textContent).toContain(pct(data.main.B.cagr))

    const g = within(screen.getByTestId('lab-tier-buffer-gates')).getAllByRole('row').slice(1)
    expect(g).toHaveLength(9)
    expect(data.failed).toContain('D1')
    expect(data.failed).not.toContain('R6')
    expect(g[0].textContent).toContain('不过')
  })

  it('近期分段与探索网格都列出', () => {
    render(<TierBufferStudy />)
    const recent = data.windows.find(w => w.key === 'r2015')!
    expect(screen.getByTestId('lab-tier-buffer-recent').textContent).toContain(pct(recent.C1.mdd))
    expect(within(screen.getByTestId('lab-tier-buffer-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore.length).toBe(7)
  })
})
