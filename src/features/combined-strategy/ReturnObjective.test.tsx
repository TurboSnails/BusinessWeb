import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import NowPanel from './NowPanel'
import ReturnObjectivePanel from './ReturnObjectivePanel'
import { combinedStrategyFixture } from './fixture'
import { NO_LEVERAGE_DECISION, RETURN_OBJECTIVE, holdTier, m13Share, returnObjectiveLimits, shareText } from './returnObjective'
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

describe('不借钱的决定（2026-11-29）', () => {
  it('「现在怎么做」只写不借钱与条件，不再并排显示 × 1.3 仓位与融资比例', () => {
    localStorage.removeItem('mp-equity-cap')
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    const note = screen.getByTestId('cs-now-leverage')
    expect(note.textContent).toContain('不借钱')
    expect(note.textContent).toContain('最多 1.3 倍')
    expect(screen.queryByTestId('cs-ro-now')).toBeNull()
    expect(document.body.textContent).not.toContain('需融资')
  })

  it('× 1.3 一节标明不采用、只作对照，并写明理由', () => {
    wrap(<ReturnObjectivePanel data={combinedStrategyFixture()} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('不采用')
    expect(screen.getByTestId('cs-return-lead').textContent).toBe(NO_LEVERAGE_DECISION)
    expect(NO_LEVERAGE_DECISION).toContain('L-060')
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

  it('A 股对照：四行摘录，红利低波字面满足但原结论不通过；数字来自研究结果', () => {
    wrap(<ReturnObjectivePanel data={combinedStrategyFixture()} />)
    const table = screen.getByTestId('cs-return-cn')
    expect(within(table).getAllByRole('row')).toHaveLength(5)
    const c1 = table.querySelector('[data-row="L053-C1"]')!
    expect(c1.textContent).toContain('12.5%')
    expect(c1.textContent).toContain('不通过')
    expect(c1.textContent).toContain('是')
    expect(table.querySelector('[data-row="L004-H00300"]')!.textContent).toContain('否（年化更低）')
    const c1Raw = (results as { cn: { L053: { rows: Array<{ ann: number }> } } }).cn.L053.rows[0].ann
    expect(RETURN_OBJECTIVE.cn!.rows[0].ann).toBeCloseTo(c1Raw / 100, 8)
    expect(screen.getByTestId('cs-return-cn-lead').textContent).toContain('没有可以采用的方案')
  })
})
