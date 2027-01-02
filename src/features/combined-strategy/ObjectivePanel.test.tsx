import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { OBJECTIVE, findCandidate } from '../strategy-lab/data/objective-rescore'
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
    expect(text).toContain('一直拿着')
    expect(text).toContain('每年多赚的，要比最惨时多跌的更多')
    expect(text).toContain(`每年最多少赚 ${OBJECTIVE.guardrailPp} 个百分点`)
    expect(text).toContain('跌多深不设上限')
    expect(text).toContain('2008')
  })

  it('按日重测扣成本只计一次，月度原研究单列，80% 上限与 v2.2 同口径', () => {
    const v22 = findCandidate('L-007', 'v22')
    const cap80 = findCandidate('SPEC-CAP80', 'cap80')
    expect(v22.before?.dR).toBe(-0.8)
    expect(v22.dR).toBe(-0.9)
    expect(cap80.dR).toBe(-1.94)
    render(<MemoryRouter><ObjectivePanel /></MemoryRouter>)
    const guard = screen.getByTestId('cs-objective-guard').textContent ?? ''
    expect(guard).toContain('扣成本后每年少赚 0.90 个百分点，距上限仅 0.10 个百分点')
    expect(guard).toContain(`原月度研究约少 ${MONTHLY_GAP_PP} 个百分点`)
    expect(guard).toContain('日频重测每年少赚 1.94 个百分点')
    expect(screen.getByTestId('cs-objective-source').textContent).toContain(OBJECTIVE.ledger)
    expect(screen.getByTestId('cs-objective-source').textContent).toContain('L-157')
  })

  it('页内导航第二项是「怎么算好规则」，仍用旧锚点 #cs-objective', () => {
    expect(STRATEGY_NAV.slice(0, 2).map(x => x.id)).toEqual(['cs-now', 'cs-objective'])
    expect(STRATEGY_NAV[1].label).toBe('怎么算好规则')
  })
})
