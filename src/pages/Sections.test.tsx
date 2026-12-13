import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import InvestHub from './InvestHub'
import LifeLab from './LifeLab'
import { INVEST_GROUPS, entryLabel, tabLabel, topLevelLinks } from '../data/siteMap'

afterEach(cleanup)

const wrap = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>)
const hrefs = (links: HTMLElement[]): Array<string | null> => links.map(a => a.getAttribute('href'))

describe('InvestHub', () => {
  it('渲染全部分组标题与每个入口链接（页签也有链接）', () => {
    wrap(<InvestHub />)
    for (const g of INVEST_GROUPS) {
      expect(screen.getAllByText(g.title).length, g.title).toBeGreaterThan(0)
      for (const l of g.links) {
        const a = screen.getAllByRole('link').find(x => x.getAttribute('href') === l.path)
        expect(a, l.path).toBeTruthy()
      }
    }
  })

  it('五件主任务按顺序出现并编号：我的组合 → 今天做什么 → 研究一家公司 → 候选与决策 → 估值与工具', () => {
    const { container } = wrap(<InvestHub />)
    const five = ['我的组合', '今天做什么', '研究一家公司', '候选与决策', '估值与工具']
    const titles = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
    expect(titles.filter(t => five.includes(t ?? ''))).toEqual(five)
    expect([...container.querySelectorAll('.inv-group__step')].map(s => s.textContent)).toEqual(['1', '2', '3', '4', '5'])
    // 每组有锚点，子页面面包屑的组名链接到这里
    for (const id of ['portfolio', 'today', 'research', 'candidates', 'tools']) expect(container.querySelector(`#invest-${id}`), id).toBeTruthy()
  })

  it('今天做什么：综合策略卡片下挂一行页签，盘面细节收起并注明先别开', () => {
    wrap(<InvestHub />)
    const today = screen.getByRole('region', { name: '今天做什么' })
    const tabs = within(today).getByRole('list', { name: '综合策略的页签' })
    expect(within(tabs).getAllByRole('link').map(a => a.textContent)).toEqual(['综合策略', '观察盘', '宏观攻守', '市场雷达', '宏观温度', '预测市场', '全球行情', '宏观大师'])
    const fold = today.querySelector('details')!
    expect(fold.open).toBe(false)
    expect(fold.querySelector('summary')?.textContent).toMatch(/盘面细节.*先别开/)
    expect(hrefs(within(fold).getAllByRole('link'))).toEqual(['/daily-analysis', '/sector-rotation', '/limit-up-analysis'])
    expect(within(today).getByRole('list', { name: 'Train 策略的页签' })).toBeTruthy()
    expect(today.textContent).toMatch(/全球行情.*先别开/)
  })

  it('研究一家公司的卡片显示短说明而不是长说明', () => {
    wrap(<InvestHub />)
    const research = screen.getByRole('region', { name: '研究一家公司' })
    const card = within(research).getByRole('link', { name: /产业格局/ })
    expect(card.textContent).toContain('行业结构、龙头与格局')
    expect(card.textContent).not.toContain('前沿科技')
  })

  it('候选与决策显示本机候选数量，研究筛出、机会雷达、财报日历在右侧', () => {
    localStorage.setItem('rn-candidates', JSON.stringify([
      { market: 'us', code: 'AAPL', addedAt: '2026-10-01T00:00:00.000Z' },
      { market: 'cn', code: '600519', addedAt: '2026-10-02T00:00:00.000Z' },
    ]))
    try {
      wrap(<InvestHub />)
      const pool = screen.getByRole('region', { name: '候选与决策' })
      const main = within(pool).getByRole('link', { name: /我的候选池/ })
      expect(main.getAttribute('href')).toBe('/candidates')
      expect(main.textContent).toContain('2 家')
      expect(hrefs(within(pool).getAllByRole('link'))).toEqual(['/candidates', '/candidates?tab=research', '/radar', '/earnings'])
      expect(within(pool).getByRole('link', { name: /财报日历/ }).getAttribute('href')).toBe('/earnings')
    } finally {
      localStorage.removeItem('rn-candidates')
    }
  })

  it('估值与工具：公司估值、指数估值、ETF 选品各一张卡片，模式页签挂在卡片下', () => {
    wrap(<InvestHub />)
    const tools = screen.getByRole('region', { name: '估值与工具' })
    const g = INVEST_GROUPS.find(x => x.id === 'tools')!
    const titles = [...tools.querySelectorAll('.inv-card__title')].map(t => t.textContent)
    expect(titles).toEqual(topLevelLinks(g).map(entryLabel))
    expect(within(within(tools).getByRole('list', { name: '公司估值的页签' })).getAllByRole('link').map(a => a.textContent)).toEqual(['DCF', '估值工作台', '综合估值'])
    expect(within(within(tools).getByRole('list', { name: '指数估值的页签' })).getAllByRole('link').map(a => a.textContent)).toEqual(['指数估值', '伯格预期', '指数全景'])
    const etf = within(tools).getByRole('list', { name: 'ETF 选品的页签' })
    expect(within(etf).getAllByRole('link').map(a => a.textContent)).toEqual(g.links.filter(l => l.path === '/invest/etf' || l.tabOf === '/invest/etf').map(tabLabel))
  })

  it('我的组合：我的计划是主入口，作者示例与财富自由计算器在右侧', () => {
    wrap(<InvestHub />)
    const portfolio = screen.getByRole('region', { name: '我的组合' })
    expect(hrefs(within(portfolio).getAllByRole('link'))).toEqual(['/invest/my-plan', '/invest/my-rules', '/invest/review', '/investment-plan-2026', '/money-freedom'])
  })

  it('已舍弃组默认折叠，展开后为小标签样式，放在页面最后', () => {
    const { container } = wrap(<InvestHub />)
    const fold = container.querySelector('main')?.lastElementChild as HTMLDetailsElement
    expect(fold.tagName).toBe('DETAILS')
    expect(fold.open).toBe(false)
    expect(fold.querySelector('summary')?.textContent).toBe('已舍弃')
    expect(fold.querySelectorAll('.ui-chip')).toHaveLength(4)
  })

  it('顶部是「规则」：读这本书', () => {
    wrap(<InvestHub />)
    const banner = screen.getByRole('link', { name: /《正念投资》/ })
    expect(banner.getAttribute('href')).toBe('/first-book')
    expect(banner.textContent).toMatch(/先读书.*我的组合.*今天做什么.*研究一家公司.*候选与决策.*估值与工具/)
  })
})

describe('LifeLab', () => {
  it('LifeLab 标出“准备中”并给出「路上」与「远方」阶段', () => {
    wrap(<LifeLab />)
    expect(screen.getByRole('heading', { level: 1, name: '自由之路' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '路上' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '远方' })).toBeTruthy()
    expect(screen.getAllByText('准备中').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/400/).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: '锻炼身体' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '冥想' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '前端全栈' })).toBeTruthy()
  })

  it('LifeLab 有整条路与「一人公司」入口：当前周数、这周在学什么、链到详情页，不放作业分数', () => {
    const { container } = wrap(<LifeLab />)
    expect(screen.getByRole('list', { name: '整条路' }).querySelectorAll('[aria-current="step"]')).toHaveLength(2)
    expect(screen.getByRole('heading', { level: 2, name: '一人公司' })).toBeTruthy()
    expect(screen.getByText('第 5 / 24 周')).toBeTruthy()
    expect(screen.getByText(/这周在学「视觉设计与审美」/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/作业|分数|82|76/)
    expect(screen.getByRole('link', { name: /一人公司笔记/ }).getAttribute('href')).toBe('/life/one-person-company')
  })

  it('LifeLab 不公开起始金额：用 *** 代替，只写目标 400 万', () => {
    const { container } = wrap(<LifeLab />)
    expect(container.textContent).not.toMatch(/300/)
    expect(screen.getByRole('heading', { level: 3, name: '*** → 目标 400 万' })).toBeTruthy()
  })
})
