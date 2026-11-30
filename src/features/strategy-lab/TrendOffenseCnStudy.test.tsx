import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/trend-offense-cn.json'
import TrendOffenseCnStudy from './TrendOffenseCnStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-088 朋友 ETF 规则换装到创业板', () => {
  it('状态与结论来自回测结果：C1 部分成立、C2 不通过，不改规则', () => {
    render(<TrendOffenseCnStudy />)
    const card = screen.getByTestId('lab-trend-offense-cn')
    expect(card.id).toBe('lab-trend-offense-cn')
    expect(data.gates.C1.verdict).toBe('部分成立（历史）')
    expect(data.gates.C2.verdict).toBe('不通过')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改影子运行')

    const answer = screen.getByTestId('lab-trend-offense-cn-answer').textContent ?? ''
    for (const v of [data.main.C1.cagr, data.main.H.cagr, data.main.C1.mdd, data.main.H.mdd, data.main.C2.cagr, data.main.rule300.cagr]) {
      expect(answer).toContain(pct(v))
    }
    expect(answer).toContain(data.r4Year)
  })

  it('进攻门槛：C1 主门槛全过、稳健性 R3 R4 R5 不过；门槛表 8 行', () => {
    render(<TrendOffenseCnStudy />)
    expect(data.gates.C1.failed).toEqual(['R3', 'R4', 'R5'])
    expect(data.main.C1.cagr - data.main.H.cagr).toBeGreaterThanOrEqual(2)
    expect(data.main.C1.mdd).toBeGreaterThanOrEqual(data.main.H.mdd - 3)
    expect(data.main.C1.sharpe).toBeGreaterThanOrEqual(data.main.H.sharpe)
    expect(data.gates.C2.failed).toContain('O1')
    const gateRows = within(screen.getByTestId('lab-trend-offense-cn-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(8)
    expect(gateRows[0].textContent).toContain('过：')
    expect(gateRows[5].textContent).toContain('不过')
  })

  it('主表、分段、ETF 对照与探索网格全部列出', () => {
    render(<TrendOffenseCnStudy />)
    const rows = within(screen.getByTestId('lab-trend-offense-cn-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6)
    expect(rows[0].textContent).toContain(pct(data.main.C1.cagr))
    expect(rows[2].textContent).toContain(pct(data.main.H.mdd))
    expect(within(screen.getByTestId('lab-trend-offense-cn-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 1)
    expect(data.segments.map(s => s.id)).toEqual(expect.arrayContaining(['crash2015', 'bear2018', 'bear2124', 'rally2409']))
    expect(within(screen.getByTestId('lab-trend-offense-cn-etf')).getAllByRole('row')).toHaveLength(data.etf.length)
    expect(within(screen.getByTestId('lab-trend-offense-cn-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(screen.getByTestId('lab-trend-offense-cn-e10').textContent).toContain(pct(data.explore.find(r => r.id === 'E10')!.cagr))
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })

  it('近期分段四行：2014 年初起 C1 不再多赚', () => {
    render(<TrendOffenseCnStudy />)
    const rows = within(screen.getByTestId('lab-trend-offense-cn-recent')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    const post = data.recent.find(r => r.id === 'post2013')!
    expect(post.r6.C1).toBe(false)
    expect(post.C1.cagr).toBeLessThan(post.H.cagr)
    expect(rows[0].textContent).toContain('否')
  })
})
