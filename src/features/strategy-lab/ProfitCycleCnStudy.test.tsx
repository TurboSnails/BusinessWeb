import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import raw from '../../../docs/research/profit-cycle-cn-2026-12-16/results.json'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'
import ProfitCycleCnStudy, { PC, pct } from './ProfitCycleCnStudy'

describe('研究中 · L-150 盈利下行择时', () => {
  it('导出数字与 results.json 一致；不通过，2008 年全程满仓', () => {
    const c = raw.confirm.C1
    expect(PC.main.C.cagr).toBeCloseTo(c.C.cagr * 100, 2)
    expect(PC.main.H.mdd).toBeCloseTo(c.H.mdd * 100, 2)
    expect(PC.main.score).toBeCloseTo(c.score, 2)
    expect(PC.verdict).toBe(c.verdict)
    expect(c.verdict).toBe('不通过')
    expect(PC.episodes[0].C).toBeCloseTo(PC.episodes[0].H, 2)
    expect(PC.halfRuns.some(([a, b]) => a <= '2008-10' && b >= '2007-10')).toBe(false)
    for (const e of PC.explore) expect(e.score, e.name).toBeLessThan(e.scoreB)
    expect(PC.gates).toHaveLength(8)
  })

  it('卡片写出结论、门槛与危机段', () => {
    render(<MemoryRouter><ProfitCycleCnStudy /></MemoryRouter>)
    const answer = screen.getByTestId('lab-profit-cycle-cn-answer').textContent ?? ''
    expect(answer).toContain('不通过')
    expect(answer).toContain(pct(PC.main.C.cagr))
    expect(within(screen.getByTestId('lab-profit-cycle-cn-gates')).getAllByRole('row')).toHaveLength(PC.gates.length + 1)
    expect(within(screen.getByTestId('lab-profit-cycle-cn-episodes')).getAllByRole('row')).toHaveLength(PC.episodes.length + 1)
    expect(within(screen.getByTestId('lab-profit-cycle-cn-explore')).getAllByRole('row')).toHaveLength(PC.explore.length + 1)
    expect(screen.getByTestId('lab-profit-cycle-cn-now').textContent).toContain('修复早期')
  })

  it('登记在「A 股 / 港股」择时，汇总里是 L-150 不通过', () => {
    const s = LAB_STUDIES.find(x => x.id === 'lab-profit-cycle-cn')!
    expect([s.tab, s.status]).toEqual(['cn', 'fail'])
    const e = STRATEGY_SUMMARY.find(x => x.id === 'L-150')!
    expect([e.verdict, e.link?.hash]).toEqual(['unreliable', 'lab-profit-cycle-cn'])
  })
})
