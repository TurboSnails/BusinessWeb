import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import BearMarketOptions from './BearMarketOptions'
import { PHASE_ANSWER, PLANS, S1_DETAIL, SIZE_ANSWER, TERMS } from '../features/bear-options/data'

const renderPage = () => render(<MemoryRouter><BearMarketOptions /></MemoryRouter>)
afterEach(() => { cleanup(); try { window.localStorage.clear() } catch { /* 无存储时忽略 */ } })

describe('熊市期权策略对比', () => {
  it('最上面先说结论和要做什么，各块收起、点开能看', () => {
    renderPage()
    const card = screen.getByTestId('bo-plain').textContent ?? ''
    expect(card).toContain('这里比较 4 种做法在 3 种假想行情里的表现。')
    expect(card).toContain('今天不用照着下单。')
    expect(card).toContain('长期看涨权，赚 10.7%')
    expect(card).toContain('看涨权收租，赚 31.2%')
    expect(card).toContain('承诺跌到约定价就买入。这次模拟中，账户从高点一度下跌 5.6%。实际可能跌得更多。')
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds).toHaveLength(8)
    expect(folds.every(d => !d.open)).toBe(true)
    fireEvent.click(folds[0]!.querySelector('summary')!)
    expect(folds[0]!.open).toBe(true)
  })

  it('四套方案、三条铁律都在页上', () => {
    renderPage()
    for (const p of PLANS) expect(screen.getByTestId(`bo-plan-${p.id}`).textContent).toContain(p.name)
    for (const r of ['r1', 'r2', 'r3']) expect(screen.getByTestId(`bo-rule-${r}`)).toBeTruthy()
  })

  it('帮我选：选阶段和账户后给出原作者做法与本站提醒，可重新选', () => {
    renderPage()
    expect(screen.getByTestId('bo-answer').textContent).toContain('选一个试试')
    fireEvent.click(screen.getByTestId('bo-phase-panic'))
    expect(screen.getByTestId('bo-phase-panic').getAttribute('aria-pressed')).toBe('true')
    const t = screen.getByTestId('bo-answer').textContent ?? ''
    expect(t).toContain('原作者会这么做')
    expect(t).toContain('14%')
    fireEvent.click(screen.getByTestId('bo-size-mid'))
    expect(screen.getByTestId('bo-answer').textContent).toContain('原图只讲了')
    fireEvent.click(screen.getByRole('button', { name: '重新选' }))
    expect(screen.getByTestId('bo-answer').textContent).toContain('选一个试试')
    for (const k of Object.keys(PHASE_ANSWER)) expect(PHASE_ANSWER[k as 'crash'].watch.length).toBeGreaterThan(10)
    expect(Object.keys(SIZE_ANSWER)).toEqual(['small', 'mid', 'large'])
  })

  it('行情切换：默认 V 型快反 LEAPS 赢；切到死猫跳是低行权价卖 Put 回撤最浅', () => {
    renderPage()
    expect(screen.getByTestId('bo-bar-leaps').textContent).toContain('这次赢了')
    expect(screen.getByTestId('bo-bar-leaps').textContent).toContain('+10.73%')
    fireEvent.click(screen.getByTestId('bo-seg-s2'))
    expect(screen.getByTestId('bo-bar-pmcc').textContent).toContain('这次赢了')
    fireEvent.click(screen.getByTestId('bo-seg-s3'))
    expect(screen.getByTestId('bo-bar-csp').textContent).toContain('这次赢了')
    expect(screen.getByTestId('bo-bar-csp').textContent).toContain('−5.64%')
    expect(screen.queryByTestId('bo-bar-pmcc')).toBeNull()
  })

  it('成绩单表格照原图数字，各剧本第 1 名标对', () => {
    renderPage()
    expect(screen.getByTestId('bo-cell-s1-leaps').textContent).toContain('第 1')
    expect(screen.getByTestId('bo-cell-s2-pmcc').textContent).toContain('第 1')
    expect(screen.getByTestId('bo-cell-s3-csp').textContent).toContain('第 1')
    expect(screen.getByTestId('bo-cell-s3-pmcc').textContent).toBe('—')
    expect(screen.getByTestId('bo-cell-s1-stock').textContent).toBe('+13.68%')
  })

  it('术语点开有白话，再点收起', () => {
    renderPage()
    const btn = screen.getAllByRole('button', { name: 'Delta' })[0]!
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(document.body.textContent).toContain(TERMS.Delta)
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('false')
  })

  it('剧本一算账自洽；仓位条与本站提醒都在', () => {
    expect(69701 + 40827 + 201).toBe(110729)
    expect(Math.round(((40827 - 30299) / 30299) * 10000) / 100).toBe(34.75)
    expect(100000 + 949 + 288).toBe(101237)
    expect(S1_DETAIL.leaps[2][1]).toContain('$110,729')
    renderPage()
    expect(screen.getByTestId('bo-exposure').textContent).toContain('约 92%')
    const t = screen.getByTestId('bo-review').textContent ?? ''
    expect(t).toContain('实际拿了多少股票')
    expect(t).toContain('不进综合策略')
  })
})
