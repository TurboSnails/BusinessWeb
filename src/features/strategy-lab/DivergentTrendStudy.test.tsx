import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/divergent-trend.json'
import DivergentTrendStudy from './DivergentTrendStudy'

function pct(value: number, digits = 2): string {
  const body = `${Math.abs(value * 100).toFixed(digits)}%`
  return value < 0 ? `−${body}` : body
}

function renderStudy(): void {
  render(
    <MemoryRouter>
      <DivergentTrendStudy />
    </MemoryRouter>,
  )
}

describe('研究中 · L-071 美股趋势 / 防下跌族发散再研究', () => {
  it('一句话如实写出结论和关键数字', () => {
    renderStudy()
    const card = screen.getByTestId('lab-divergent-trend')
    expect(card.id).toBe('lab-divergent-trend')
    expect(card.textContent).toContain('L-071')
    const answer = screen.getByTestId('lab-divergent-trend-answer').textContent ?? ''
    expect(data.foundBetter).toBe(false)
    expect(answer).toContain('没有找到比现行规则更好的写法')
    expect(answer).toContain(pct(data.rules.C1.cagr))
    expect(answer).toContain(pct(data.rules.hold.cagr))
    expect(answer).toContain(pct(data.rules.M13.cagr))
    expect(answer).toContain(pct(data.rules.C1.maxDd, 1))
    expect(answer).toContain(data.placebo.C1.pHolm.toFixed(3))
    expect(answer).toContain(`「${data.verdicts.C1}」`)
  })

  it('诊断表、主结果表与门槛表的行数和数字来自回测结果', () => {
    renderStudy()
    expect(within(screen.getByTestId('lab-divergent-trend-diagnosis')).getAllByRole('row')).toHaveLength(7)

    const main = within(screen.getByTestId('lab-divergent-trend-main')).getAllByRole('row').slice(1)
    expect(main).toHaveLength(5)
    expect(main[3].textContent).toContain('C1 趋势管杠杆')
    expect(main[3].textContent).toContain(pct(data.rules.C1.dailyMaxDd, 1))
    expect(main[4].textContent).toContain(pct(data.rules.C2.cagr))

    const gates = within(screen.getByTestId('lab-divergent-trend-gates')).getAllByRole('row').slice(1)
    expect(gates).toHaveLength(8)
    expect(gates[3].textContent).toContain('G4')
    expect(gates[3].textContent).toContain('不过')
    expect(gates[7].textContent).toContain(data.verdicts.C1)
    expect(gates[7].textContent).toContain(data.verdicts.C2)
  })

  it('点子表列出全部点子，探索最好看的一格只作探索', () => {
    renderStudy()
    const rows = within(screen.getByTestId('lab-divergent-trend-ideas')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(20)
    const e5c = rows.find(r => r.textContent?.includes('E5c'))
    expect(e5c?.textContent).toContain('探索')
    expect(e5c?.textContent).toContain(pct(data.explore.E5c.cagr))
    expect(rows.at(-1)?.textContent).toContain('冷却期内不测')
    expect(screen.getByTestId('lab-divergent-trend-findings').textContent).toContain(pct(data.explore['E1_1.0_0.5'].cagr))
  })
})
