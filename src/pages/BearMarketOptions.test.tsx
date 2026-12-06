import React from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import BearMarketOptions from './BearMarketOptions'
import { PLANS, SCENARIOS, S1_DETAIL } from '../features/bear-options/data'

const renderPage = () => render(<MemoryRouter><BearMarketOptions /></MemoryRouter>)

describe('熊市期权策略对比', () => {
  it('四套方案、三个剧本、三条铁律都在页上', () => {
    renderPage()
    for (const p of PLANS) expect(screen.getByTestId(`bo-plan-${p.id}`).textContent).toContain(p.name)
    for (const s of SCENARIOS) expect(screen.getByTestId(`bo-scn-${s.id}`).textContent).toContain(s.winner)
    for (const r of ['r1', 'r2', 'r3']) expect(screen.getByTestId(`bo-rule-${r}`)).toBeTruthy()
  })

  it('成绩单照原图数字，各剧本第 1 名标对（剧本三按回撤越浅越好）', () => {
    renderPage()
    expect(screen.getByTestId('bo-cell-s1-leaps').textContent).toContain('+10.73%')
    expect(screen.getByTestId('bo-cell-s1-leaps').textContent).toContain('第 1')
    expect(screen.getByTestId('bo-cell-s2-pmcc').textContent).toContain('第 1')
    expect(screen.getByTestId('bo-cell-s2-leaps').textContent).toContain('+1.37%')
    expect(screen.getByTestId('bo-cell-s3-csp').textContent).toContain('−5.64%')
    expect(screen.getByTestId('bo-cell-s3-csp').textContent).toContain('第 1')
    expect(screen.getByTestId('bo-cell-s3-pmcc').textContent).toBe('—')
    expect(screen.getByTestId('bo-cell-s1-stock').textContent).toBe('+13.68%')
  })

  it('剧本一算账自洽：现金 + 两张 Call + 利息 = 账户净值', () => {
    expect(69701 + 40827 + 201).toBe(110729)
    expect(Math.round(((40827 - 30299) / 30299) * 10000) / 100).toBe(34.75)
    expect(100000 + 949 + 288).toBe(101237)
    expect(S1_DETAIL.leaps[2][1]).toContain('$110,729')
  })

  it('本站核对写明名次主要由股票暴露决定，且模型推演不进综合策略', () => {
    renderPage()
    const t = screen.getByTestId('bo-review').textContent ?? ''
    expect(t).toContain('实际拿了多少股票')
    expect(t).toContain('不进综合策略')
  })
})
