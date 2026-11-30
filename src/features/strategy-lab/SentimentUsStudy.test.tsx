import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SentimentUsStudy from './SentimentUsStudy'
import data from './data/sentiment-us.json'

describe('L-097 美股投资者情绪', () => {
  it('把结论、候选和现行策略的数字呈现在卡片上', () => {
    render(<SentimentUsStudy />)
    const article = screen.getByRole('article', { name: '美股投资者过度乐观时减仓，能少亏吗？' })
    expect(article.id).toBe('lab-sentiment-us')
    expect(article.textContent).toContain('C1 不通过 · C2 不通过')
    expect(article.textContent).toContain('两种防守写法都未通过')
    expect(article.textContent).toContain('2022 年')
    const rows = within(screen.getByRole('region', { name: '投资者情绪规则的全期表现' })).getAllByRole('row')
    expect(rows).toHaveLength(7)
    expect(rows[1].textContent).toContain(`${(data.main.B.cagr * 100).toFixed(2)}%`)
    expect(rows[2].textContent).toContain(data.main.C1.sharpe.toFixed(3))
    expect(rows[3].textContent).toContain(data.main.C2.sharpe.toFixed(3))
  })

  it('如实展示防守门槛、近期窗口和发表后窗口', () => {
    render(<SentimentUsStudy />)
    const gates = within(screen.getByRole('region', { name: '投资者情绪规则的逐条门槛' }))
    expect(gates.getAllByRole('row')).toHaveLength(10)
    expect(gates.getAllByText(/未通过/)).toHaveLength(14)
    const recent = within(screen.getByRole('region', { name: '投资者情绪规则的近期表现' }))
    expect(recent.getAllByRole('rowheader').map(row => row.textContent)).toEqual(['2015-01', '2020-01', '2023-01'])
    expect(screen.getByText(/C1 从 2006-09 起/).textContent).toContain('C2 从 2015-04 起')
  })
})
