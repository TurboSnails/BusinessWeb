import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import NowPanel from './NowPanel'
import ReturnObjectiveNow, { holdTier } from './ReturnObjectiveNow'
import ReturnObjectivePanel from './ReturnObjectivePanel'
import { combinedStrategyFixture, combinedStrategyNoCellFixture } from './fixture'
import { RETURN_OBJECTIVE, m13Share, returnObjectiveLimits, shareText } from './returnObjective'
import results from '../../../docs/research/return-objective-2026-11-28/results.json'

afterEach(cleanup)

const wrap = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('按收益目标：映射与格式', () => {
  it('五档 × 1.3、上限 130%', () => {
    expect(m13Share('offense')).toBeCloseTo(1.3, 9)
    expect(m13Share('lean-offense')).toBeCloseTo(1.105, 9)
    expect(m13Share('neutral')).toBeCloseTo(0.91, 9)
    expect(m13Share('lean-defense')).toBeCloseTo(0.65, 9)
    expect(m13Share('defense')).toBeCloseTo(0.39, 9)
    expect(m13Share(null)).toBeNull()
    expect(shareText(1.105)).toBe('110.5%')
    expect(shareText(0.9099999999999999)).toBe('91%')
    expect(shareText(0.105)).toBe('10.5%')
  })

  it('读数与月底官方档不同时，按官方档持有', () => {
    const base = combinedStrategyFixture().current
    expect(holdTier(base)).toEqual({ tier: 'lean-offense', pending: null })
    expect(holdTier({ ...base, macroTier: 'neutral' })).toEqual({ tier: 'lean-offense', pending: 'neutral' })
  })

  it('限制条目：白话、不出现字段名，数字与研究结果一致', () => {
    const items = returnObjectiveLimits()
    const text = items.join('\n')
    expect(text).not.toMatch(/[A-Za-z_]{4,}/)
    expect(text).toContain('高约 0.55 个百分点')
    expect(text).toContain('反而低 0.44 个百分点')
    expect(text).toContain('统计上不显著')
    expect(text).toContain('全部来自 2000 年以后')
    expect(text).toContain('约减半')
    expect(text).toContain('基本消失')
    expect(text).toContain('2020 年')
    expect(text).toContain('保证金账户')
    expect(text).toContain('无风险利率 + 1.5%')
    expect(text).toContain('不是独立检验')
    expect(text).toContain('A 股不加杠杆')
    const gross = results.us.monthly.gross
    expect(RETURN_OBJECTIVE.facts.excessFull).toBeCloseTo(gross.M13.periods.full.cagr - gross.buyhold.periods.full.cagr, 9)
  })
})

describe('ReturnObjectiveNow', () => {
  it('偏进攻：按收益目标 110.5%，提示融资 10.5%；现行 v2.2 85% 并排', () => {
    wrap(<ReturnObjectiveNow data={combinedStrategyFixture()} cap={100} />)
    const m13 = screen.getByTestId('cs-ro-now-m13')
    expect(m13.textContent).toContain('按收益目标（美股 × 1.3）')
    expect(m13.textContent).toContain('110.5%')
    expect(screen.getByTestId('cs-ro-now-leverage').textContent).toContain('超过 100% 的 10.5% 需融资')
    expect(screen.getByTestId('cs-ro-now-v22').textContent).toContain('85%')
    expect(screen.getByTestId('cs-ro-now').textContent).toContain('上限 100% × 110.5% ≈ 111%（超过 100% 的部分需融资）')
  })

  it('中性档不需要融资；上限 80% 时换算约 73%', () => {
    const data = combinedStrategyFixture()
    wrap(<ReturnObjectiveNow data={{ ...data, current: { ...data.current, macroTier: 'neutral', official: { month: '2026-10', tier: 'neutral', previousTier: 'neutral' } } }} cap={80} />)
    expect(screen.getByTestId('cs-ro-now-m13').textContent).toContain('91%')
    expect(screen.queryByTestId('cs-ro-now-leverage')).toBeNull()
    expect(screen.getByTestId('cs-ro-now').textContent).toContain('≈ 73%（不需要融资）')
  })

  it('没有档位时不显示', () => {
    wrap(<ReturnObjectiveNow data={combinedStrategyNoCellFixture()} cap={80} />)
    expect(screen.queryByTestId('cs-ro-now')).toBeNull()
  })

  it('出现在「现在怎么做」里', () => {
    localStorage.removeItem('mp-equity-cap')
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    expect(screen.getByTestId('cs-ro-now')).toBeTruthy()
  })
})

describe('ReturnObjectivePanel', () => {
  it('映射表高亮本月档位；回测对照三行，M13 一行来自导出数据', () => {
    wrap(<ReturnObjectivePanel data={combinedStrategyFixture()} />)
    const current = screen.getByTestId('cs-return-map-current')
    expect(current.getAttribute('data-tier')).toBe('lean-offense')
    expect(current.textContent).toContain('110.5%')
    expect(current.textContent).toContain('融资 10.5%')
    const table = screen.getByTestId('cs-return-table')
    const rows = table.querySelectorAll('tbody tr')
    expect([...rows].map(r => r.getAttribute('data-row'))).toEqual(['M13', 'v22', 'buyhold'])
    const m13 = within(rows[0] as HTMLElement)
    expect(m13.getByText('11.6%')).toBeTruthy()
    expect(m13.getAllByText('−25.9%')).toHaveLength(2)
    expect(m13.getByText('0.70')).toBeTruthy()
    expect(rows[1].textContent).toContain('10.1%')
    expect(rows[2].textContent).toContain('−48.9%')
    expect(screen.getByTestId('cs-return-limits').querySelectorAll('li')).toHaveLength(7)
  })
})
