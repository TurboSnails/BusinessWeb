import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/hk-dividend.json'
import HkDividendStudy from './HkDividendStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-098 港股高股息代替恒指', () => {
  it('状态与结论来自回测结果：两个候选都是「历史未证伪」，不进综合策略', () => {
    render(<HkDividendStudy />)
    const card = screen.getByTestId('lab-hk-dividend')
    expect(card.id).toBe('lab-hk-dividend')
    expect(data.gates.C1.verdict).toBe('历史未证伪')
    expect(data.gates.C2.verdict).toBe('历史未证伪')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不进综合策略')

    const answer = screen.getByTestId('lab-hk-dividend-answer').textContent ?? ''
    for (const v of [data.main.C1.cagr, data.main.H.cagr, data.main.C1.mdd, data.main.H.mdd, data.main.C2.cagr, data.main.H2.cagr]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('进攻型门槛：O1 多 2 个百分点、O2 回撤不深超过 3、O3 夏普不更低；门槛表 9 行全过', () => {
    render(<HkDividendStudy />)
    for (const [c, b] of [['C1', 'H'], ['C2', 'H2']] as const) {
      expect(data.gates[c].failed).toHaveLength(0)
      expect(data.main[c].cagr - data.main[b].cagr).toBeGreaterThanOrEqual(2)
      expect(data.main[c].mdd - data.main[b].mdd).toBeGreaterThanOrEqual(-3)
      expect(data.main[c].sharpe).toBeGreaterThanOrEqual(data.main[b].sharpe)
    }
    const gateRows = within(screen.getByTestId('lab-hk-dividend-gates')).getAllByRole('row').slice(1)
    expect(gateRows).toHaveLength(9)
    for (const r of gateRows) expect(r.textContent).not.toContain('不过')
  })

  it('主表 4 行、近期 3 段、分段与探索、发布前后与补充核对全部列出', () => {
    render(<HkDividendStudy />)
    const rows = within(screen.getByTestId('lab-hk-dividend-main')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    expect(rows[0].textContent).toContain(pct(data.main.C1.mdd))
    expect(within(screen.getByTestId('lab-hk-dividend-recent')).getAllByRole('row')).toHaveLength(4)
    expect(within(screen.getByTestId('lab-hk-dividend-segments')).getAllByRole('row')).toHaveLength(data.segments.length + 2)
    expect(within(screen.getByTestId('lab-hk-dividend-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(data.explore).toHaveLength(4)
    expect(screen.getByTestId('lab-hk-dividend-publication').textContent).toContain(pct(data.publication.c1Post.C))
    expect(screen.getByTestId('lab-hk-dividend-report').textContent).toContain(pct(data.report.dailyMdd.H))
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
