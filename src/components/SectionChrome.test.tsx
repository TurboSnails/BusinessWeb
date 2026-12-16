import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import SectionChrome from './SectionChrome'
import { INVEST_GROUPS, entryLabel, topLevelLinks } from '../data/siteMap'

afterEach(cleanup)

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SectionChrome />
    </MemoryRouter>
  )

describe('SectionChrome', () => {
  it.each([
    ['/invest/my-rules', 'portfolio', '我的策略'],
    ['/invest/my-plan?view=local', 'portfolio', '本机计划'],
    ['/watch', 'markets', '观察盘'],
    ['/research-notes', 'research', '公司研究'],
    ['/candidates?tab=research', 'research', '研究筛出'],
    ['/invest/index-valuation?tab=bogle', 'research', '伯格预期收益'],
  ])('%s 的栏目插画和当前页名匹配', (path, scene, label) => {
    const { container } = renderAt(path)
    const crumb = screen.getByRole('navigation', { name: '面包屑' })
    expect(crumb.dataset.scene).toBe(scene)
    expect(within(crumb).getByText(label).getAttribute('aria-current')).toBe('page')
    expect(container.querySelectorAll('h1')).toHaveLength(0)
  })

  it.each(['/research-notes/us/AAPL', '/first-book/slow-is-fast', '/grid-trading/records/demo'])('%s 保留轻量面包屑', path => {
    renderAt(path)
    expect(screen.getByRole('navigation', { name: '面包屑' }).dataset.scene).toBeUndefined()
  })

  it('分组内页面显示面包屑：Live › 投资 › 任务组 › 页面名，组名链到栏目页对应分组', () => {
    renderAt('/valuation')
    const crumb = screen.getByRole('navigation', { name: '面包屑' })
    const links = within(crumb).getAllByRole('link')
    expect(links.map(a => a.textContent)).toEqual(['Live', '投资', '公司估值'])
    expect(links[2].getAttribute('href')).toBe('/invest#invest-tools')
    expect(crumb.textContent).toContain('估值工作台')
  })

  it('页签组里的页面只列这一组页签（DCF / 估值工作台 / 综合估值），当前项高亮', () => {
    renderAt('/valuation')
    const tabs = screen.getByRole('navigation', { name: '页签' })
    const links = within(tabs).getAllByRole('link')
    expect(links.map(a => a.textContent)).toEqual(['DCF', '综合估值', '估值工作台'])
    expect(links[2].getAttribute('aria-current')).toBe('page')
    expect(links[0].getAttribute('aria-current')).toBeNull()
  })

  it('不在页签组里的页面列本组入口，组长用组名', () => {
    renderAt('/grid-trading')
    const tabs = screen.getByRole('navigation', { name: '同组页面' })
    const links = within(tabs).getAllByRole('link')
    // 同组入口与顺序来自站点地图（清单只在 siteMap.test 写死一处）
    const tools = topLevelLinks(INVEST_GROUPS.find(g => g.id === 'execution')!)
    expect(links.map(a => a.textContent)).toEqual(tools.map(entryLabel))
    expect(links.map(a => a.textContent)).toContain('Train 策略')
  })

  it('深层路径仍落在同组并高亮父入口', () => {
    renderAt('/grid-trading/records/abc')
    const tabs = screen.getByRole('navigation', { name: '同组页面' })
    const current = within(tabs).getAllByRole('link').find(a => a.getAttribute('aria-current') === 'page')
    expect(current?.textContent).toBe('网格交易')
  })

  it('ETF 四页是一个选品页的页签，笔记详情页高亮「ETF 笔记」', () => {
    renderAt('/notes/some-etf')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.textContent)).toEqual(['类型与风险', 'A 股 ETF 清单', '美股科技 ETF', 'ETF 笔记'])
    expect(links.find(a => a.getAttribute('aria-current') === 'page')?.textContent).toBe('ETF 笔记')
  })

  it('公司详情保留面包屑，不显示与返回链接重复的组药丸', () => {
    renderAt('/research-notes/us/AAPL')
    expect(screen.getByRole('navigation', { name: '面包屑' }).textContent).toContain('公司研究')
    expect(screen.queryByRole('navigation', { name: '同组页面' })).toBeNull()
  })

  it('候选池内部的研究筛出不在外层重复展示', () => {
    renderAt('/candidates')
    expect(screen.getByRole('navigation', { name: '面包屑' }).textContent).toContain('候选与决策')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/candidates', '/radar', '/earnings'])
    expect(links[0].getAttribute('aria-current')).toBe('page')
    cleanup()
    renderAt('/candidates?tab=research')
    const again = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(again.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.textContent)).toEqual(['候选池'])
  })

  it('伯格预期在指数估值页内切换，外层高亮指数估值', () => {
    renderAt('/invest/index-valuation')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/invest/index-valuation', '/index-panorama/', '/jixing'])
    expect(links.map(a => a.textContent)).toEqual(['指数估值', '指数全景', '今天几星'])
    expect(links[0].getAttribute('aria-current')).toBe('page')
    cleanup()
    renderAt('/invest/index-valuation?tab=bogle')
    const again = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(again.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.textContent)).toEqual(['指数估值'])
  })

  it('仓位规则：说明书与宏观攻守等都是综合策略的页签，第一个是综合策略', () => {
    renderAt('/invest/macro-posture')
    const links = within(screen.getByRole('navigation', { name: '页签' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/invest/strategy', '/invest/strategy/spec', '/invest/macro-posture', '/invest/market-radar'])
  })

  it('盘面细节与市场情绪同组', () => {
    renderAt('/limit-up-analysis')
    const links = within(screen.getByRole('navigation', { name: '同组页面' })).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/daily-analysis', '/sector-rotation', '/limit-up-analysis', '/market-mood', '/ths-mood'])
  })

  it('每日分析旧版有独立面包屑，并仍归属每日分析入口', () => {
    renderAt('/daily-analysis/legacy')
    expect(screen.getByRole('navigation', { name: '面包屑' }).textContent).toContain('每日分析 · 历史旧版')
    expect(within(screen.getByRole('navigation', { name: '同组页面' })).getByRole('link', { current: 'page' }).getAttribute('href')).toBe('/daily-analysis')
  })

  it('说明书挂在综合策略之下：面包屑多一级上级页，窄屏也不隐藏', () => {
    const { container } = renderAt('/invest/strategy/spec')
    const crumb = screen.getByRole('navigation', { name: '面包屑' })
    const links = within(crumb).getAllByRole('link')
    expect(links.map(a => a.textContent)).toEqual(['Live', '投资', '仓位规则', '综合策略'])
    expect(links[3].getAttribute('href')).toBe('/invest/strategy')
    expect(crumb.textContent).toBe('Live›投资›仓位规则›综合策略›策略说明书')
    // 上级页不在同组药丸里，面包屑是回去的入口，不能被 --tabs 在窄屏隐藏
    expect(container.querySelector('.section-chrome--tabs')).toBeNull()
  })

  it('普通页面没有上级页，面包屑是 Live › 投资 › 任务组 › 页面', () => {
    renderAt('/invest/strategy')
    expect(within(screen.getByRole('navigation', { name: '面包屑' })).getAllByRole('link').map(a => a.textContent)).toEqual(['Live', '投资', '仓位规则'])
  })

  it('已舍弃页面顶部显示舍弃说明，正常页面不显示', () => {
    renderAt('/trading-philosophy')
    expect(screen.getByRole('note').textContent).toMatch(/已舍弃.*短线/)
    cleanup()
    renderAt('/valuation')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('/invest 本身、首页、/ai、未知路径都不渲染', () => {
    for (const p of ['/invest', '/', '/ai', '/life', '/about', '/nope']) {
      const { container, unmount } = renderAt(p)
      expect(container.innerHTML, p).toBe('')
      unmount()
    }
  })
})
