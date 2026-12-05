import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/cn-timing-frontier.json'
import CnTimingFrontierStudy from './CnTimingFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!

describe('研究中 · L-135 A 股指数择时前沿复查', () => {
  it('结论来自回测：C1 部分成立（只差安慰剂）、C2 部分成立，不改仓位规则', () => {
    render(<CnTimingFrontierStudy />)
    const card = screen.getByTestId('lab-cn-timing-frontier')
    expect(card.id).toBe('lab-cn-timing-frontier')
    expect(data.verdict.C1).toBe('部分成立（历史）')
    expect(data.failed.C1).toEqual(['R3'])
    expect(data.verdict.C2).toBe('部分成立（历史）')
    expect(data.failed.C2).toEqual(['R1', 'R4', 'R6'])
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改仓位规则')

    const answer = screen.getByTestId('lab-cn-timing-frontier-answer').textContent ?? ''
    expect(answer).toContain(pct(row('C1').cagr))
    expect(answer).toContain(pct(row('C1').mdd))
    expect(answer).toContain(pct(row('H').cagr))
    expect(answer).toContain(pct(row('K1').cagr))
    expect(answer).toContain(pct(row('C2').mdd))
  })

  it('主表 5 行、分段 4 行、门槛 9 行；C1 发表后不再领先持有', () => {
    render(<CnTimingFrontierStudy />)
    expect(within(screen.getByTestId('lab-cn-timing-frontier-main')).getAllByRole('row')).toHaveLength(6)
    const segRows = within(screen.getByTestId('lab-cn-timing-frontier-segments')).getAllByRole('row').slice(1)
    expect(segRows).toHaveLength(4)
    const post = data.segments[3]
    expect(post.C1![0]).toBeLessThan(post.H[0])
    expect(segRows[3].textContent).toContain(pct(post.C1![0]))
    const gateRows = within(screen.getByTestId('lab-cn-timing-frontier-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(gateRows[5].textContent).toContain('不过：p = 0.220')
  })

  it('前沿逐项覆盖本族 8 项研究，探索网格全部列出并标明不能采用', () => {
    render(<CnTimingFrontierStudy />)
    const items = within(screen.getByTestId('lab-cn-timing-frontier-frontier')).getAllByRole('listitem')
    expect(items).toHaveLength(8)
    expect(new Set(data.frontier.map(f => f.study)).size).toBe(8)
    const explore = within(screen.getByTestId('lab-cn-timing-frontier-explore')).getAllByRole('row').slice(1)
    expect(explore).toHaveLength(data.explore.length)
    expect(new Set(data.explore.map(e => e.study))).toEqual(new Set(data.frontier.map(f => f.study)))
    expect(screen.getByTestId('lab-cn-timing-frontier').textContent).toContain('不能据此采用')
  })
})
