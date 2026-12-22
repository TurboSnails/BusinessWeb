import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
    expect(place('/invest')?.deskId).toBe('plan')
    expect(place('/invest?section=market')?.deskId).toBe('market')
    expect(place('/invest#invest-funds')?.deskId).toBe('funds')
    expect(place('/invest?q=NVDA')?.deskId).toBeNull()
  })
  it('公司详情高亮公司研究；入门自测有菜单但不高亮；非投资页没有菜单', () => {
    expect(place('/research-notes/us/NVDA')).toMatchObject({ deskId: 'company', path: '/research-notes', exact: false })
    expect(place('/invest/start')).toMatchObject({ deskId: null })
    for (const path of ['/', '/blog', '/ai', '/life', '/about']) expect(place(path), path).toBeNull()
  })
})

describe('InvestShell', () => {
  it('列出九个分类，只展开当前分类，并标出当前页', () => {
    renderAt('/candidates')
    for (const d of INVEST_DESKS) {
      expect(within(menu()).getAllByRole('link', { name: d.title })[0].getAttribute('aria-current')).toBe(d.id === 'company' ? 'true' : null)
    }
    expect(within(menu()).getByRole('button', { name: '收起公司研究' }).getAttribute('aria-expanded')).toBe('true')
    expect(within(menu()).getByRole('button', { name: '展开市场观察' }).getAttribute('aria-expanded')).toBe('false')
    expect(within(menu()).getByRole('link', { name: '我的候选池' }).getAttribute('aria-current')).toBe('page')
  })
  it('点箭头展开其他分类，不离开当前页', () => {
    renderAt('/candidates')
    fireEvent.click(within(menu()).getByRole('button', { name: '展开市场观察' }))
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
  it('非投资页只渲染正文', () => {
    renderAt('/blog')
    expect(screen.getByText('正文')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '投资菜单' })).toBeNull()
  })
})
