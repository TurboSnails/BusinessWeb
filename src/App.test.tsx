import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import App from './App'

const appSource = readFileSync(resolve(__dirname, 'App.tsx'), 'utf8')

beforeEach(() => {
  vi.stubGlobal('fetch', (() => new Promise(() => {})) as unknown as typeof fetch)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.pushState({}, '', '/')
})

describe('App 路由拆分', () => {
  it('重页面按路由懒加载，不随首包', () => {
    for (const page of [
      'TradingPhilosophy', 'SectorRotation', 'InvestmentPlan2026', 'Pulse', 'Monitor',
      'ResearchNotes', 'CompanyDetail', 'Valuation', 'FirstBook', 'LimitUpAnalysis',
      'InvestmentStrategy', 'GridCalculator', 'IndustryLandscape',
      'InvestHub', 'AiStudio', 'LifeLab', 'Home',
    ]) {
      // 同一个 lazy 里可以先开始取数据、取图；它后面第一个 import 必须是这一页
      const start = appSource.indexOf(`const ${page} = lazy(() => `)
      expect(start, page).toBeGreaterThan(-1)
      expect(appSource.slice(start).match(/import\('([^']+)'\)/)?.[1]).toBe(`./pages/${page}`)
      expect(appSource, page).not.toMatch(new RegExp(`^import ${page} from`, 'm'))
    }
  })

  it('404 保持同步加载；首页单独成包（别的页面不用等它），进首页时页面和配图同时取', () => {
    expect(appSource).toMatch(/^import NotFound from/m)
    expect(appSource).toMatch(/const Home = lazy\(\(\) => \{\s*preloadHomeArtwork\(\)\s*return import\('\.\/pages\/Home'\)/)
  })

  it.each([
    ['/invest', '投资'],
    ['/ai', 'AI实验室'],
    ['/life', '自由之路'],
  ])('栏目页 %s 首次进入时先显示加载提示，随后渲染页面', async (path, heading) => {
    window.history.pushState({}, '', path)
    render(<App />)
    expect(screen.getByRole('status').textContent).toContain('加载中')
    expect(await screen.findByRole('heading', { level: 1, name: heading }, { timeout: 5000 })).toBeTruthy()
    expect(screen.queryByText('加载中…')).toBeNull()
  })

  it('懒加载页面首次进入时先显示加载提示，随后渲染页面', async () => {
    window.history.pushState({}, '', '/about')
    render(<App />)
    expect(screen.getByRole('status').textContent).toContain('加载中')
    expect(await screen.findByRole('heading', { level: 1, name: '关于「Live」' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('未知路径仍渲染 404，不触发加载提示', () => {
    window.history.pushState({}, '', '/nope')
    render(<App />)
    expect(screen.getByRole('heading', { name: '这一页走丢了' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('顶栏与页脚始终在，不因页面加载而消失', () => {
    window.history.pushState({}, '', '/pulse')
    render(<App />)
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeTruthy()
    expect(screen.getByRole('contentinfo').textContent).toContain('Live')
  })
})
