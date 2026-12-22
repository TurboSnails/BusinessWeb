import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { OBJECTIVE, findCandidate } from '../strategy-lab/data/objective-rescore'
import { RANKING } from '../strategy-lab/data/strategy-ranking'
import ObjectivePanel from './ObjectivePanel'
import { STRATEGY_NAV } from './AnchorNav'
import { MONTHLY_GAP_PP } from './decision'

afterEach(cleanup)

describe('ObjectivePanel（标准）', () => {
  it('三句话讲目标：比一直满仓持有、年化多出的大于回撤加深的、年化最多少 1 个百分点、不设回撤上限但报 2008', () => {
    render(<MemoryRouter><ObjectivePanel /></MemoryRouter>)
    const rule = screen.getByTestId('cs-objective-rule')
    expect(rule.querySelectorAll('li')).toHaveLength(3)
    const text = rule.textContent ?? ''
    expect(text).toContain('一直满仓持有')
    expect(text).toContain('年化多出的百分点，要大于最大回撤加深的百分点')
    expect(text).toContain(`年化最多少 ${OBJECTIVE.guardrailPp} 个百分点`)
    expect(text).toContain('回撤不设上限')
    expect(text).toContain('2008')
  })

  it('现行规则压在护栏上：按日 −0.8、按月约 −1.2；别再叠降仓（80% 上限少 1.9）；数字读复算数据', () => {
    const v22 = findCandidate('L-007', 'v22')
    const cap80 = findCandidate('SPEC-CAP80', 'cap80')
    expect(v22.dR).toBe(-0.8)
    // 按月口径的数字抄自综合排名 v22 一行，逐字核对
    expect(RANKING.find(r => r.id === 'v22')?.objective).toContain(`按月口径的研究里约少 ${MONTHLY_GAP_PP}`)
    render(<MemoryRouter><ObjectivePanel /></MemoryRouter>)
    const guard = screen.getByTestId('cs-objective-guard').textContent ?? ''
    expect(guard).toContain('现行规则刚好压在护栏线上')
    expect(guard).toContain(`按日算年化少 ${Math.abs(v22.dR).toFixed(1)} 个百分点（扣成本从头重测是 0.9），按月算约少 ${MONTHLY_GAP_PP}`)
    expect(guard).toContain('别再给它叠任何会少赚的降仓手段')
    expect(guard).toContain(`年化会少 ${Math.abs(cap80.dR).toFixed(1)}`)
    expect(screen.getByTestId('cs-objective-source').textContent).toContain(OBJECTIVE.ledger)
  })

  it('页内导航第二项是「标准」，仍用旧锚点 #cs-objective', () => {
    expect(STRATEGY_NAV.slice(0, 2).map(x => x.id)).toEqual(['cs-now', 'cs-objective'])
    expect(STRATEGY_NAV[1].label).toBe('标准')
  })
})
