import React from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { INVEST_DESKS, INVEST_GROUPS, entryLabel, topLevelLinks } from '../../data/siteMap'
import InvestShell, { resolveInvestPlace } from './InvestShell'

vi.mock('../../features/site-search/load', () => ({ loadSiteIndex: vi.fn(() => Promise.reject(new Error('offline'))) }))
afterEach(cleanup)

const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}><InvestShell><main>正文</main></InvestShell></MemoryRouter>,
)
const menu = () => screen.getByRole('navigation', { name: '投资菜单' })
const place = (path: string) => { const u = new URL(path, 'http://x'); return resolveInvestPlace(u.pathname, u.search, u.hash) }

describe('resolveInvestPlace', () => {
  it('站点地图里每个站内入口都能定位到自己的分类和菜单项', () => {
    const inMenu = new Set(INVEST_GROUPS.flatMap(g => topLevelLinks(g).map(l => l.path)))
    for (const desk of INVEST_DESKS) for (const group of desk.groups) for (const link of group.links) {
      if (/^(https?:|\/ai\/)/.test(link.path) || link.path.includes('?tab=')) continue
      const p = place(link.path)
      expect(p?.deskId, link.path).toBe(desk.id)
      expect(inMenu.has(p!.path!), link.path).toBe(true)
    }
  })
  it('投资首页按 section 和锚点定位；搜索时不高亮分类', () => {
    expect(place('/invest')).toEqual({ deskId: null, path: '/invest', exact: true })
    expect(place('/invest?section=plan')?.deskId).toBe('plan')
    expect(place('/invest?section=market')?.deskId).toBe('market')
    expect(place('/invest#invest-funds')?.deskId).toBe('funds')
    expect(place('/invest?q=NVDA')?.deskId).toBeNull()
  })
  it('公司详情高亮选股估值，入门自测归入方法与档案；非投资页没有菜单', () => {
    expect(place('/research-notes/us/NVDA')).toMatchObject({ deskId: 'company', path: '/research-notes', exact: false })
    expect(place('/invest/start')).toMatchObject({ deskId: 'library', path: '/invest/start' })
    for (const path of ['/', '/blog', '/ai', '/life', '/about']) expect(place(path), path).toBeNull()
  })
})

describe('InvestShell', () => {
  it('投资首页显示所有分类，主动选择今日决策后才展开', () => {
    renderAt('/invest')
    const nav = within(menu())
    expect(nav.getByRole('link', { name: '投资首页' }).getAttribute('aria-current')).toBe('page')
    expect(nav.getAllByRole('button', { expanded: false })).toHaveLength(INVEST_DESKS.length)
    fireEvent.click(nav.getByRole('link', { name: '今日决策' }))
    expect(nav.getByRole('button', { expanded: true }).getAttribute('aria-label')).toBe('收起今日决策')
    expect(nav.getByRole('link', { name: '投资首页' }).hasAttribute('aria-current')).toBe(false)
  })
  it('列出十个分类，只展开当前分类，并标出当前页', () => {
    renderAt('/candidates')
    for (const d of INVEST_DESKS) {
      expect(within(menu()).getAllByRole('link', { name: d.title })[0].getAttribute('aria-current')).toBe(d.id === 'company' ? 'true' : null)
    }
    expect(within(menu()).getByRole('button', { name: '收起选股估值' }).getAttribute('aria-expanded')).toBe('true')
    expect(within(menu()).getByRole('button', { name: '展开市场动态' }).getAttribute('aria-expanded')).toBe('false')
    expect(within(menu()).getByRole('link', { name: '我的候选池' }).getAttribute('aria-current')).toBe('page')
  })
  it('点箭头展开其他分类，不离开当前页', () => {
    renderAt('/candidates')
    fireEvent.click(within(menu()).getByRole('button', { name: '展开市场动态' }))
    const market = INVEST_DESKS.find(d => d.id === 'market')!
    for (const l of market.groups.flatMap(topLevelLinks)) expect(within(menu()).getByRole('link', { name: entryLabel(l) })).toBeTruthy()
    expect(within(menu()).getByRole('link', { name: '我的候选池' }).getAttribute('aria-current')).toBe('page')
  })
  it('窄屏按钮打开菜单，选中页面后关闭', () => {
    renderAt('/candidates')
    fireEvent.click(screen.getByRole('button', { name: /投资菜单/ }))
    const dialog = screen.getByRole('dialog', { name: '投资菜单' })
    fireEvent.click(within(dialog).getByRole('link', { name: '美股数据中心' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(menu()).getByRole('link', { name: '美股数据中心' }).getAttribute('aria-current')).toBe('page')
  })
  it('打字找功能：按名称和分类找，清空后回到分类', () => {
    renderAt('/candidates')
    const box = within(menu()).getByRole('searchbox', { name: '在投资菜单里找功能' })
    fireEvent.change(box, { target: { value: '财报' } })
    expect(within(menu()).getByRole('link', { name: /财报日历/ })).toBeTruthy()
    expect(within(menu()).queryByRole('button', { name: '展开市场动态' })).toBeNull()
    fireEvent.change(box, { target: { value: '没有这个' } })
    expect(menu().textContent).toContain('没有叫「没有这个」的功能')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(within(menu()).getByRole('button', { name: '展开市场动态' })).toBeTruthy()
  })
  it('左侧栏收成一列图标，下次打开还是收着的', () => {
    renderAt('/candidates')
    fireEvent.click(screen.getByRole('button', { name: '收起左侧栏' }))
    expect(within(menu()).queryByRole('searchbox')).toBeNull()
    expect(within(menu()).getByRole('link', { name: '选股估值' }).getAttribute('aria-current')).toBe('true')
    cleanup()
    renderAt('/candidates')
    fireEvent.click(screen.getByRole('button', { name: '展开左侧栏' }))
    expect(within(menu()).getByRole('searchbox')).toBeTruthy()
    expect(localStorage.getItem('live.rail')).toBeNull()
  })
  it('收藏的页面排在分类前面', () => {
    localStorage.setItem('live.pins.v1', JSON.stringify([{ path: '/dcf', label: '估值计算器' }]))
    renderAt('/candidates')
    expect(within(menu()).getByRole('link', { name: '估值计算器' }).getAttribute('href')).toBe('/dcf')
    localStorage.clear()
  })
  it('非投资页只渲染正文', () => {
    renderAt('/blog')
    expect(screen.getByText('正文')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '投资菜单' })).toBeNull()
  })
  it('鼠标指到收着的分类，旁边列出它的功能；点一个就收回', () => {
    vi.useFakeTimers()
    try {
      renderAt('/candidates')
      const market = INVEST_DESKS.find(d => d.id === 'market')!
      const row = within(menu()).getByRole('link', { name: market.title }).closest('li')!
      const flyout = () => screen.queryByRole('group', { name: '市场动态的功能' })
      const point = (el: Element, type = 'mouse') => {
        fireEvent(el, Object.assign(new MouseEvent('pointerover', { bubbles: true }), { pointerType: type }))
        act(() => { vi.advanceTimersByTime(400) })
      }
      point(row, 'touch')
      expect(flyout()).toBeNull()
      point(row)
      for (const l of market.groups.filter(g => !g.collapsed).flatMap(topLevelLinks)) expect(within(flyout()!).getByText(entryLabel(l))).toBeTruthy()
      fireEvent.click(within(flyout()!).getAllByRole('link')[1])
      expect(flyout()).toBeNull()
      // 换到市场动态以后，这一类已经就地展开，不用再弹
      point(within(menu()).getByRole('link', { name: market.title }).closest('li')!)
      expect(flyout()).toBeNull()
    } finally { vi.useRealTimers() }
  })
})
