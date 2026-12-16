import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import MyRules from './MyRules'
import { monthTodo } from '../features/investment-plan/components/OwnerRulesCard'

afterEach(() => cleanup())

const READING = { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq: 0.85, mf: 0.15, cash: 0 } } } as const

describe('我的策略页', () => {
  it('这个月要做什么：股票比例一致就不用动，管理期货给出金额，转债写还没建仓', () => {
    const rows = monthTodo({ suggested: 85, tierLabel: '偏进攻', stocks: 87, refill: READING, capital: 100000, cashUsd: 1000 })
    expect(rows.map(r => r.rule)).toEqual(['① 美股股票比例', '② 可转债双低', '③ 管理期货 / 谷底回补', '④ A 股 ETF 择时'])
    expect(rows[3]).toMatchObject({ reading: '读取中', mine: '还没建仓' })
    expect(rows[0]).toMatchObject({ reading: '偏进攻：股票 85%', mine: '股票约 87%', todo: '不用动' })
    expect(rows[1].mine).toBe('还没建仓')
    expect(rows[2]).toMatchObject({ reading: '管理期货 15%，回补没触发', mine: '管理期货 0%，现金约 1%' })
    expect(rows[2].todo).toContain('买管理期货约 $15,000：DBMF、KMLM 各一半')
  })

  it('④按宽基信号给出该持有哪几只；有新金叉写下一个交易日买', () => {
    const base = { code: '', name: '', date: '2026-12-04', holding: false, pending: null, lastSignal: null } as const
    const broad = { asOf: '2026-12-04', hs300Bull: true, items: [
      { ...base, code: '510300', index: '沪深 300', holding: true }, { ...base, code: '510500', index: '中证 500', holding: true },
      { ...base, code: '512100', index: '中证 1000', holding: true }, { ...base, code: '159915', index: '创业板指' },
    ] }
    const row = monthTodo({ suggested: 85, tierLabel: '偏进攻', stocks: 87, refill: READING, broad })[3]
    expect(row.reading).toBe('牛市；4 只里该持有 3 只（沪深 300、中证 500、中证 1000）')
    expect(row.todo).toContain('照规则现在的持仓买这 3 只')
    const bear = monthTodo({ suggested: 85, tierLabel: '偏进攻', stocks: 87, refill: READING, broad: { ...broad, hs300Bull: false } })[3]
    expect(bear.reading).toBe('熊市（不开新仓）；4 只里该持有 3 只（沪深 300、中证 500、中证 1000）')
    expect(bear.todo).toBe('现在是熊市，规则不开新仓：想开始就等牛市里的下一个金叉再买；已经在持有的 3 只拿到死叉再卖')
    const fresh = { ...broad, items: [...broad.items.slice(0, 3), { ...broad.items[3], pending: 'buy' as const }] }
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', stocks: 87, refill: READING, broad: fresh })[3].todo).toBe('下一个交易日开盘买 创业板指')
  })

  it('档位降下来时写出要卖多少；回补生效时写补满；读数没到写读取中', () => {
    expect(monthTodo({ suggested: 70, tierLabel: '中性', stocks: 87, refill: null, capital: 100000 })[0].todo).toBe('股票减到约 70%（约卖 $17,000）')
    expect(monthTodo({ suggested: null, tierLabel: null, stocks: 87, refill: null })[0].reading).toBe('读取中')
    const refill = monthTodo({ suggested: 100, tierLabel: '进攻', stocks: 87, refill: { ...READING, next: { t: '2027-03', refill: 1, R2: { eq: 1, mf: 0, cash: 0 } } } })[2]
    expect(refill).toMatchObject({ reading: '谷底回补生效：股票补满 100%', todo: '股票补到 100%（不借钱）' })
  })

  it('页面先给这个月要做什么，再是每条规则怎么用', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '我的策略' })).toBeTruthy()
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
    expect(Array.from(document.querySelectorAll('.ip-rules > li'), li => li.id)).toEqual([
      'rule-posture', 'rule-cbond', 'rule-refill', 'rule-broad',
    ])
    expect(headings).toEqual(['这个月要做什么', '加仓前检查清单', '每条规则怎么用'])
    expect(within(screen.getByRole('region', { name: '这个月要做什么' })).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByRole('link', { name: '我的计划与持仓' }).getAttribute('href')).toBe('/invest/my-plan')
  })

  it('按首页链接标明当前规则，月度摘要也能跳到对应说明', () => {
    render(<MemoryRouter initialEntries={['/invest/my-rules#rule-cbond']}><MyRules /></MemoryRouter>)
    const current = document.querySelectorAll('.ip-rules [aria-current="location"]')
    expect(Array.from(current, li => li.id)).toEqual(['rule-cbond'])
    const links = within(screen.getByRole('region', { name: '这个月要做什么' })).getAllByRole('link')
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/invest/my-rules#rule-posture', '/invest/my-rules#rule-cbond',
      '/invest/my-rules#rule-refill', '/invest/my-rules#rule-broad',
    ])
  })

  it('加仓前检查清单：六条，现在的波段合计和超主题上限的读数', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const card = screen.getByTestId('ip-buy-checklist')
    expect(within(card).getAllByRole('listitem')).toHaveLength(6)
    expect(card.textContent).toContain('不加杠杆')
    const now = within(card).getByTestId('ip-checklist-now').textContent ?? ''
    expect(now).toMatch(/波段合计 \d+%（上限 15%）/)
    expect(now).toContain('AI趋势·芯片 25%')
  })
})
