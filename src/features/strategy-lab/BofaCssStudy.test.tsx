import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/bofa-css.json'
import BofaCssStudy from './BofaCssStudy'

describe('研究中 · L-119 美银临界压力信号复刻', () => {
  it('结论：底部说法不超基准率，探索，不进综合策略', () => {
    render(<MemoryRouter><BofaCssStudy /></MemoryRouter>)
    const card = screen.getByTestId('lab-bofa-css')
    expect(card.id).toBe('lab-bofa-css')
    expect(card.textContent).toContain(data.prereg)
    expect(card.textContent).toContain('不进综合策略')

    const [drawdown, nearLow] = data.baseRate
    expect(nearLow.observed).toBe(15)
    expect(nearLow.of).toBe(16)
    expect(nearLow.p).toBeGreaterThan(0.1)
    expect(drawdown.p).toBeLessThan(0.01)
    const answer = screen.getByTestId('lab-bofa-css-answer').textContent ?? ''
    expect(answer).toContain('没有超过基准率')
    expect(answer).toContain(nearLow.random.toFixed(1))
    expect(answer).toContain(nearLow.p.toFixed(2))
  })

  it('复刻：23 个分项、门槛 40%、对上 31 次里的 17 次', () => {
    render(<MemoryRouter><BofaCssStudy /></MemoryRouter>)
    expect(data.replication.components).toBe(23)
    expect(data.replication.theta).toBe(40)
    expect(data.replication.dates).toHaveLength(31)
    expect(data.replication.dates.filter(d => d.matched)).toHaveLength(data.replication.hits)
    const match = screen.getByTestId('lab-bofa-css-match').textContent ?? ''
    expect(match).toContain('31 次里的 17 次')
  })

  it('基准率、触发后收益、两种策略与当下读数的表格行数来自数据', () => {
    render(<MemoryRouter><BofaCssStudy /></MemoryRouter>)
    expect(within(screen.getByTestId('lab-bofa-css-base')).getAllByRole('row')).toHaveLength(3)
    expect(within(screen.getByTestId('lab-bofa-css-events')).getAllByRole('row')).toHaveLength(data.events.length + 1)
    expect(data.events).toHaveLength(7)
    expect(within(screen.getByTestId('lab-bofa-css-contrarian')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-bofa-css-riskoff')).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByTestId('lab-bofa-css-recent')).getAllByRole('row')).toHaveLength(data.recent.length + 1)

    // 冻结规则不过：1990 年代复刻 63 日不高于平时
    const r90 = data.events.find(e => e.signal === '复刻' && e.period === '1990–1999')!
    expect(r90.h['63'].mean).toBeLessThan(r90.h['63'].base)
    // 全期逆向买入不胜同平均仓位（夏普）
    const full = data.strategies.contrarian.find(s => s.signal === '复刻' && s.period === '1990–2026')!
    expect(full.strategy.sharpe).toBeLessThanOrEqual(full.const.sharpe)
  })

  it('当下：38%，差一点到 40% 门槛，未触发', () => {
    render(<MemoryRouter><BofaCssStudy /></MemoryRouter>)
    expect(data.current.share).toBe(38)
    expect(data.current.share).toBeLessThan(data.replication.theta)
    const cur = screen.getByTestId('lab-bofa-css-current').textContent ?? ''
    expect(cur).toContain('38%')
    expect(cur).toContain('VIX')
    expect(cur).toContain(data.current.date)
  })

  it('L-120 加到 1.3 倍：全期回撤更深、夏普不胜一直持有', () => {
    render(<MemoryRouter><BofaCssStudy /></MemoryRouter>)
    const full = data.leverage.find(s => s.signal === '复刻' && s.period === '1990–2026')!
    expect(full.strategy.mdd).toBeLessThan(full.hold.mdd - 3)
    expect(full.strategy.sharpe).toBeLessThan(full.hold.sharpe)
    const table = screen.getByTestId('lab-bofa-css-leverage')
    expect(within(table).getAllByRole('row')).toHaveLength(data.leverage.length + 1)
    expect(screen.getByTestId('lab-bofa-css').textContent).toContain(data.levPrereg)
  })

  it('每日读数链到宏观温度 · 美股市场的卡片', () => {
    render(<MemoryRouter><BofaCssStudy /></MemoryRouter>)
    expect(screen.getByRole('link', { name: '宏观温度 · 美股市场' }).getAttribute('href')).toBe('/monitor?tab=us-market')
  })
})
