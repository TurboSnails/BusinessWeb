// @ts-ignore Node 测试环境
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fileResponse = (rel: string): Response => {
  try {
    const text = readFileSync(resolve('public/data', rel), 'utf8')
    return { ok: true, status: 200, json: async () => JSON.parse(text) } as Response
  } catch {
    return { ok: false, status: 404, json: async () => ({}) } as Response
  }
}

beforeEach(() => {
  vi.resetModules()
  sessionStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => fileResponse(String(url).replace(/^.*?data\//, '')))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function mount(path: string) {
  const { default: ResearchNotes } = await import('./ResearchNotes')
  const { default: CompanyDetail } = await import('./CompanyDetail')
  const router = createMemoryRouter([
    { path: '/research-notes', element: <ResearchNotes /> },
    { path: '/research-notes/:market/:code', element: <CompanyDetail /> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

describe('公司库 URL 筛选与返回（H1 / L8 / M2 / L6）', () => {
  it('搜索与评级写入 URL（replace），刷新后仍在', async () => {
    const router = await mount('/research-notes?tab=companies')
    await screen.findByRole('heading', { level: 1, name: '公司研究' }, { timeout: 20_000 })
    const search = await screen.findByRole('textbox', { name: '搜索公司名称或代码' })
    await act(async () => { fireEvent.change(search, { target: { value: 'aapl' } }) })
    await waitFor(() => expect(router.state.location.search).toContain('q=aapl'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^条件关注/ })) })
    await waitFor(() => expect(decodeURIComponent(router.state.location.search)).toContain('rating=条件关注'))
  }, 30_000)

  it('这个市场搜不到、别的市场有：直接给链接，进公司页带着原列表地址', async () => {
    const router = await mount('/research-notes?tab=companies&q=贵州茅台')
    const link = await screen.findByRole('link', { name: '贵州茅台' }, { timeout: 20_000 })
    expect(screen.getByText(/沪深里有 1 家/)).toBeTruthy()
    await act(async () => { fireEvent.click(link) })
    expect(router.state.location.pathname).toBe('/research-notes/cn/600519')
    expect((router.state.location.state as { from: string }).from).toContain('tab=companies')
  }, 30_000)

  it('切换市场保留研究视图，同时移除原市场的筛选', async () => {
    const router = await mount('/research-notes?m=us&v=lynch&q=MSFT&ly=稳健型')
    const hk = await screen.findByRole('button', { name: '港股' })
    await act(async () => { fireEvent.click(hk) })
    const params = new URLSearchParams(router.state.location.search)
    expect(params.get('m')).toBe('hk')
    expect(params.get('v')).toBe('lynch')
    expect(params.has('q')).toBe(false)
    expect(params.has('ly')).toBe(false)
    expect(screen.getByRole('button', { name: '林奇分类', pressed: true })).toBeTruthy()
  })

  it('一级页签切换用 push：返回键能回到上一个页签', async () => {
    const router = await mount('/research-notes?tab=companies')
    await screen.findByRole('heading', { level: 1, name: '公司研究' }, { timeout: 20_000 })
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: /研究方法/ })) })
    await waitFor(() => expect(router.state.location.search).toContain('tab=method'))
    await act(async () => { router.navigate(-1) })
    await waitFor(() => {
      const s = router.state.location.search
      expect(s.includes('tab=method')).toBe(false)
    })
  }, 30_000)

  it('详情「返回公司研究」链到带原筛选的列表 URL', async () => {
    const router = await mount('/research-notes?tab=companies&m=us&q=AAPL')
    await screen.findByRole('heading', { level: 1, name: '公司研究' }, { timeout: 20_000 })
    const company = await waitFor(() => {
      const a = screen.getAllByRole('link').find(el => (el.getAttribute('href') || '').includes('/research-notes/us/AAPL'))
      if (!a) throw new Error('no AAPL link')
      return a
    }, { timeout: 20_000 })
    await act(async () => { fireEvent.click(company) })
    await waitFor(() => expect(router.state.location.pathname).toBe('/research-notes/us/AAPL'))
    const back = await screen.findByRole('link', { name: /返回公司研究/ })
    expect(back.getAttribute('href')).toContain('q=AAPL')
    expect(back.getAttribute('href')).toContain('tab=companies')
  }, 30_000)

  it('切到沪深先显示骨架，不显示零家或假空状态；候选计数有 aria-live', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    vi.stubGlobal('fetch', async (url: string) => {
      const rel = String(url).replace(/^.*?data\//, '')
      if (rel === 'cn.json') await gate
      return fileResponse(rel)
    })
    await mount('/research-notes?tab=companies')
    await screen.findByRole('heading', { level: 1, name: '公司研究' }, { timeout: 20_000 })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '沪深' })) })
    try {
      const status = screen.getByRole('status', { name: '正在加载沪深公司' })
      expect(status.querySelectorAll('.skeleton-line').length).toBeGreaterThan(1)
      expect(screen.queryByText(/显示全部 0 家|显示 0 家/)).toBeNull()
      expect(screen.queryByRole('button', { name: '清除筛选' })).toBeNull()
      expect(document.querySelector('.rn-info-bar__links [aria-live="polite"]')).toBeTruthy()
    } finally {
      await act(async () => { release() })
    }
  }, 30_000)
})
