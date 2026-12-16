import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/dividend-spread-variants.json'
import DividendSpreadVariantsStudy from './DividendSpreadVariantsStudy'

const pct = (value: number, digits = 1): string => `${value < 0 ? '−' : ''}${(Math.abs(value) * 100).toFixed(digits)}%`

describe('研究中 · L-109 股息差多种写法与 L-110 前推', () => {
  it('标为探索，结论数字来自回测结果', () => {
    render(<MemoryRouter><DividendSpreadVariantsStudy /></MemoryRouter>)
    expect(screen.getByTestId('lab-dividend-spread-variants-scope').textContent).toContain('不是样本外确认')
    const answer = screen.getByTestId('lab-dividend-spread-variants-answer').textContent
    expect(answer).toContain('9.18%')
    expect(answer).toContain('−22.56%')
    expect(answer).toContain(pct(data.lv['一直持有沪深300']['2014 起'].mdd))
    expect(answer).toContain('L-110')
  })

  it('三张表的行数与数字对得上', () => {
    render(<MemoryRouter><DividendSpreadVariantsStudy /></MemoryRouter>)
    const ds = within(screen.getByTestId('lab-dsv-ds')).getAllByRole('row').slice(1)
    expect(ds).toHaveLength(9)
    expect(ds[6].textContent).toContain(pct(data.ds.S3.full.annual, 2))
    const lv = within(screen.getByTestId('lab-dsv-lv')).getAllByRole('row').slice(1)
    expect(lv[4].textContent).toContain('9.20%')
    expect(within(screen.getByTestId('lab-dsv-erp')).getAllByRole('row')).toHaveLength(6)
  })

  it('前推说明写明判定时点、门槛和事先回放', () => {
    render(<MemoryRouter><DividendSpreadVariantsStudy /></MemoryRouter>)
    const forward = screen.getByTestId('lab-dsv-forward').textContent
    expect(forward).toContain('2029-12-03')
    expect(forward).toContain('≥ 20%')
    expect(forward).toContain(`确认 ${data.replay.C1['确认']}`)
  })
})
