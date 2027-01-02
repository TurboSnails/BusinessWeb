import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import usRaw from '../../../docs/research/multi-factor-combo-2026-12-16/results.json'
import cnRaw from '../../../docs/research/multi-factor-combo-cn-2026-12-16/results.json'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'
import { CN_COMBO, MultiFactorComboCnStudy, MultiFactorComboUsStudy, US_COMBO, gain, pct, rowOf } from './MultiFactorComboStudy'

const p2 = (v: number): string => pct(Math.round(v * 10000) / 100)

describe('研究中 · L-146 / L-147 三维组合', () => {
  it('执行对照与原方案分列，延后卖出并补漂移成本后两个候选仍不过线', () => {
    render(<MultiFactorComboCnStudy />)
    const table = screen.getByTestId('cn-execution')
    expect(table.textContent).toContain('10.15%')
    expect(table.textContent).toContain('−30.58%')
    expect(within(table).getAllByText('不过线')).toHaveLength(2)
  })

  it('导出的数字与 results.json 一致；两个候选都「不比现行好」，beatsCurrent 为假', () => {
    for (const [d, raw] of [[US_COMBO, usRaw], [CN_COMBO, cnRaw]] as const) {
      for (const r of d.main) {
        const src = (raw.main as Record<string, { cagr: number; mdd: number }>)[r.key]
        expect(r.cagr, r.key).toBeCloseTo(src.cagr * 100, 2)
        expect(r.mdd, r.key).toBeCloseTo(src.mdd * 100, 2)
      }
      expect(d.beatsCurrent).toBe(false)
      for (const c of ['C1', 'C2'] as const) {
        expect(d.gates[c].find(g => g.id === 'O1')!.pass).toBe(true)
        expect(d.gates[c].find(g => g.id === 'O3')!.pass).toBe(false)
        expect(raw.gates[c].verdict).toBe('不比现行好 / 不稳')
      }
    }
    // 闲钱放什么几乎无所谓（A 股三种写法平均年化相差不到 0.1 个百分点）
    const ne = CN_COMBO.marginal.filter(m => m.dim.startsWith('③')).map(m => m.cagr)
    expect(Math.max(...ne) - Math.min(...ne)).toBeLessThan(0.1)
  })

  it('美股卡：结论、门槛、三维贡献、2010 年起与危机段都写出来', () => {
    render(<MultiFactorComboUsStudy />)
    const card = screen.getByTestId('lab-multi-factor-combo-us')
    expect(card.textContent).toContain('超预算 · 用户要求')
    expect(card.textContent).toContain('未做独立复算')
    const answer = screen.getByTestId('lab-multi-factor-combo-us-answer').textContent ?? ''
    expect(answer).toContain('对持有基准均过线，对现行 R2 均未过线')
    expect(answer).toContain('Ken French 美国大盘含息')
    for (const k of ['C1', 'C2', 'R2', 'H']) {
      expect(answer).toContain(p2((usRaw.main as Record<string, { cagr: number }>)[k].cagr))
    }
    for (const kind of ['main', 'later']) {
      expect(within(screen.getByTestId(`lab-multi-factor-combo-us-${kind}`)).getByRole('rowheader', {
        name: '持有 Ken French 美国大盘含息',
      })).toBeTruthy()
    }
    expect(within(screen.getByTestId('lab-multi-factor-combo-us-gates')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-multi-factor-combo-us-marginal')).getAllByRole('row')).toHaveLength(US_COMBO.marginal.length + 1)
    expect(US_COMBO.grid.cells).toBe(30)
    expect(screen.getByTestId('lab-multi-factor-combo-us-notes').textContent).toContain(`+${gain(US_COMBO, 'V', 'VR').toFixed(2)}`)
    expect(within(card).getByRole('heading', { name: /C1、C2 的年化均低于持有基准/ })).toBeTruthy()
    const later = US_COMBO.later.rows
    const h = later.find(r => r.key === 'H')!
    for (const key of ['C1', 'C2']) expect(later.find(r => r.key === key)!.cagr).toBeLessThan(h.cagr)
    expect(within(screen.getByTestId('lab-multi-factor-combo-us-crisis')).getAllByRole('row')).toHaveLength(US_COMBO.crisis.rows.length + 1)
  })

  it('A 股卡：结论、门槛、信号与红利低波打架、可转债段', () => {
    render(<MultiFactorComboCnStudy />)
    const answer = screen.getByTestId('lab-multi-factor-combo-cn-answer').textContent ?? ''
    expect(answer).toContain('对持有沪深 300 全收益均过线，对规则④的沪深 300 单指数代理均未过线')
    expect(answer).toContain('实际规则④使用四只宽基')
    expect(screen.getByTestId('lab-multi-factor-combo-cn').textContent).toContain('未做独立复算')
    for (const k of ['C1', 'C2', 'R4', 'H']) expect(answer).toContain(pct(rowOf(CN_COMBO, k).cagr))
    expect(within(screen.getByTestId('lab-multi-factor-combo-cn-gates')).getAllByRole('row')).toHaveLength(8)
    const clash = screen.getByTestId('lab-multi-factor-combo-cn-clash').textContent ?? ''
    const cur14 = CN_COMBO.later.rows.find(r => r.key === 'R4')!
    expect(clash).toContain(pct(cur14.cagr))
    expect(within(screen.getByTestId('lab-multi-factor-combo-cn-cbond')).getAllByRole('row').length).toBeGreaterThan(4)
  })

  it('两张卡登记在研究中（美股在「仓位与分散」，A 股在「A 股 / 港股」），并有汇总条目', () => {
    const us = LAB_STUDIES.find(x => x.id === 'lab-multi-factor-combo-us')!
    const cn = LAB_STUDIES.find(x => x.id === 'lab-multi-factor-combo-cn')!
    expect([us.tab, cn.tab]).toEqual(['vol', 'cn'])
    for (const s of [us, cn]) expect(s.status).toBe('fail')
    expect(us.summary).toContain(pct(rowOf(US_COMBO, 'C1').cagr))
    expect(us.summary).toContain('2010 年起 C1、C2 的年化均低于持有基准')
    expect(cn.summary).toContain(pct(rowOf(CN_COMBO, 'C2').cagr))
    for (const [id, study, current] of [['L-146', us, '现行 R2'], ['L-147', cn, '规则④的沪深 300 单指数代理']] as const) {
      const e = STRATEGY_SUMMARY.find(x => x.id === id)!
      expect(e.link?.hash).toBe(id === 'L-146' ? 'lab-multi-factor-combo-us' : 'lab-multi-factor-combo-cn')
      for (const text of [study.summary, e.why]) {
        expect(text).toContain(current)
        expect(text).toContain('均过线')
        expect(text).toContain('均未过线')
        expect(text).toContain('未做独立复算')
      }
    }
  })
})
