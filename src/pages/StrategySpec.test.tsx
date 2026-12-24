import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { currentSpec } from '../features/strategy-spec'
import StrategySpec, { SPEC_PLAIN_ROWS } from './StrategySpec'

describe('综合策略说明书顶部的大白话', () => {
  it('先说做法，再给三行历史结果', () => {
    render(<MemoryRouter><StrategySpec /></MemoryRouter>)
    const card = screen.getByTestId('spec-plain')
    expect(card.textContent).toContain('少赚一点，换少跌很多')
    expect(within(card).getByRole('link', { name: '综合策略' }).getAttribute('href')).toBe('/invest/strategy')
  })

  it('卡片数字与现行版概要一致', () => {
    const overview = JSON.stringify(currentSpec().sections.find(s => s.id === 'overview'))
    const line = overview.slice(overview.indexOf('历史表现'))
    expect(line).toContain('年化 10.3%')
    expect(line).toContain('最大回撤 −33.0%')
    expect(line).toContain('同期全程持有标普年化 11.1%')
    expect(line).toContain('最大回撤 −55.3%')
    const words = SPEC_PLAIN_ROWS.map(r => r.word).join()
    for (const n of ['10.3%', '11.1%', '33%', '55%']) expect(words).toContain(n)
  })
})
