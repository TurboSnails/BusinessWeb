import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RANKING, WEIGHTS } from './data/strategy-ranking'
import StrategyRanking from './StrategyRanking'

describe('策略实验室 · 综合排名', () => {
  it('权重合计 100%，每档行数与数据一致', () => {
    expect(WEIGHTS.reduce((s, w) => s + w.weight, 0)).toBe(100)
    render(<StrategyRanking />)
    for (const tier of ['base', 'A', 'B', 'C', 'D'] as const) {
      const block = screen.getByTestId(`lab-ranking-tier-${tier}`)
      expect(within(block).getAllByRole('row')).toHaveLength(RANKING.filter(r => r.tier === tier).length + 1)
    }
  })

  it('可执行「弱」的不进 A、B 档；每行都有关键数字和出处', () => {
    for (const r of RANKING) {
      if (r.tier === 'A' || r.tier === 'B') expect(r.exec).not.toBe('弱')
      expect(r.numbers.length).toBeGreaterThan(10)
      expect(r.source.length).toBeGreaterThan(0)
    }
    expect(new Set(RANKING.map(r => r.id)).size).toBe(RANKING.length)
  })

  it('写明基准、同一赌注、示例组合与不是个人建议', () => {
    render(<StrategyRanking />)
    expect(screen.getByTestId('lab-ranking-row-benchmark').textContent).toContain('L-106')
    expect(screen.getByTestId('lab-ranking-bets').textContent).toContain('只保留一层')
    expect(within(screen.getByTestId('lab-ranking-plan')).getAllByRole('row').length).toBeGreaterThan(3)
    expect(screen.getByTestId('lab-ranking').textContent).toContain('不构成个人投资建议')
    expect(screen.getByTestId('lab-ranking-profile').textContent).toContain('25%')
  })
})
