import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/recent-health.json'
import RecentHealthStudy from './RecentHealthStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const rule = (id: string) => data.rules.find(r => r.id === id)!
const w = (id: string, k: string) => rule(id).windows.find(x => x.key === k) as { S: { cagr: number; mdd: number }; B: { cagr: number; mdd: number }; dCagr: number }

describe('研究中 · L-094 在用规则近期体检', () => {
  it('描述性、0 次试验，不改原结论；结论计数与各规则一致', () => {
    render(<RecentHealthStudy />)
    const card = screen.getByTestId('lab-recent-health')
    expect(card.id).toBe('lab-recent-health')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何原结论')
    expect(data.trials).toBe(0)
    expect(data.rules).toHaveLength(12)
    const total = Object.values(data.counts).reduce((a, b) => a + b, 0)
    expect(total).toBe(12)
    for (const [k, n] of Object.entries(data.counts)) expect(data.rules.filter(r => r.verdict === k)).toHaveLength(n)

    const answer = screen.getByTestId('lab-recent-health-answer').textContent ?? ''
    expect(answer).toContain(`仍有效 ${data.counts['仍有效']} 条`)
    expect(answer).toContain(pct(w('v22', '2015').S.mdd))
    expect(answer).toContain(pct(w('v22', '2015').B.mdd))
  })

  it('已知结论：现行减弱、M13 / 板块轮动 / 防守倾斜已失效、R2 仍有效', () => {
    expect(rule('v22').verdict).toBe('减弱')
    expect(rule('m13').verdict).toBe('已失效')
    expect(rule('l037').verdict).toBe('已失效')
    expect(rule('l026').verdict).toBe('已失效')
    expect(rule('l078').verdict).toBe('仍有效')
    expect(rule('l069').verdict).toBe('减弱')
  })

  it('汇总表 12 行、明显有效 / 失效与滚动表 11 行（金银比按笔另列），ETF 表 6 行', () => {
    render(<RecentHealthStudy />)
    const rows = within(screen.getByTestId('lab-recent-health-summary')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(12)
    expect(rows[0].textContent).toContain(pct(w('v22', '2015').S.cagr))
    expect(rows[6].textContent).toContain(pct(w('l078', '2015').S.cagr))
    expect(rows[4].textContent).toContain('锁箱段另列') // 风格轮动 2023 年起只引用锁箱
    expect(within(screen.getByTestId('lab-recent-health-episodes')).getAllByRole('row')).toHaveLength(12)
    expect(within(screen.getByTestId('lab-recent-health-rolling')).getAllByRole('row')).toHaveLength(12)
    expect(within(screen.getByTestId('lab-recent-health-etf')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-recent-health-events')).getAllByRole('row')).toHaveLength(data.events.length + 1)
    expect(within(screen.getByTestId('lab-recent-health-detail')).getAllByRole('row')).toHaveLength(11 * 4 + 1)
    expect(screen.getByTestId('lab-recent-health-lines').querySelectorAll('li')).toHaveLength(12)
  })
})
