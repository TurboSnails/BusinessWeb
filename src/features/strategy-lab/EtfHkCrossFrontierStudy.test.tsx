import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/etf-hk-cross-frontier.json'
import EtfHkCrossFrontierStudy from './EtfHkCrossFrontierStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

describe('研究中 · L-136 A 股 ETF / 港股 / 跨市场前沿复查', () => {
  it('结论来自回测结果：按门槛读数与超预算标签都显示，不改任何规则', () => {
    render(<EtfHkCrossFrontierStudy />)
    const card = screen.getByTestId('lab-etf-hk-cross-frontier')
    expect(card.id).toBe('lab-etf-hk-cross-frontier')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain(data.gradeByGates)
    expect(card.textContent).toContain(data.finalLabel)
    expect(card.textContent).toContain('不改任何影子运行与前推记录')
    const answer = screen.getByTestId('lab-etf-hk-cross-frontier-answer').textContent ?? ''
    for (const v of [data.main.C1.cagr, data.main.C1.mdd, data.main.B.cagr, data.main.B.mdd, data.recent[0].C1.cagr, data.recent[0].K.cagr]) {
      expect(answer).toContain(pct(v))
    }
  })

  it('防守门槛：九条全过时等级为历史未证伪；数字与门槛一致', () => {
    render(<EtfHkCrossFrontierStudy />)
    expect(data.gates).toHaveLength(9)
    const allPass = data.gates.every(g => g.pass)
    expect(data.gradeByGates).toBe(allPass ? '历史未证伪' : data.gradeByGates)
    expect(data.main.C1.mdd - data.main.B.mdd).toBeGreaterThanOrEqual(10)
    expect(data.main.C1.cagr - data.main.B.cagr).toBeGreaterThanOrEqual(-1)
    expect(data.main.C1.cagr).toBeGreaterThan(data.main.K.cagr)
    const rows = within(screen.getByTestId('lab-etf-hk-cross-frontier-gates')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(9)
    expect(rows[0].textContent).toContain('过：')
  })

  it('主表、近期分段、九项前沿、探索网格都列出；第二实现一致', () => {
    render(<EtfHkCrossFrontierStudy />)
    const main = within(screen.getByTestId('lab-etf-hk-cross-frontier-main')).getAllByRole('row').slice(1)
    expect(main).toHaveLength(4)
    expect(main[3].textContent).toContain(pct(data.main.H.mdd))
    expect(within(screen.getByTestId('lab-etf-hk-cross-frontier-recent')).getAllByRole('row')).toHaveLength(data.recent.length + 1)
    expect(within(screen.getByTestId('lab-etf-hk-cross-frontier-frontier')).getAllByRole('listitem')).toHaveLength(9)
    expect(within(screen.getByTestId('lab-etf-hk-cross-frontier-explore')).getAllByRole('row')).toHaveLength(data.explore.length + 1)
    expect(screen.getByTestId('lab-etf-hk-cross-frontier-x9').textContent).toContain(pct(data.friendRecent[0].rule))
    expect(data.replication.maxDiff).toBeLessThan(1e-9)
  })
})
