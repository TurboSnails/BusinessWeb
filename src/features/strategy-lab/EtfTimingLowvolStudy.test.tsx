import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import results from '../../../docs/research/etf-timing-lowvol-2026-11-29/results.json'
import EtfTimingLowvolStudy from './EtfTimingLowvolStudy'

const codes = Object.keys(results.perIndex) as (keyof typeof results.perIndex)[]
const periods = ['A', 'B', 'ALL'] as const
const strategies = ['R0', 'RLV', 'hold', 'lowvol', 'S'] as const
const crashes = ['2008', '2015', '2018', '2021-24'] as const
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
const pct = (value: number) => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}%`
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map(cell => cell.textContent)

describe('研究中 · L-062 空仓时改持红利低波', () => {
  it('标为探索，三个时期与四次大跌的表格数字和研究结果一致', () => {
    render(<EtfTimingLowvolStudy />)
    const article = screen.getByTestId('lab-etf-timing-lowvol')
    const scope = within(article).getByTestId('lab-etf-timing-lowvol-scope')
    expect(scope.textContent).toBe('这是在看过的数据上的探索，不能据此采用。')
    const answer = within(article).getByTestId('lab-etf-timing-lowvol-answer')
    expect(scope.nextElementSibling).toBe(answer)
    expect(answer.textContent).toContain('原版的防守大多消失')

    const windowRows = within(screen.getByTestId('lab-etf-timing-lowvol-windows')).getAllByRole('row').slice(1)
    expect(windowRows.map(cells)).toEqual(strategies.map(strategy => periods.map(period => {
      const annual = median(codes.map(code => results.perIndex[code][period][strategy].annual))
      const dd = median(codes.map(code => results.perIndex[code][period][strategy].dd))
      return `${pct(annual)} / ${pct(dd)}`
    })))

    const crashRows = within(screen.getByTestId('lab-etf-timing-lowvol-crashes')).getAllByRole('row').slice(1)
    expect(crashRows.map(cells)).toEqual(crashes.map(crash => strategies.map(strategy =>
      pct(median(codes.map(code => results.perIndex[code].ALL.crash[crash][strategy]))),
    )))
    expect(article.textContent).toContain(`只有 ${results.summary.ALL.vsS.ok}/${codes.length} 个指数`)
    const expectations = within(article).getByTestId('lab-etf-timing-lowvol-expectations').textContent
    expect(expectations).toContain(`${results.extra.summary.B.rlvMinusR0.crashRetHigher['2021-24']}/${codes.length} 个指数的收益更高`)
    expect(expectations).toContain(`${results.extra.summary.B.rlvMinusR0.crashDeeper['2021-24']}/${codes.length} 个指数的回撤反而更深`)
  })

  it('展开后，三个时期各显示 15 个指数的研究明细', () => {
    render(<EtfTimingLowvolStudy />)
    const summary = screen.getByText(`展开 ${codes.length} 个指数的明细`)
    const details = summary.closest('details')
    expect(details?.open).toBe(false)
    fireEvent.click(summary)
    expect(details?.open).toBe(true)

    for (const period of periods) {
      const rows = within(screen.getByTestId(`lab-etf-timing-lowvol-details-${period}`)).getAllByRole('row').slice(1)
      expect(rows).toHaveLength(codes.length)
      for (const code of codes) {
        const row = within(screen.getByTestId(`lab-etf-timing-lowvol-details-${period}`)).getByRole('row', { name: new RegExp(code) })
        const metrics = results.perIndex[code][period]
        expect(cells(row)).toEqual(strategies.map(key => `${pct(metrics[key].annual)} / ${pct(metrics[key].dd)}`))
      }
    }
  })
})
