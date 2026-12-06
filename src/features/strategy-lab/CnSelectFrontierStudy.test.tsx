import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import data from './data/cn-select-frontier.json'
import CnSelectFrontierStudy from './CnSelectFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-137 A 股选股 / 转债 / 另类防守资产前沿复查', () => {
  it('结论来自回测结果：C1 不通过（回撤深）、C2 部分成立（只差成本翻倍），不改规则', () => {
    render(<CnSelectFrontierStudy />)
    const card = screen.getByTestId('lab-cn-select-frontier')
    expect(card.id).toBe('lab-cn-select-frontier')
    expect(data.verdict.C1).toBe('超预算探索（门槛读数不通过）')
    expect(data.verdict.C2).toBe('部分成立（历史）')
    expect(data.failed.C2).toEqual(['R5'])
    expect(data.failed.C1).toContain('O2')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何规则')
    const answer = screen.getByTestId('lab-cn-select-frontier-answer').textContent ?? ''
    for (const r of [...data.cb.rows, ...data.fut.rows.filter(x => x.key === 'C2' || x.key === 'B')]) {
      expect(answer).toContain(pct(r.cagr))
      expect(answer).toContain(pct(r.mdd))
    }
    expect(answer).toContain(data.fut.r5CagrDiff.toFixed(3))
    expect(data.fut.r5CagrDiff).toBeLessThan(1)
  })

  it('逐项前沿检索覆盖本族 8 项研究，3 项回测', () => {
    render(<CnSelectFrontierStudy />)
    const rows = within(screen.getByTestId('lab-cn-select-frontier-frontier')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(8)
    expect(data.frontier.filter(f => f.tested).map(f => f.id)).toEqual(['lab-cbond-double-low', 'lab-cn-cta', 'lab-cn-gold-leg'])
  })

  it('主表、门槛与探索网格行数正确；门槛文字与通过与否一致', () => {
    render(<CnSelectFrontierStudy />)
    expect(within(screen.getByTestId('lab-cn-select-frontier-cb')).getAllByRole('row').slice(1)).toHaveLength(3)
    expect(within(screen.getByTestId('lab-cn-select-frontier-fut')).getAllByRole('row').slice(1)).toHaveLength(4)
    const gates = within(screen.getByTestId('lab-cn-select-frontier-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(9)
    expect(data.fut.gates.filter(g => !g.pass).map(g => g.id)).toEqual(['R5'])
    expect(gates[7].textContent).toContain('R5 成本翻倍仍过 O1、O2：不过')
    expect(within(screen.getByTestId('lab-cn-select-frontier-explore')).getAllByRole('row').slice(1)).toHaveLength(data.explore.length)
    expect(data.explore.length).toBe(11)
    expect(card()).toContain('不能据此采用')
  })

  it('卡片末尾挂 L-139 X4 前推记录：写明口径替换与预期，记录从 2026-12-31 开始', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rankings: [], missedRankings: [], latestRanking: null, holdings: [], periods: [], summary: null, current: null, decision: null, versusL093: null }), { status: 200, headers: { 'content-type': 'application/json' } })))
    render(<CnSelectFrontierStudy />)
    const text = screen.getByTestId('lab-cn-select-frontier-forward').textContent ?? ''
    expect(text).toContain('20.11%')
    expect(text).toContain('15.90%')
    expect(text).toContain('不改任何仓位规则')
    await waitFor(() => expect(screen.getByTestId('lab-cbond-bsdl-forward-latest').textContent).toContain('2026-12-31 起'))
    vi.unstubAllGlobals()
  })
  it('C1 转股价修正后重算：数字来自 rerun-cp.json，门槛读数仍不通过', () => {
    render(<CnSelectFrontierStudy />)
    const rows = within(screen.getByTestId('lab-cn-select-frontier-rerun')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.rerunCp.c1New.cagr))
    expect(data.rerunCp.verdictNew).toBe('不通过')
    expect(data.rerunCp.failedNew).toContain('O2')
    expect(data.rerunCp.replicationMaxAbsDiff).toBeLessThan(1e-4)
    expect(screen.getByTestId('lab-cn-select-frontier-rerun-why').textContent).toContain(pct(data.rerunCp.x4.cagr))
  })
  it('C2 补大商所（探索）：门槛读数来自 explore-dce.json，页面写明不能采用', () => {
    render(<CnSelectFrontierStudy />)
    expect(within(screen.getByTestId('lab-cn-select-frontier-dce')).getAllByRole('row').slice(1)).toHaveLength(3)
    expect(data.exploreDce.r5New).toBeGreaterThan(1)
    expect(data.exploreDce.r5Old).toBeLessThan(1)
    expect(data.verdict.C2).toBe('部分成立（历史）')
    const why = screen.getByTestId('lab-cn-select-frontier-dce-why').textContent ?? ''
    expect(why).toContain('探索，不能采用')
    expect(why).toContain(data.exploreDce.r5New.toFixed(3))
    expect(data.exploreDce.replicationMaxAbsDiff).toBeLessThan(1e-4)
  })
})

function card(): string {
  return screen.getByTestId('lab-cn-select-frontier').textContent ?? ''
}
