import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import real from '../../../public/data/combined-strategy.json'
import { findCandidate } from '../strategy-lab/data/objective-rescore'
import ObjectivePanel from './ObjectivePanel'
import { STRATEGY_NAV } from './AnchorNav'
import { combinedStrategyFixture } from './fixture'
import type { CombinedStrategyFile } from './types'

afterEach(cleanup)

const withCaliber = (): CombinedStrategyFile => ({
  ...combinedStrategyFixture(),
  caliber: (real as unknown as CombinedStrategyFile).caliber,
})

describe('ObjectivePanel（目标）', () => {
  it('说清新目标：年化多出的大于回撤加深的、年化最多少 1 个百分点、不设回撤上限但报 2008', () => {
    render(<MemoryRouter><ObjectivePanel data={withCaliber()} /></MemoryRouter>)
    const rule = screen.getByTestId('cs-objective-rule').textContent ?? ''
    expect(rule).toContain('年化多出的百分点要大于最大回撤加深的百分点')
    expect(rule).toContain('最多比它少 1 个百分点')
    expect(rule).toContain('不设回撤上限')
    expect(rule).toContain('2008')
  })

  it('现行规则过线但压在护栏上；不设上限（100%）；最深 −33.0% 在 2020 年、2008 更浅；数字读复算数据', () => {
    const v22 = findCandidate('L-007', 'v22')
    expect([v22.cagr, v22.mdd, v22.hold.cagr, v22.hold.mdd]).toEqual([10.3, -33.0, 11.1, -55.3])
    render(<MemoryRouter><ObjectivePanel data={withCaliber()} /></MemoryRouter>)
    const facts = screen.getByTestId('cs-objective-facts').textContent ?? ''
    expect(facts).toContain('年化 10.3%、最深 −33.0%，一直持有标普 11.1% / −55.3%')
    expect(facts).toContain('年化少 0.8 个百分点、回撤浅 22.3 个百分点，过线')
    expect(facts).toContain('只差 0.2')
    expect(facts).toContain('不设上限（100%）')
    expect(facts).not.toMatch(/上限 ?70%|25% ?回撤/)
    const worst = screen.getByTestId('cs-objective-worst').textContent ?? ''
    expect(worst).toContain('最深一次是 −33.0%（2020 年 2 月至 3 月）')
    expect(worst).toContain('2008 年那次本规则跌得比这浅')
    expect(screen.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([
      '/invest/strategy-lab?tab=summary', '/invest/strategy-lab?tab=rank', '/invest/verified',
    ])
  })

  it('页内导航在「现在怎么做」后面加了「目标」', () => {
    expect(STRATEGY_NAV.slice(0, 2).map(x => x.id)).toEqual(['cs-now', 'cs-objective'])
  })
})
