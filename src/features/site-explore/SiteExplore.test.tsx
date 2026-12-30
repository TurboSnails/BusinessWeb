import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SiteExplore from './SiteExplore'
import type { SiteIndex } from '../site-search/types'

const SITE: SiteIndex = {
  version: 1,
  generatedAt: '2026-12-01',
  clusters: [{ id: 'third', label: '三方平台' }, { id: 'book', label: '规则与书' }, { id: 'research', label: '研究一家公司' }],
  entries: [
    { id: '/market-mood', u: '/market-mood', t: '开盘啦', k: 'page', c: 'third', s: '开盘啦十四个页签' },
    { id: '/market-mood/lhb', u: '/market-mood/lhb', t: '龙虎榜', k: 'tab', c: 'third', up: 0 },
    { id: '/first-book', u: '/first-book', t: '我的书', k: 'page', c: 'book' },
    { id: '/research-notes', u: '/research-notes', t: '公司研究', k: 'page', c: 'research' },
  ],
  edges: [],
  text: [],
}
const COMPANIES = { version: 1, items: [{ c: '00700', n: '腾讯控股', m: 'hk', p: 'txkg', q: 'tengxunkonggu' }] }

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
beforeEach(() => {
  // jsdom 没有 canvas：蒲公英 3D 引擎探测 WebGL 时 getContext 本就返回 null 并走降级，这里直接给 null，免得 jsdom 往 stderr 报 Not implemented
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('site-index.json') ? json(SITE) : String(url).endsWith('company-index.json') ? json(COMPANIES) : new Response('', { status: 404 }))))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Where(): JSX.Element { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p> }
const setup = (path = '/explore') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/explore" element={<><SiteExplore /><Where /></>} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>
)

describe('全站蒲公英', () => {
  it('选词时不重建搜索结果或修改地址，确认后才替换查询词', async () => {
    setup()
    await screen.findByRole('button', { name: '打开 我的书' })
    const box = screen.getByRole('textbox', { name: '搜索全站' })
    fireEvent.compositionStart(box)
    fireEvent.change(box, { target: { value: 'tengxun' } })
    expect(screen.getByTestId('where').textContent).toBe('/explore')
    expect(screen.getByRole('button', { name: '打开 我的书' })).toBeTruthy()
    fireEvent.compositionEnd(box, { target: { value: '腾讯' } })
    expect(screen.getByTestId('where').textContent).toBe('/explore?q=' + encodeURIComponent('腾讯'))
    expect(screen.getByRole('button', { name: '打开 腾讯控股' })).toBeTruthy()
  })

  it('显示种子数，全景里每个栏目都有，公司库也在', async () => {
    setup()
    expect(await screen.findByText(/5 颗种子 · \d+ 条站内链接 · 4 个栏目/)).toBeTruthy()
    for (const name of ['开盘啦', '我的书', '公司研究', '腾讯控股']) expect(screen.getByRole('button', { name: `打开 ${name}` })).toBeTruthy()
  })

  it('地址里的 q 直接搜索；聚焦后显示摘要和关联，打开跳到页面', async () => {
    setup('/explore?q=%E5%BC%80%E7%9B%98')
    await screen.findByText('搜索结果')
    expect(screen.queryByRole('button', { name: '打开 我的书' })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: '开盘啦' })[0])
    expect(screen.getByTestId('where').textContent).toContain('focus=%2Fmarket-mood')
    expect(screen.getByText('开盘啦十四个页签')).toBeTruthy()
    expect(screen.getByRole('button', { name: '打开 龙虎榜' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /打开这一页/ }))
    expect(screen.getByTestId('where').textContent).toBe('/market-mood')
  })

  it('拼音搜到公司库里的公司', async () => {
    setup('/explore?q=txkg')
    expect(await screen.findByRole('button', { name: '打开 腾讯控股' })).toBeTruthy()
  })

  it('索引载入失败时提示，可重新载入', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    setup()
    expect((await screen.findByRole('alert')).textContent).toContain('站点索引载入失败')
  })
})
