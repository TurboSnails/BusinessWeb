import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import results from '../../../docs/research/divergent-cn-timing-2026-11-30/results.json'
import data from './data/divergent-cn-timing.json'
import DivergentCnTimingStudy from './DivergentCnTimingStudy'

const num = (v: number, d = 3) => (v < 0 ? `−${Math.abs(v).toFixed(d)}` : v.toFixed(d))
const pct = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map(cell => cell.textContent)

describe('研究中 · L-075 A 股择时按专长分工（发散性再研究）', () => {
  it('页面数据与研究结果一致', () => {
    for (const k of ['C1', 'C2'] as const) {
      const c = data.confirm.find(x => x.id === k)!
      const r = results.confirm[k]
      expect(c.verdict).toBe(r.verdict)
      expect(c.sharpe).toBeCloseTo(r.summary.C.sharpe, 4)
      expect(c.mdd).toBeCloseTo(r.summary.C.mdd, 4)
      expect(c.nBreadth).toBe(r.nBreadth)
      expect(c.gates).toEqual(r.gates)
    }
    expect(data.refs.find(x => x.id === 'R1')!.sharpe).toBeCloseTo(results.refs.R1.summary.C.sharpe, 4)
    expect(data.prereg).toBe(results.prereg_commit)
  })

  it('一句话直接回答「没有找到更好的」，判定表逐条显示门槛与结论', () => {
    render(<DivergentCnTimingStudy />)
    const article = screen.getByTestId('lab-divergent-cn-timing')
    expect(article.id).toBe('lab-divergent-cn-timing')
    const answer = within(article).getByTestId('lab-divergent-cn-timing-answer')
    expect(answer.textContent).toContain('没有找到更好的')
    const [c1, c2] = data.confirm
    expect(answer.textContent).toContain(num(c1.sharpe))
    expect(answer.textContent).toContain(num(c2.sharpe))
    expect(answer.textContent).toContain(num(data.refs.find(x => x.id === 'R1')!.sharpe))

    const gateRows = within(screen.getByTestId('lab-divergent-cn-timing-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    expect(cells(gateRows.at(-1)!)).toEqual([c1.verdict, c2.verdict])
    gateRows.slice(0, 8).forEach((row, i) => {
      const id = `G${i + 1}` as keyof typeof c1.gates
      expect(cells(row).map(t => t!.startsWith('过') ? true : t!.startsWith('不过') ? false : null)).toEqual([c1.gates[id], c2.gates[id]])
    })
  })

  it('对比表与探索表的数字来自页面数据', () => {
    render(<DivergentCnTimingStudy />)
    const compareRows = within(screen.getByTestId('lab-divergent-cn-timing-compare')).getAllByRole('row').slice(1)
    expect(compareRows).toHaveLength(1 + data.refs.length + data.confirm.length)
    const r1Row = within(screen.getByTestId('lab-divergent-cn-timing-compare')).getByRole('row', { name: /R1 跌停潮单项/ })
    const r1 = data.refs.find(x => x.id === 'R1')!
    expect(cells(r1Row)).toEqual([num(r1.w, 2), pct(r1.ann), num(r1.sharpe), `${pct(r1.mdd)}${pct(r1.mddBavg)}`, num(r1.sigmaRatio), num(r1.lossRatio)])

    const exploreRows = within(screen.getByTestId('lab-divergent-cn-timing-explore')).getAllByRole('row').slice(1)
    expect(exploreRows).toHaveLength(data.explore.length)
    const e2 = within(screen.getByTestId('lab-divergent-cn-timing-explore')).getByRole('row', { name: /^E2 估值偏贵/ })
    expect(cells(e2)[2]).toBe('从未触发')
    expect(screen.getByTestId('lab-divergent-cn-timing-findings').textContent).toContain('事后挑选')
  })
})
