import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import data from './data/execution-audit-cn.json'
import ExecutionAuditCnStudy from './ExecutionAuditCnStudy'

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const scen = (k: string, w: string, sc: 'S0' | 'S1' | 'S2') => data.rules.find(r => r.key === k)!.rows.find(r => r.window === w)!.scen[sc]

describe('规则可信度 · L-108 A 股前推规则实盘可执行性审计', () => {
  it('审计、0 次试验、不改原结论；一句话结论引用原回测与现实的年化', () => {
    render(<ExecutionAuditCnStudy />)
    const card = screen.getByTestId('lab-execution-audit-cn')
    expect(card.id).toBe('lab-execution-audit-cn')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不改任何原结论')
    expect(data.trials).toBe(0)
    const answer = screen.getByTestId('lab-execution-audit-cn-answer').textContent ?? ''
    for (const [k, w] of [['A1', 'y2023'], ['A2', 'full'], ['A3', 'full'], ['A4', 'full']] as const) {
      expect(answer).toContain(pct(scen(k, w, 'S0').ann))
      expect(answer).toContain(pct(scen(k, w, 'S1').ann))
    }
    expect(answer).toContain(pct(scen('A2', 'full', 'S2').ann))
  })

  it('已知审计结果：第二实现一致；折扣都在 0.7 个百分点以内；S1 唯一方向改变是 A1b 2023 年起且往有利方向', () => {
    expect(data.replication.mismatches).toBe(0)
    expect(data.replication.maxDiff).toBeLessThan(1e-6)
    for (const r of data.rules) expect(Math.abs(r.discount)).toBeLessThan(0.7)
    const s1 = data.flips.filter(f => f.scenario === 'S1')
    expect(s1).toHaveLength(1)
    expect(s1[0]).toMatchObject({ rule: 'A1b', window: 'y2023' })
    expect(scen('A1b', 'y2023', 'S0').dAnn).toBeLessThan(0)
    expect(scen('A1b', 'y2023', 'S1').dAnn).toBeGreaterThan(0)
    expect(data.flips.filter(f => f.scenario === 'S2')).toHaveLength(0)
    // 转债双低现实成本低于原假设；跌停潮半仓相对持有的年化差几乎不变
    expect(scen('A2', 'full', 'S1').ann).toBeGreaterThan(scen('A2', 'full', 'S0').ann)
    expect(Math.abs(scen('A3', 'full', 'S1').dAnn - scen('A3', 'full', 'S0').dAnn)).toBeLessThan(0.1)
    expect(data.t1SameDay).toBe(0)
  })

  it('表格行数与数据一致，方向改变的那一行有标签', () => {
    render(<ExecutionAuditCnStudy />)
    expect(within(screen.getByTestId('lab-execution-audit-cn-summary')).getAllByRole('row')).toHaveLength(data.rules.length + 1)
    expect(within(screen.getByTestId('lab-execution-audit-cn-decomp')).getAllByRole('row')).toHaveLength(data.decomp.length + 1)
    for (const r of data.rules) {
      expect(within(screen.getByTestId(`lab-execution-audit-cn-rule-${r.key}`)).getAllByRole('row')).toHaveLength(r.rows.length * 3 + 1)
    }
    expect(screen.getByTestId('lab-execution-audit-cn-rule-A1b').textContent).toContain('摩擦后方向改变（变好）')
    expect(screen.getByTestId('lab-execution-audit-cn-rule-A3').textContent).not.toContain('方向改变')
  })
})
