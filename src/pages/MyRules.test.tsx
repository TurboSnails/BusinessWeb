import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MyRules from './MyRules'
import { OWNER_PLAN, PLAN_WINDOWS, planPass, refillSplit } from '../features/investment-plan/ownerPlan'
import { monthTodo } from '../features/investment-plan/components/OwnerRulesCard'

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-05T08:00:00+08:00')) })
afterEach(() => { cleanup(); vi.useRealTimers() })

const READING = { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq: 0.85, mf: 0.15, cash: 0 } } } as const

describe('我的策略页', () => {
  it('这个月要做什么：①只管按月调整的那 40%，管理期货给出金额，转债写还没买', () => {
    const rows = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, capital: 100000, cashUsd: 1000 })
    expect(rows.map(r => r.rule)).toEqual(['① 美股股票比例', '② 便宜的可转债', '③ 大跌见底时补仓', '④ A 股 ETF 买卖信号'])
    expect(rows[3]).toMatchObject({ reading: '读取中', mine: '还没买' })
    expect(rows[0]).toMatchObject({ reading: '偏进攻：股票 85%', mine: '只管按月调整的那 40%，不管个股', todo: '按月调整的那 40% 里，股票放 85%，个股不跟着动' })
    expect(rows[1].mine).toBe('还没买')
    expect(rows[2]).toMatchObject({ reading: '管理期货 15%，还不用补仓', mine: '管理期货 0%，现金约 1%' })
    expect(rows[2].todo).toContain('买管理期货约 $15,000：DBMF、KMLM 各一半')
  })

  it('④按宽基信号给出该持有哪几只；有新买入信号写下一个交易日买', () => {
    const base = { code: '', name: '', date: '2026-12-04', holding: false, pending: null, lastSignal: null } as const
    const broad = { asOf: '2026-12-04', hs300Bull: true, items: [
      { ...base, code: '510300', index: '沪深 300', holding: true }, { ...base, code: '510500', index: '中证 500', holding: true },
      { ...base, code: '512100', index: '中证 1000', holding: true }, { ...base, code: '159915', index: '创业板指' },
    ] }
    const row = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, broad })[3]
    expect(row.reading).toBe('牛市；4 只里该拿着 3 只（沪深 300、中证 500、中证 1000）')
    expect(row.todo).toContain('先放货币基金，等每只下一次买入信号再买')
    const bear = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, broad: { ...broad, hs300Bull: false } })[3]
    expect(bear.reading).toBe('熊市（先不买新的）；4 只里该拿着 3 只（沪深 300、中证 500、中证 1000）')
    expect(bear.todo).toBe('现在算熊市，先不买新的：想开始就等牛市里下一次买入信号；已经拿着的 3 只，出现卖出信号再卖')
    const unknown = monthTodo({ suggested: null, tierLabel: null, refill: null, broad: { ...broad, hs300Bull: null } })[3]
    expect(unknown).toMatchObject({ reading: '市场状态待核实', todo: '等待市场状态更新' })
    const fresh = { ...broad, items: [...broad.items.slice(0, 3), { ...broad.items[3], pending: 'buy' as const }] }
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, broad: fresh })[3].todo).toBe('12 月 7 日开盘买 创业板指')
  })

  it('档位降下来时只调规则③，不叫人卖个股；补仓生效时写补满；读数没到写读取中', () => {
    expect(monthTodo({ suggested: 70, tierLabel: '中性', refill: null })[0].todo).toBe('按月调整的那 40% 里，股票放 70%，个股不跟着动')
    expect(monthTodo({ suggested: null, tierLabel: null, refill: null })[0].reading).toBe('读取中')
    const refill = monthTodo({ suggested: 100, tierLabel: '进攻', refill: { ...READING, next: { t: '2027-03', refill: 1, R2: { eq: 1, mf: 0, cash: 0 } } } })[2]
    expect(refill).toMatchObject({ reading: '补仓生效：股票补满 100%', todo: '股票补到 100%（不借钱）' })
  })

  it('页面先给这个月要做什么，再是每条规则怎么用', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '我的策略' })).toBeTruthy()
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
    expect(Array.from(document.querySelectorAll('.ip-rules > li'), li => li.id)).toEqual([
      'rule-posture', 'rule-cbond', 'rule-refill', 'rule-broad',
    ])
    expect(headings).toEqual(['这个月要做什么', '这笔钱怎么分', '只在境内买：每一笔买多少', '加仓前检查清单', '每条规则怎么用'])
    expect(within(screen.getByRole('region', { name: '这个月要做什么' })).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByRole('link', { name: '作者的模拟持仓' }).getAttribute('href')).toBe('/invest/my-plan')
  })

  it('这笔钱怎么分：40 / 40 / 10 / 5 / 5 合计 100%；按月调整的那 40% 按本月读数拆开；最坏情况和没算的费用写明', () => {
    expect(OWNER_PLAN.map(p => p.pct)).toEqual([40, 40, 10, 5, 5])
    expect(OWNER_PLAN.reduce((sum, p) => sum + p.pct, 0)).toBe(100)
    expect(refillSplit(READING.next.R2)).toBe('34% 买标普 500，3% 买 DBMF，3% 买 KMLM（后两个是管理期货基金）')
    expect(refillSplit({ eq: 0.5, mf: 0.15, cash: 0.35 })).toBe('20% 买标普 500，3% 买 DBMF，3% 买 KMLM（后两个是管理期货基金），14% 留作现金')
    // 扣真实成本后四个窗口都过线；没有 A 股、转债超额时只有 2006 年起过
    expect(PLAN_WINDOWS.map(w => planPass(w.realCost))).toEqual([true, true, true, true])
    expect(PLAN_WINDOWS.map(w => planPass(w.noExcess))).toEqual([true, false, false, false])
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const plan = within(screen.getByTestId('ip-owner-plan'))
    expect(within(plan.getByTestId('ip-owner-plan-table')).getAllByRole('row')).toHaveLength(OWNER_PLAN.length + 1)
    const parts = [...document.querySelectorAll<HTMLDetailsElement>('.rules-plan-mobile > details')]
    expect(parts.map(d => d.querySelector('summary')?.textContent)).toEqual(OWNER_PLAN.map(part => part.name + part.pct + '%'))
    expect(parts.every(d => !d.open)).toBe(true)
    expect(parts[1].textContent).toContain('等本月读数')
    expect(plan.getByText(/可能亏约 37% 到 40%/)).toBeTruthy()
    expect(plan.getByText(/三个主候选都没过/)).toBeTruthy()
    expect(plan.getByText(/还没有按它下单/)).toBeTruthy()
    expect(plan.getByRole('link', { name: '美股，按月调整' }).getAttribute('href')).toBe('/#rule-refill')
  })

  it('②③④标明还没买、只看着，页首说明还没有按这些规则买过', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const intro = document.querySelector('.rules-intro p')!.textContent!
    expect(intro).toContain('还没有按它买过')
    expect(intro).not.toMatch(/只有①|不再单独用/)
    const overview = within(screen.getByRole('region', { name: '这个月要做什么' })).getAllByRole('listitem')
    const details = [...document.querySelectorAll('.ip-rules > li')]
    for (const list of [overview, details]) {
      expect(list.map(li => li.textContent!.includes('还没买，只看着'))).toEqual([false, true, true, true])
    }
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

  it('细节三块默认收起，标题下面各有一句大白话', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('section.pf-wrap > details')]
    expect(folds.map(d => d.parentElement!.id)).toEqual(['ip-owner-plan-domestic', 'ip-buy-checklist', 'ip-owner-rules'])
    expect(folds.some(d => d.open)).toBe(false)
    for (const d of folds) expect(d.querySelector('.pf-plain')!.textContent).toMatch(/。$/)
  })

  it('加仓前检查清单：七条，按账本展示目标合计', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const card = screen.getByTestId('ip-buy-checklist')
    expect(within(card).getAllByRole('listitem')).toHaveLength(7)
    expect(card.textContent).toContain('不加杠杆')
    const now = within(card).getByTestId('ip-checklist-now').textContent ?? ''
    expect(now).toContain('长线合计 74%，波段合计 7%')
    expect(now).not.toContain('上限')
  })

  it('按市场缩小本月概览，保留规则原有链接', () => {
    render(<MemoryRouter initialEntries={['/invest/my-rules']}><MyRules /></MemoryRouter>)
    const overview = within(screen.getByRole('region', { name: '这个月要做什么' }))
    const links = () => overview.getAllByRole('link').map(link => link.getAttribute('href'))
    fireEvent.click(overview.getByRole('button', { name: '美股' }))
    expect(links()).toEqual(['/invest/my-rules#rule-posture', '/invest/my-rules#rule-refill'])
    fireEvent.click(overview.getByRole('button', { name: 'A 股' }))
    expect(links()).toEqual(['/invest/my-rules#rule-cbond', '/invest/my-rules#rule-broad'])
    fireEvent.click(overview.getByRole('button', { name: '全部' }))
    expect(links()).toHaveLength(4)
  })

  it('清单可以逐项核对、隐藏已核对项并重置', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const list = within(screen.getByTestId('ip-buy-checklist'))
    fireEvent.click(list.getByRole('checkbox', { name: '不加杠杆' }))
    expect(list.getByRole('progressbar').getAttribute('value')).toBe('1')
    fireEvent.click(list.getByRole('button', { name: '只看未核对' }))
    expect(list.getAllByRole('checkbox')).toHaveLength(6)
    expect(list.queryByRole('checkbox', { name: '不加杠杆' })).toBeNull()
    fireEvent.click(list.getByRole('button', { name: '重置' }))
    expect(list.getAllByRole('checkbox', { checked: false })).toHaveLength(7)
    expect(list.getByRole('progressbar').getAttribute('value')).toBe('0')
  })
})
