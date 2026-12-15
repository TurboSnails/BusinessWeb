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
      // 规则组没有单独标题，书条代替
      if (g.id !== 'rules') {
        expect(screen.getAllByText(g.title).length, g.title).toBeGreaterThan(0)
      }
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
    expect(titles.filter(t => five.some(f => t?.includes(f)))).toHaveLength(5)
    expect([...container.querySelectorAll('.ss-h__no')].map(s => s.textContent)).toEqual(['一', '二', '三', '四', '五'])
    // 每组有锚点，子页面面包屑的组名链接到这里
    for (const id of ['portfolio', 'today', 'research', 'candidates', 'tools']) expect(container.querySelector(`#invest-${id}`), id).toBeTruthy()
  })

  it('今天做什么：综合策略条目下挂一行页签，盘面细节收起并注明先别开', () => {
    const { container } = wrap(<InvestHub />)
    const today = container.querySelector('#invest-today') as HTMLElement
    // 综合策略主入口卡片内的页签链接
    const strategyCard = within(today).getByRole('link', { name: /综合策略/ }).closest('.ss-entry')! as HTMLElement
    const tabLinks = [...strategyCard.querySelectorAll('.ss-entry__tabs a')]
    expect(tabLinks.map(a => a.textContent)).toEqual(['观察盘', '宏观攻守', '市场雷达', '宏观温度', '预测市场', '全球行情', '宏观大师'])
    const fold = today.querySelector('details')!
    expect(fold.open).toBe(false)
    expect(fold.querySelector('summary')?.textContent).toMatch(/盘面细节.*先别开/)
    expect(hrefs(within(fold).getAllByRole('link'))).toEqual(['/daily-analysis', '/sector-rotation', '/limit-up-analysis'])
    // Train 也有页签
    const trainCard = within(today).getByRole('link', { name: /Train/ }).closest('.ss-entry')! as HTMLElement
    expect([...trainCard.querySelectorAll('.ss-entry__tabs a')].map(a => a.textContent)).toEqual(['长历史回测'])
  })

  it('研究一家公司的条目显示短说明', () => {
    const { container } = wrap(<InvestHub />)
    const research = container.querySelector('#invest-research') as HTMLElement
    const entry = within(research).getByRole('link', { name: /产业格局/ }).closest('.ss-entry')! as HTMLElement
    expect(entry.textContent).toContain('行业结构、龙头与格局')
  })

  it('候选与决策显示本机候选数量', () => {
    localStorage.setItem('rn-candidates', JSON.stringify([
      { market: 'us', code: 'AAPL', addedAt: '2026-10-01T00:00:00.000Z' },
      { market: 'cn', code: '600519', addedAt: '2026-10-02T00:00:00.000Z' },
    ]))
    try {
      const { container } = wrap(<InvestHub />)
      const pool = container.querySelector('#invest-candidates') as HTMLElement
      const main = within(pool).getByRole('link', { name: /我的候选池/ })
      expect(main.getAttribute('href')).toBe('/candidates')
      expect(main.textContent).toContain('2 家')
      // 标题链接 + 页签链接：/candidates, research, radar, earnings
      expect(hrefs(within(pool).getAllByRole('link'))).toEqual(['/candidates', '/candidates?tab=research', '/radar', '/earnings'])
    } finally {
      localStorage.removeItem('rn-candidates')
    }
  })

  it('估值与工具：公司估值、指数估值、ETF 选品各一条目，模式页签挂在条目下', () => {
    const { container } = wrap(<InvestHub />)
    const tools = container.querySelector('#invest-tools') as HTMLElement
    const g = INVEST_GROUPS.find(x => x.id === 'tools')!
    // 主目录的非 minor 条目标题（minor 在折叠里）
    const grid = tools.querySelector(':scope > .ss-grid')!
    const titles = [...grid.querySelectorAll(':scope > li .ss-entry__title')].map(t => t.textContent)
    expect(titles).toEqual(topLevelLinks(g).filter(l => !l.minor).map(entryLabel))
    // 页签行不含组长（组长已是 EntryCard 标题）
    const dcfCard = within(tools).getByRole('link', { name: /公司估值/ }).closest('.ss-entry')! as HTMLElement
    expect([...dcfCard.querySelectorAll('.ss-entry__tabs a')].map(a => a.textContent)).toEqual(['估值工作台', '综合估值'])
    const idxCard = within(tools).getByRole('link', { name: /指数估值/ }).closest('.ss-entry')! as HTMLElement
    expect([...idxCard.querySelectorAll('.ss-entry__tabs a')].map(a => a.textContent)).toEqual(['伯格预期', '指数全景'])
    const etfCard = within(tools).getByRole('link', { name: /ETF 选品/ }).closest('.ss-entry')! as HTMLElement
    expect([...etfCard.querySelectorAll('.ss-entry__tabs a')].map(a => a.textContent)).toEqual(g.links.filter(l => l.tabOf === '/invest/etf').map(tabLabel))
  })

  it('我的组合：我的计划是主入口，策略和复盘在列表里', () => {
    const { container } = wrap(<InvestHub />)
    const portfolio = container.querySelector('#invest-portfolio') as HTMLElement
    expect(hrefs(within(portfolio).getAllByRole('link'))).toEqual(['/invest/my-plan', '/invest/my-rules', '/invest/review', '/investment-plan-2026', '/money-freedom'])
  })

  it('已舍弃组默认折叠，展开后为胶囊样式，放在页面最后', () => {
    const { container } = wrap(<InvestHub />)
    const fold = container.querySelector('#invest-archived') as HTMLDetailsElement
    expect(fold.tagName).toBe('DETAILS')
    expect(fold.open).toBe(false)
    expect(fold.querySelector('summary')?.textContent).toContain('已舍弃')
    expect(fold.querySelectorAll('.ss-chip')).toHaveLength(4)
  })

  it('顶部有书条：先读书', () => {
    wrap(<InvestHub />)
    const banner = screen.getByRole('link', { name: /《正念投资》/ })
    expect(banner.getAttribute('href')).toBe('/first-book')
  })
})

describe('LifeLab', () => {
  it('LifeLab 标出"准备中"并给出「路上」与「远方」阶段', () => {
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
