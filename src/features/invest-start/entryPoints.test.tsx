// 入门自测在首页首屏、投资快捷入口和全站搜索中可达。
import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import Home from '../../pages/Home'
import InvestHub from '../../pages/InvestHub'
import { INVEST_GROUPS, NAV_ITEMS, SEARCHABLE_PAGES, searchPages } from '../../data/siteMap'
import { resolveSeo } from '../../utils/seo'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('/invest/start 的入口', () => {
  it('首次访问时从首页首屏直达投资入门，书籍区不再重复', () => {
    render(<MemoryRouter><Home /></MemoryRouter>)
    const band = screen.getByRole('region', { name: '《正念投资》' })
    expect(screen.getByRole('link', { name: '投资入门' }).getAttribute('href')).toBe('/invest/start')
    expect(within(band).getAllByRole('link').every(a => a.getAttribute('href') !== '/invest/start')).toBe(true)
  })

  it('投资快捷入口有入门自测', () => {
    render(<MemoryRouter><InvestHub /></MemoryRouter>)
    expect(screen.getByRole('link', { name: '入门自测' }).getAttribute('href')).toBe('/invest/start')
  })

  it('进 ⌘K 搜索（开始 / 新手 / 入门 / 定投都能找到），但不进 INVEST_GROUPS 与导航', () => {
    expect(SEARCHABLE_PAGES.filter(p => p.path === '/invest/start')).toHaveLength(1)
    for (const q of ['开始', '新手', '入门', '定投']) expect(searchPages(q).map(p => p.path)).toContain('/invest/start')
    expect(INVEST_GROUPS.flatMap(g => g.links).some(l => l.path === '/invest/start')).toBe(false)
    expect(NAV_ITEMS.some(i => i.path === '/invest/start')).toBe(false)
  })

  it('有专属 SEO 标题与描述，进 sitemap', () => {
    const seo = resolveSeo('/invest/start')
    expect(seo.title).toContain('从这里开始')
    expect(seo.description).toContain('不构成投资建议')
    const sitemap = readFileSync(resolve(__dirname, '../../../scripts/generate-sitemap.mjs'), 'utf8')
    expect(sitemap).toContain("'/invest/start'")
  })

  it('路由懒加载', () => {
    const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8')
    expect(app).toContain("const StartHere = lazy(() => import('./pages/StartHere'))")
    expect(app).toContain('<Route path="/invest/start" element={<StartHere />} />')
  })
})
