import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PLAN, RANKING, RANKING_AS_OF, REVIEW_NOTES, TIER_RULE, WEIGHTS } from './data/strategy-ranking'
import { findCandidate, pp } from './data/objective-rescore'
import { gradeLabel, hasMinus, letterOf } from './data/grade'
import sizing from '../../../docs/research/portfolio-sizing-2026-11-30/results.json'
import StrategyRanking from './StrategyRanking'

describe('策略实验室 · 综合排名', () => {
  it('权重合计 100%，每档行数与数据一致', () => {
    expect(WEIGHTS.reduce((s, w) => s + w.weight, 0)).toBe(100)
    render(<StrategyRanking issueFor={() => null} />)
    for (const tier of ['base', 'A', 'B', 'C', 'D'] as const) {
      const block = screen.getByTestId(`lab-ranking-tier-${tier}`)
      expect(within(block).getAllByRole('listitem')).toHaveLength(RANKING.filter(r => r.tier === tier).length)
    }
  })

  it('字母只看回测：每行手写的档位都等于按复算读数算出的字母（hardD 优先）；每行都有关键数字和出处', () => {
    for (const r of RANKING) {
      expect(r.tier, r.id).toBe(letterOf(r))
      if (r.hardD) expect(r.tier, r.id).toBe('D')
      expect(r.numbers.length).toBeGreaterThan(10)
      expect(r.source.length).toBeGreaterThan(0)
    }
    expect(new Set(RANKING.map(r => r.id)).size).toBe(RANKING.length)
  })

  it('写明基准、同一赌注、示例组合与不是个人建议', () => {
    render(<StrategyRanking issueFor={() => null} />)
    expect(screen.getByTestId('lab-ranking-row-benchmark').textContent).toContain('L-106')
    expect(screen.getByTestId('lab-ranking-bets').textContent).toContain('只保留一层')
    expect(within(screen.getByTestId('lab-ranking-plan')).getAllByRole('row').length).toBeGreaterThan(3)
    expect(screen.getByTestId('lab-ranking').textContent).toContain('不构成个人投资建议')
    expect(screen.getByTestId('lab-ranking-profile').textContent).toContain('年化最多少 1 个百分点')
    expect(screen.getByTestId('lab-ranking-plan-source').textContent).toContain('L-113')
  })

  it('示例组合的股票占比按年化护栏选：L-113 里年化最多比满仓少 1 个百分点的最低一档', () => {
    const grid = Object.entries(sizing.grid.bond).map(([k, v]) => ({ share: Number(k), annual: v.full.annual, mdd: v.full.mdd }))
    const full = grid.find(g => g.share === 1)!
    // 第一条：年化多出的（百分点）大于回撤加深的（百分点，变浅为负）；第二条：年化最多少 1 个百分点
    const ok = grid.filter(g => {
      const dCagr = (g.annual - full.annual) * 100
      const dDd = (Math.abs(g.mdd) - Math.abs(full.mdd)) * 100
      return dCagr >= -1 && dCagr > dDd
    })
    const lowest = ok.reduce((a, b) => (b.share < a.share ? b : a))
    expect(lowest.share).toBe(0.75)
    // 75% 只比护栏高 0.004 个百分点，示例取高一档 80% 留余量，它也必须过线
    const pick = grid.find(g => g.share === 0.8)!
    expect(ok.some(g => g.share === 0.8)).toBe(true)
    const text = [...PLAN.principles, PLAN.source, ...PLAN.risks].join('\n')
    for (const g of [lowest, pick]) {
      expect(text).toContain(`${(g.annual * 100).toFixed(2)}%`)
      expect(text).toContain(`−${Math.abs(g.mdd * 100).toFixed(1)}%`)
    }
    expect(text).toContain(`${(full.annual * 100).toFixed(2)}%`)
    expect(text).toContain(`−${Math.abs(full.mdd * 100).toFixed(1)}%`)
    // 股票各行合计约 80%，港股仍用高股息替代
    expect(PLAN.rows.find(r => r.part === '港股')?.how).toContain('L-098')
  })

  it('按新目标分档：每行都有一句话理由；引用复算的行写出 Δ年化 / Δ回撤；分档守规则', () => {
    expect(RANKING_AS_OF).toBe('2026-12-22')
    for (const r of RANKING) {
      expect(r.objective.length, r.id).toBeGreaterThan(15)
      if (!r.objRef) continue
      const c = findCandidate(r.objRef.study, r.objRef.key)
      expect(r.objective, r.id).toContain(pp(c.dR))
      expect(r.objective, r.id).toContain(pp(c.dD))
      // 不过线（含被护栏挡）的只能在 D；A、B 档必须过线
      if (c.status !== 'pass') expect(r.tier, r.id).toBe('D')
      if (r.tier === 'A' || r.tier === 'B') expect(c.status, r.id).toBe('pass')
    }
    const tier = (id: string) => RANKING.find(r => r.id === id)!.tier
    expect(RANKING.filter(r => r.tier === 'A').map(gradeLabel)).toEqual(['A', 'A−', 'A−', 'A−', 'A−', 'A−', 'A−'])
    expect(RANKING.filter(r => r.tier === 'A' && !hasMinus(r)).map(r => r.id)).toEqual(['l098'])
    expect([tier('cap80'), tier('v22'), tier('l004'), tier('l092'), tier('spread')]).toEqual(['D', 'B', 'C', 'D', 'D'])
    expect(gradeLabel(RANKING.find(r => r.id === 'v22')!)).toBe('B−')
    expect(RANKING.filter(r => r.prevTier16).map(r => `${r.id}:${r.prevTier16}→${gradeLabel(r)}`)).toEqual([
      'l093:B→A−', 'l078:B→A−', 'l004:B→C', 'sellmay:B→A−', 'l117:C→B−', 'l141:C→A−', 'l039:C→D', 'cny:C→A−',
    ])
    expect(RANKING.filter(r => r.prevGrade22).map(r => `${r.id}:${r.prevGrade22}→${gradeLabel(r)}`)).toEqual(['l117:A−→B−', 'l039:A−→D'])
    expect(REVIEW_NOTES.some(n => n.includes('L-142'))).toBe(true)
  })

  it('页面写出分档规则、按新目标一列与调档说明', () => {
    render(<StrategyRanking issueFor={() => null} />)
    expect(screen.getByTestId('lab-ranking-rule').textContent).toBe(TIER_RULE)
    expect(TIER_RULE).toContain('年化最多少 1 个百分点')
    expect(screen.getByTestId('lab-ranking-obj-cap80').textContent).toContain('由 A 档调到 D 档')
    expect(screen.getByTestId('lab-ranking-obj-l141').textContent).toContain('由 C 档调到 A− 档')
    expect(screen.getByTestId('lab-ranking-answer').textContent).toContain('港股高股息为 A，可转债双低和五月卖出半仓因风险检验或后续反证为 A−')
    expect(screen.getByTestId('lab-ranking-obj-l039').textContent).toContain('由 A− 档调到 D 档')
    // 带减号的写出缺什么；直接进 D 的写出原因
    expect(screen.getByTestId('lab-ranking-grade-l078').textContent).toBe('A−')
    expect(screen.getByTestId('lab-ranking-gap-l078').textContent).toContain('证据不足')
    expect(screen.queryByTestId('lab-ranking-gap-l098')).toBeNull()
    expect(screen.getByTestId('lab-ranking-hardd-l092').textContent).toContain('直接进 D')
  })
})
