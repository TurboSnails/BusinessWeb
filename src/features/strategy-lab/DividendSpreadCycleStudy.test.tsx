import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/dividend-spread-cycle.json'
import DividendSpreadCycleStudy from './DividendSpreadCycleStudy'

const pct = (value: number, digits = 1): string => `${value < 0 ? '−' : ''}${(Math.abs(value) * 100).toFixed(digits)}%`

describe('研究中 · L-064 股息差大周期与高位防守', () => {
  it('标为探索，主结果与分时段数字来自回测结果', () => {
    render(<DividendSpreadCycleStudy />)
    expect(screen.getByTestId('lab-dividend-spread-cycle-scope').textContent).toContain('不是样本外确认')
    const answer = screen.getByTestId('lab-dividend-spread-cycle-answer').textContent
    expect(answer).toContain(pct(data.long.strategies.cycle.full.annual))
    expect(answer).toContain(pct(data.long.strategies.hold.full.mdd))

    const rows = within(screen.getByTestId('lab-dividend-spread-cycle-main')).getAllByRole('row').slice(1)
    expect(rows[0].textContent).toContain(pct(data.long.strategies.cycle.full.total))
    expect(rows[0].textContent).toContain(pct(data.long.strategies.cycle.full.vol))
    expect(rows[1].textContent).toContain(pct(data.long.strategies.hold.full.annual))

    const windows = within(screen.getByTestId('lab-dividend-spread-cycle-windows')).getAllByRole('row')
    const recent = windows.at(-1)!
    expect(recent.textContent).toContain('2022–2026')
    expect(data.long.strategies.cycle['2022–2026'].annual).toBeCloseTo(data.long.strategies.hold['2022–2026'].annual, 12)
    expect(data.long.strategies.cycle['2022–2026'].mdd).toBeCloseTo(data.long.strategies.hold['2022–2026'].mdd, 12)
  })

  it('展示最新规则状态、股息率口径误差和逐日交叉核对', () => {
    render(<DividendSpreadCycleStudy />)
    const latest = screen.getByTestId('lab-dividend-spread-cycle-latest').textContent
    expect(latest).toContain(data.latest.nextRegime)
    expect(latest).toContain(data.latest.recentTrades.at(-1)!.date)
    const limits = screen.getByTestId('lab-dividend-spread-cycle-limits').textContent
    expect(limits).toContain(`原窗口 ${data.crosscheck.checkedDays} 日`)
    expect(limits).toContain(`长窗口 ${data.crosscheck.long.checkedDays} 日`)
    expect(limits).toContain(`官方 ${data.dividendCheck.latestOfficial.toFixed(2)}%`)
    expect(data.crosscheck.ok).toBe(true)
    expect(data.long.originalSignalUnchanged).toBe(true)
    expect(data.long.historicalPass).toBe(false)
    expect(data.long.gates.G3).toBe(false)
    expect(screen.getByTestId('lab-dividend-spread-cycle-answer').textContent).toContain('不晋级')
  })
})
