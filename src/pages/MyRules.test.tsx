import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MyRules from './MyRules'
import { realRegistry } from '../features/research-registry/realRegistry.fixture'
import { useRegistryList } from '../features/research-registry/useRegistry'
import { OWNER_PLAN, PLAN_WINDOWS, planPass, refillSplit } from '../features/investment-plan/ownerPlan'
import { monthTodo } from '../features/investment-plan/components/OwnerRulesCard'

vi.mock('../features/research-registry/useRegistry', () => ({ useRegistryList: vi.fn() }))
const reviewed = { data: realRegistry, loading: false, error: null, retry: vi.fn() }
beforeEach(() => {
  vi.mocked(useRegistryList).mockReturnValue(reviewed)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-05T08:00:00+08:00'))
})
afterEach(() => { cleanup(); vi.useRealTimers() })

const reviews = { refill: { key: 'refill', state: 'pending', detail: '积累证据', tracking: true, asOf: '2026-11-30' } } as const
const READING = { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq: 0.85, mf: 0.15, cash: 0 } } } as const

describe('我的策略页', () => {
  it('这个月要做什么：①只管按月调整的那 40%，管理期货给出金额，转债写还没买', () => {
    const rows = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, reviews, capital: 100000, cashUsd: 1000 })
    expect(rows.map(r => r.rule)).toEqual(['① 美股股票比例', '② 便宜的可转债', '③ 大跌见底时补仓', '④ A 股 ETF 买卖信号'])
    expect(rows[3]).toMatchObject({ reading: '读取中', mine: '还没买' })
    expect(rows[0]).toMatchObject({ reading: '偏进攻：股票 85%', mine: '只管按月调整的那 40%，不管个股', todo: '按月调整的那 40% 以 85% 为模拟基准，个股不跟着动' })
    expect(rows[1].mine).toBe('还没买')
    expect(rows[2]).toMatchObject({ reading: '管理期货 15%，还不用补仓', mine: '管理期货 0%，现金约 1%' })
    expect(rows[2].todo).toContain('模拟管理期货约 $6,000，DBMF、KMLM 各一半')
  })

  it('④按宽基信号给出该持有哪几只；有新买入信号写下一个交易日买', () => {
    const base = { code: '', name: '', date: '2026-12-04', close: 5, holding: false, pending: null, lastSignal: null } as const
    const broad = { schemaVersion: 1, asOf: '2026-12-04', generatedAt: '2026-12-04T08:00:00Z', status: 'complete',
      source: [{ id: 'test', url: null, fetchedAt: null }], frequency: 'daily', expectedLagDays: 3,
      calendar: 'cn', currency: null, units: {}, hs300Bull: true, items: [
      { ...base, code: '510300', index: '沪深 300', holding: true }, { ...base, code: '510500', index: '中证 500', holding: true },
      { ...base, code: '512100', index: '中证 1000', holding: true }, { ...base, code: '159915', index: '创业板指' },
    ] }
    const row = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, broad })[3]
    expect(row.reading).toBe('牛市；4 只里该拿着 3 只（沪深 300、中证 500、中证 1000）')
    expect(row.todo).toContain('先放货币基金，等每只下一次买入信号再买')
    const bear = monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, broad: { ...broad, hs300Bull: false } })[3]
    expect(bear.reading).toBe('熊市（先不买新的）；4 只里该拿着 3 只（沪深 300、中证 500、中证 1000）')
    expect(bear.todo).toBe('现在算熊市，先不买新的：想开始就等牛市里下一次买入信号')
    const unknown = monthTodo({ suggested: null, tierLabel: null, refill: null, broad: { ...broad, hs300Bull: null } })[3]
    expect(unknown).toMatchObject({ reading: '快照待核实', todo: '信号待更新，先不动' })
    const buy = { ...broad.items[3], pending: 'buy' as const, lastSignal: { date: broad.asOf, side: 'buy' as const } }
    const fresh = { ...broad, items: [...broad.items.slice(0, 3), buy] }
    expect(monthTodo({ suggested: 85, tierLabel: '偏进攻', refill: READING, broad: fresh })[3].todo).toBe('12 月 7 日开盘买 创业板指')
  })

  it('未核实或未来月配置只记录档位，通过核对且本月生效后仅模拟', () => {
    expect(monthTodo({ suggested: 70, tierLabel: '中性', refill: null })[0].todo).toBe('仅记录宏观档位，等本月配置核实后再模拟。')
    expect(monthTodo({ suggested: null, tierLabel: null, refill: null })[0].reading).toBe('读取中')
    const input = { suggested: 100, tierLabel: '进攻', refill: { ...READING, next: { t: '2027-03', refill: 1, R2: { eq: 1, mf: 0, cash: 0 } } } } as const
    const now = new Date('2027-03-08T14:00:00Z')
    expect(monthTodo({ ...input, now })[2].todo).toContain('正在核对')
    expect(monthTodo({ ...input, reviews })[2].reading).toContain('尚未生效')
    expect(monthTodo({ ...input, reviews, now })[2]).toMatchObject({ reading: '模拟补仓生效，股票比例 100%', todo: '模拟股票比例 100%（不借钱）' })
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
    // 扣估算成本后四个窗口都过线；没有 A 股、转债超额时只有 2006 年起过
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

  it('方案历史结果标明模拟与合成数据，并单列 2008 年压力测试', () => {
    render(<MemoryRouter><MyRules /></MemoryRouter>)
    const plan = within(screen.getByTestId('ip-owner-plan'))
    fireEvent.click(plan.getByText(/历史结果、为什么按月调整的只用一半/))
    const table = within(plan.getByTestId('ip-owner-plan-history'))
    const row = within(table.getByRole('rowheader', { name: '2020 年（含转债、仍有模拟与合成数据）' }).closest('tr')!)
    expect(row.getByText('11.71% / −26.7%')).toBeTruthy()
    expect(table.getByRole('columnheader', { name: '差（扣估算成本）' })).toBeTruthy()
    expect(plan.getByText(/2020 年起的模拟组合最大回撤约 27%/)).toBeTruthy()
    const shortWindow = plan.getByText(/2020 年窗口自 2019 年 12 月 31 日起算/).textContent
    expect(shortWindow).toContain('到 2020 年 12 月仍用 AQR 模拟，2021 年 1 月起改用 DBMF 和 KMLM 的基金历史收益')
    expect(shortWindow).toContain('L-152 合成净值')
    expect(shortWindow).toContain('无法核实五部分各自的实际成交和结算')
    expect(plan.getByText(/2008 年跌幅来自单独的历史压力测试/).textContent).toContain('A 股历史代理，无转债')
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
