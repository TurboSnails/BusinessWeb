import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import About from './About'
import { QUOTES } from '../data/quotes'
import { SITE_UPDATES } from '../data/siteUpdates'
import { SITE_ORIGIN } from '../utils/seo'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const mockFetchOnce = (impl: (url: string) => Promise<Response>): void => {
  vi.stubGlobal('fetch', ((url: string) => impl(url)) as typeof fetch)
}

describe('About 页面：站点介绍', () => {
  it('底部有投资大师名句 8 条', () => {
    mockFetchOnce(() => new Promise(() => {}))
    const { container } = render(<MemoryRouter><About /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 2, name: '投资大师名句' })).toBeTruthy()
    expect(container.querySelectorAll('section.quotes blockquote').length).toBe(8)
  })

  it('标题是关于「Live」，不再是 Hassan 投资工作台', () => {
    mockFetchOnce(() => new Promise(() => {}))
    render(<MemoryRouter><About /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '关于「Live」' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Hassan 投资工作台/)
    expect(screen.getByRole('heading', { name: '最近更新' })).toBeTruthy()
    // 「最近更新」列出最新几条，每条链接到对应页面（不写死某一条，避免新增更新后测试失效）
    const latest = SITE_UPDATES[0]
    expect(screen.getByRole('link', { name: `${latest.date} ${latest.title}` }).getAttribute('href')).toBe(latest.href)
  })

  it('介绍里列出四个栏目，并链接到对应页面', () => {
    mockFetchOnce(() => new Promise(() => {}))
    render(<MemoryRouter><About /></MemoryRouter>)
    const nav = within(screen.getByRole('navigation', { name: '浏览栏目' }))
    expect(nav.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/invest', '/ai', '/life', '/blog'])
    expect(screen.getByRole('link', { name: '读我的书' }).getAttribute('href')).toBe('/first-book')
    expect(screen.getByRole('link', { name: '《正念投资》目录' }).getAttribute('href')).toBe('/first-book/slow-is-fast')
  })

  it('最近五条更新可直接访问，展开另一条说明时收起上一条', () => {
    mockFetchOnce(() => new Promise(() => {}))
    render(<MemoryRouter><About /></MemoryRouter>)
    const list = within(screen.getByRole('region', { name: '最近更新' }))
    expect(list.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(SITE_UPDATES.slice(0, 5).map(u => u.href))
    const [first, second] = list.getAllByRole('button', { expanded: false })
    const detail = list.getByText(SITE_UPDATES[0].description)
    expect(first.getAttribute('aria-controls')).toBe(detail.id)
    expect(detail.hidden).toBe(true)
    fireEvent.click(first)
    expect(detail.hidden).toBe(false)
    fireEvent.click(second)
    expect(detail.hidden).toBe(true)
    expect(list.getByRole('button', { expanded: true })).toBe(second)
    fireEvent.click(second)
    expect(list.queryByRole('button', { expanded: true })).toBeNull()
  })

  it('窄屏名句可循环切换，收起全部后回到选中的句子', () => {
    mockFetchOnce(() => new Promise(() => {}))
    render(<MemoryRouter><About /></MemoryRouter>)
    const quotes = within(screen.getByRole('region', { name: '投资大师名句' }))
    const click = (name: string) => fireEvent.click(quotes.getByRole('button', { name }))
    expect(quotes.getByRole('blockquote').textContent).toContain(QUOTES[0].text)
    click('上一条名句')
    expect(quotes.getByRole('blockquote').textContent).toContain(QUOTES[QUOTES.length - 1].text)
    click('查看全部')
    expect(quotes.getAllByRole('blockquote')).toHaveLength(QUOTES.length)
    click('收起')
    expect(quotes.getByRole('blockquote').textContent).toContain(QUOTES[QUOTES.length - 1].text)
    click('下一条名句')
    expect(quotes.getByRole('blockquote').textContent).toContain(QUOTES[0].text)
  })

  it('主站保留留言和本机备份锚点', () => {
    mockFetchOnce(() => new Promise(() => {}))
    render(<MemoryRouter><About /></MemoryRouter>)
    expect(screen.getByRole('link', { name: '留言' }).getAttribute('href')).toBe('#about-comments')
    expect(screen.getByRole('heading', { level: 2, name: '留言' }).closest('#about-comments')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '评论内容' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '导出本机备份' }).closest('#local-backup')).toBeTruthy()
  })

  it('静态镜像的两个留言入口都指向主站，不请求镜像的留言接口', () => {
    vi.stubEnv('BASE_URL', '/BusinessWeb/')
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    render(<MemoryRouter><About /></MemoryRouter>)
    const links = screen.getAllByRole('link', { name: /留言/ })
    expect(links).toHaveLength(2)
    for (const link of links) expect(link.getAttribute('href')).toBe(`${SITE_ORIGIN}/about#about-comments`)
    expect(screen.queryByRole('textbox', { name: '评论内容' })).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })

  it('保留免责声明', () => {
    mockFetchOnce(() => new Promise(() => {}))
    render(<MemoryRouter><About /></MemoryRouter>)
    expect(screen.getByText(/不构成投资建议/)).toBeTruthy()
  })
})
