import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/rotation-frontier.json'
import RotationFrontierStudy from './RotationFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-134 轮动族前沿复查', () => {
  it('结论来自回测结果：C1 部分成立、C2 不通过，不改板块轮动', () => {
    render(<RotationFrontierStudy />)
    const card = screen.getByTestId('lab-rotation-frontier')
    expect(card.id).toBe('lab-rotation-frontier')
    expect(data.verdict.C1).toBe('超预算探索（门槛读数部分成立）')
    expect(data.verdict.C2).toBe('超预算探索（门槛读数不通过）')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改板块轮动')

    const answer = screen.getByTestId('lab-rotation-frontier-answer').textContent ?? ''
    const c2 = data.main.find(r => r.key === 'C2')!
    const s1 = data.main.find(r => r.key === 'S1')!
    expect(answer).toContain(pct(c2.mdd))
    expect(answer).toContain(pct(s1.mdd))
    expect(answer).toContain(pct(data.etf.find(e => e.seg === '2015')!.C1.cagr))
  })

  it('主表 6 行、ETF 5 段、危机 7 段', () => {
    render(<RotationFrontierStudy />)
    expect(within(screen.getByTestId('lab-rotation-frontier-main')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-rotation-frontier-etf')).getAllByRole('row')).toHaveLength(6)
    expect(within(screen.getByTestId('lab-rotation-frontier-crisis')).getAllByRole('row')).toHaveLength(8)
  })

  it('门槛表列出未过项：C1 的 O4、R5，C2 的 D3、R6', () => {
    render(<RotationFrontierStudy />)
    expect(data.gates.C1.failed).toEqual(['O4', 'R5'])
    expect(data.gates.C2.failed).toEqual(['D3', 'R6'])
    const c1 = within(screen.getByTestId('lab-rotation-frontier-gates-C1')).getAllByRole('row').slice(1)
    expect(c1).toHaveLength(10)
    expect(c1.find(r => r.textContent?.startsWith('R5'))!.textContent).toContain('不过')
    const c2 = within(screen.getByTestId('lab-rotation-frontier-gates-C2')).getAllByRole('row').slice(1)
    expect(c2.find(r => r.textContent?.startsWith('D3'))!.textContent).toContain('不过')
  })

  it('前沿文献逐项 7 条、探索 11 格', () => {
    render(<RotationFrontierStudy />)
    expect(within(screen.getByTestId('lab-rotation-frontier-literature')).getAllByRole('listitem')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-rotation-frontier-explore')).getAllByRole('row')).toHaveLength(12)
    const x6 = data.explore.find(x => x.id === 'X6')!
    expect(screen.getByTestId('lab-rotation-frontier-x6').textContent).toContain(pct(x6.main.cagr))
  })
})
