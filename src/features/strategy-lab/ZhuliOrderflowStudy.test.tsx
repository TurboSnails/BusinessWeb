import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import ZhuliOrderflowStudy from './ZhuliOrderflowStudy'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'

describe('研究中 · L-143 主力痕迹', () => {
  it('结论、没法测的说法、判定表、报告项与「还没做」都在', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><ZhuliOrderflowStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-zhuli-orderflow')
    expect(article.id).toBe('lab-zhuli-orderflow')
    const answer = screen.getByTestId('lab-zhuli-orderflow-answer').textContent ?? ''
    expect(answer).toContain('没找到能读出主力意图、跟着买、扣完成本还赚钱的信号')
    expect(answer).toContain('回避')
    expect(within(screen.getByTestId('lab-zhuli-orderflow-untestable')).getAllByRole('row')).toHaveLength(5)
    const v = screen.getByTestId('lab-zhuli-orderflow-verdicts')
    expect(within(v).getAllByRole('row')).toHaveLength(7)
    for (const t of ['+0.62%', '−0.43%', '−0.90%', '−1.23%', '−0.88%', '−2.29']) expect(v.textContent).toContain(t)
    const extras = screen.getByTestId('lab-zhuli-orderflow-extras').textContent ?? ''
    for (const t of ['低位吸筹', '−1.14%', '+0.92%', '动量']) expect(extras).toContain(t)
    expect(article.textContent).toContain('2026-12-09')
    expect(article.textContent).toContain('不构成买卖建议')
  })

  it('登记在 A 股页签，与高管买入同组且排在它前面，汇总为不通过', () => {
    const ids = LAB_STUDIES.map(x => x.id)
    const s = LAB_STUDIES.find(x => x.id === 'lab-zhuli-orderflow')
    expect(s?.tab).toBe('cn')
    expect(s?.group).toBe('select')
    expect(s?.status).toBe('fail')
    expect(s?.statusText).toBe('不通过')
    expect(s?.date).toBe('2026-12-08')
    expect(ids.indexOf('lab-zhuli-orderflow')).toBe(ids.indexOf('lab-insider-buyback-cn') - 1)
    const e = STRATEGY_SUMMARY.find(x => x.id === 'L-143')
    expect(e?.market).toBe('cn')
    expect(e?.verdict).toBe('unreliable')
    expect(e?.verdictText).toBe('不通过')
    expect(e?.link).toEqual({ path: '/invest/strategy-lab', hash: 'lab-zhuli-orderflow' })
  })
  it('追加：户数增加 5% 卖出的两行与组合比影子读数', () => {
    render(<ZhuliOrderflowStudy />)
    const rows = within(screen.getByTestId('lab-zhuli-orderflow-exit')).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1].textContent).toContain('+3.6%（t +1.77）')
    expect(rows[2].textContent).toContain('+1.4%（t +0.81）')
    expect(screen.getByText(/卖点没有择时作用/)).toBeTruthy()
  })
})
