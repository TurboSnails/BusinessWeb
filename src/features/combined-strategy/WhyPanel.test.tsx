import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import WhyPanel from './WhyPanel'
import { combinedStrategyFixture } from './fixture'

afterEach(cleanup)

describe('WhyPanel', () => {
  it('四条道理：标题、理论、证据', () => {
    render(<WhyPanel data={combinedStrategyFixture()} />)
    expect(screen.getByTestId('cs-why-lead').textContent).toContain('1973 年以来的数据')
    expect(screen.getByTestId('cs-why-仓位跟着宏观周期走').textContent).toContain('最大回撤')
    expect(screen.getByTestId('cs-why-贵不是减仓的理由').textContent).toContain('仍涨')
    expect(screen.getByTestId('cs-why-贵加上宏观转差才危险').textContent).toContain('防守侧')
    expect(screen.getByTestId('cs-why-按月操作，不追日线').textContent).toContain('换档')
  })

  it('回撤主口径表：按日净值为主，其他口径标明为对照（TODO 5.7）', () => {
    const data = combinedStrategyFixture()
    data.caliber = {
      label: '次月第 3 个交易日收盘成交、按日净值',
      signals: '1973-01 至 2026-08',
      source: 'docs/research/month-end-close-2026-11-25（L-014，2026-11-25 预注册）',
      rows: [
        { id: 'strategy', label: '本策略（宏观攻守 v2.2）', cagr: 0.1027, sharpe: 0.588, vol: 0.1, maxDd: -0.3298, maxDdMonthly: -0.2435, peak: '2020-02-19', trough: '2020-03-23', period: '2020 年 2 月至 3 月' },
        { id: 'buyhold', label: '全程持有标普', cagr: 0.1111, sharpe: 0.46, vol: 0.16, maxDd: -0.5525, maxDdMonthly: -0.52, peak: '2007-10-09', trough: '2009-03-09', period: '2007 年 10 月至 2009 年 3 月' },
      ],
    }
    render(<WhyPanel data={data} />)
    const table = screen.getByTestId('cs-caliber-table')
    expect(table.querySelector('[data-row="strategy"]')?.textContent).toContain('−33.0%')
    expect(table.querySelector('[data-row="strategy"]')?.textContent).toContain('2020 年 2 月至 3 月')
    const note = screen.getByTestId('cs-caliber-note').textContent ?? ''
    expect(note).toContain('只作对照')
    expect(note).toContain('同一成交时点按月记账 −24.3%')
    expect(note).toContain('按周记账')
    expect(note).toContain('月均价')
  })

  it('旧数据文件没有主口径时不显示主口径表', () => {
    render(<WhyPanel data={combinedStrategyFixture()} />)
    expect(screen.queryByTestId('cs-caliber')).toBeNull()
  })
})
