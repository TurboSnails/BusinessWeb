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
  it('执行对照与原预注册结果分列，延后卖出并补漂移成本后两个候选仍不过线', () => {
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
    expect(card.textContent).toContain('不改仓位规则')
    const answer = screen.getByTestId('lab-multi-factor-combo-us-answer').textContent ?? ''
    for (const k of ['C1', 'C2', 'R2', 'H']) {
      expect(answer).toContain(p2((usRaw.main as Record<string, { cagr: number }>)[k].cagr))
    }
    expect(within(screen.getByTestId('lab-multi-factor-combo-us-gates')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-multi-factor-combo-us-marginal')).getAllByRole('row')).toHaveLength(US_COMBO.marginal.length + 1)
    expect(US_COMBO.grid.cells).toBe(30)
    expect(screen.getByTestId('lab-multi-factor-combo-us-notes').textContent).toContain(`+${gain(US_COMBO, 'V', 'VR').toFixed(2)}`)
    // 2010 年起全部跑不赢标普
    const later = US_COMBO.later.rows
    const h = later.find(r => r.key === 'H')!
    for (const r of later) if (r.key !== 'H') expect(r.cagr).toBeLessThan(h.cagr)
    expect(within(screen.getByTestId('lab-multi-factor-combo-us-crisis')).getAllByRole('row')).toHaveLength(US_COMBO.crisis.rows.length + 1)
  })

  it('A 股卡：结论、门槛、信号与红利低波打架、可转债段', () => {
    render(<MultiFactorComboCnStudy />)
    const answer = screen.getByTestId('lab-multi-factor-combo-cn-answer').textContent ?? ''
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
    expect(cn.summary).toContain(pct(rowOf(CN_COMBO, 'C2').cagr))
    for (const id of ['L-146', 'L-147']) {
      const e = STRATEGY_SUMMARY.find(x => x.id === id)!
      expect(e.link?.hash).toBe(id === 'L-146' ? 'lab-multi-factor-combo-us' : 'lab-multi-factor-combo-cn')
    }
  })
})
