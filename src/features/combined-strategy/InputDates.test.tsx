import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { combinedStrategyFixture } from './fixture'
import InputDates from './InputDates'

afterEach(cleanup)

function wrap(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('InputDates', () => {
  it('取计分项里最旧的一项并逐项列出', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '标普收盘', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', scored: true, status: null },
      { group: '市场冷热', label: '家庭股票占比', observedOn: '2026-06-30', dateText: '2026 年 6 月 30 日', frequency: 'quarterly', frequencyText: '季频', scored: true, status: 'fresh' },
      { group: '市场雷达综合档（诊断）', label: '行业宽度', observedOn: '2026-09-30', dateText: '2026 年 9 月 30 日', frequency: 'monthly', frequencyText: '月频', scored: false, status: 'stale' },
    ]
    data.current.inputsAsOf = { date: '2026-06-30', labels: ['家庭股票占比'] }
    wrap(<InputDates current={data.current} />)
    expect(screen.getByTestId('cs-inputs-asof').textContent).toBe('2026 年 6 月 30 日：计分项里最旧的是「家庭股票占比」')
    const box = screen.getByTestId('cs-dates')
    expect(box.textContent).toContain('家庭股票占比：2026 年 6 月 30 日（季频）')
    expect(box.textContent).toContain('市场雷达综合档（诊断）（不进入本页结论）')
    expect(box.textContent).toContain('行业宽度：2026 年 9 月 30 日（月频，读数较旧）')
    expect(screen.queryByTestId('cs-inputs-overdue')).toBeNull()
  })

  it('计分项超过最长沿用期：逐项写「已过期仍沿用」，摘要标项数并链到 L-118', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '标普收盘', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', scored: true, status: null },
      {
        group: '市场冷热', label: '家庭股票占比', observedOn: '2026-04-01', dateText: '2026 年 4 月 1 日',
        frequency: 'quarterly', frequencyText: '季频', scored: true, status: 'stale', ageDays: 220,
      },
      {
        group: '市场雷达综合档（诊断）', label: '行业宽度（10 个月均线）', observedOn: '2026-07-01',
        dateText: '2026 年 7 月 1 日', frequency: 'monthly', frequencyText: '月频', scored: false,
        status: 'stale', ageDays: 130,
      },
    ]
    data.current.inputsAsOf = { date: '2026-04-01', labels: ['家庭股票占比'] }
    wrap(<InputDates current={data.current} />)
    expect(screen.getByTestId('cs-inputs-overdue').textContent).toContain('其中 1 项已超过最长沿用期，仍沿用旧值')
    expect(within(screen.getByTestId('cs-inputs-overdue')).getByRole('link', { name: 'L-118' }).getAttribute('href'))
      .toBe('/invest/strategy-lab?tab=late#lab-stale-scoring')
    expect(screen.getByTestId('cs-stale-carry-家庭股票占比').textContent)
      .toContain('已过期仍沿用 220 天（最长沿用 200 天）')
    expect(screen.getByTestId('cs-stale-carry-行业宽度（10 个月均线）').textContent)
      .toContain('已过期仍沿用 130 天（最长沿用 100 天）')
  })

  it('混合分组只给外圈项标不进入结论，不误标整组宏观攻守', () => {
    const data = combinedStrategyFixture()
    data.current.inputs = [
      { group: '宏观攻守', label: '宏观月度', observedOn: '2026-10-31', dateText: '2026 年 10 月', frequency: 'monthly', frequencyText: '月频', scored: true, status: null },
      { group: '宏观攻守', label: '外圈市场数据', observedOn: '2026-11-27', dateText: '11 月 27 日', frequency: 'daily', frequencyText: '日频', scored: false, status: null },
    ]
    data.current.inputsAsOf = { date: '2026-10-31', labels: ['宏观月度'] }
    wrap(<InputDates current={data.current} />)
    const box = screen.getByTestId('cs-dates')
    expect(box.querySelector('.cs-inputs__title')?.textContent).toBe('宏观攻守')
    expect(box.textContent).toContain('外圈市场数据：11 月 27 日（日频，不进入本页结论）')
  })
})
