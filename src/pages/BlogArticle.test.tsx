import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BlogArticle from './BlogArticle'
import type { BlogEntry } from '../features/blog/catalog'
import { cloudPost, fakeCloudApi, PASSWORD } from '../features/blog/fakeCloudApi'
import type { BlogCloudApi } from '../features/blog/cloud'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear() })
const entry = (slug: string, category = '投资', status: BlogEntry['status'] = 'published'): BlogEntry => ({ slug, title: `标题${slug}`, summary: `摘要${slug}`, category, tags: [], publishedAt: slug === 'before' ? '2026-10-12' : slug === 'after' ? '2026-10-14' : '2026-10-13', updatedAt: '2026-10-14', file: `src/content/blog/posts/${slug}.md`, status })
const posts = [entry('before'), entry('current'), entry('after'), entry('draft', '投资', 'draft')]
const markdown = async () => '## 观察\n\n正文\n\n## 观察\n\n| 名称 | 值 |\n| --- | --- |\n| A | 1 |'
const emptyCloud = fakeCloudApi().api
const renderAt = (slug: string, cloudApi: BlogCloudApi = emptyCloud) => render(<MemoryRouter initialEntries={[`/blog/${slug}`]}><Routes><Route path="/blog/:slug" element={<BlogArticle entries={posts} markdownLoader={markdown} cloudApi={cloudApi} />} /></Routes></MemoryRouter>)

describe('BlogArticle', () => {
  it('renders metadata, body, matching table of contents and adjacent reading links', async () => {
    renderAt('current')
    expect(screen.getByRole('heading', { name: '标题current' })).toBeTruthy()
    expect(screen.getByText('摘要current')).toBeTruthy()
    expect(screen.getByText(/2026.*10.*13/)).toBeTruthy()
    expect(screen.getByText(/2026.*10.*14/)).toBeTruthy()
    await waitFor(() => expect(screen.getByText('正文')).toBeTruthy())
    expect(document.querySelector('#观察-2')).toBeTruthy()
    expect(document.querySelector('a[href="#观察-2"]')).toBeTruthy()
    expect(screen.getByRole('link', { name: /标题before/ }).getAttribute('href')).toBe('/blog/before')
    expect(screen.getByRole('link', { name: /标题after/ }).getAttribute('href')).toBe('/blog/after')
    expect(screen.getByRole('link', { name: /正念投资/ }).getAttribute('href')).toBe('/first-book')
  })
  it('返回列表沿用搜索、报告类型和显示方式，正文链接仍保持干净', async () => {
    const blogSearch = 'q=AI&tag=%E5%91%A8%E6%8A%A5&view=titles'
    render(<MemoryRouter initialEntries={[{ pathname: '/blog/current', state: { blogSearch } }]}>
      <Routes><Route path="/blog/:slug" element={<BlogArticle entries={posts} markdownLoader={markdown} cloudApi={emptyCloud} />} /></Routes>
    </MemoryRouter>)
    await screen.findByText('正文')
    expect(screen.getByRole('link', { name: '返回博客' }).getAttribute('href')).toBe(`/blog?${blogSearch}`)
    fireEvent.click(screen.getByRole('link', { name: /标题after/ }))
    await screen.findByRole('heading', { name: '标题after' })
    expect(screen.getByRole('link', { name: '返回博客' }).getAttribute('href')).toBe(`/blog?${blogSearch}`)
  })

  it('splits a weekly title into a date kicker and the theme inside one heading', async () => {
    const weekly = { ...entry('weekly'), title: '周报｜2026 年 12 月 21 日—25 日：美股上涨' }
    render(<MemoryRouter initialEntries={['/blog/weekly']}><Routes><Route path="/blog/:slug" element={<BlogArticle entries={[weekly]} markdownLoader={markdown} cloudApi={emptyCloud} />} /></Routes></MemoryRouter>)
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.textContent).toBe(weekly.title)
    expect(h1.querySelector('.blog-article-head__kicker')?.textContent).toBe('周报｜2026 年 12 月 21 日—25 日：')
    expect(screen.queryByText(/^更新/)).toBeTruthy()
    await waitFor(() => expect(screen.getByText('正文')).toBeTruthy())
  })
  it('copies the current link and reports success without Web Share', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderAt('current')
    fireEvent.click(screen.getByRole('button', { name: /分享文章/ }))
    await waitFor(() => expect(screen.getAllByRole('status').some(node => /链接已复制/.test(node.textContent || ''))).toBe(true))
    expect(writeText).toHaveBeenCalledOnce()
  })
  it('does not display unknown or draft slugs', async () => {
    const view = renderAt('unknown')
    expect(await screen.findByText('这一页走丢了')).toBeTruthy()
    view.unmount()
    renderAt('draft')
    expect(await screen.findByText('这一页走丢了')).toBeTruthy()
  })
  it('renders a public online post', async () => {
    renderAt('online-post', fakeCloudApi([cloudPost()]).api)
    expect(await screen.findByRole('heading', { name: '在线文章' })).toBeTruthy()
    expect(await screen.findByText('在线正文')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /编辑文章/ })).toBeNull()
  })
  it('a private online post is not found for visitors but readable and editable for the owner', async () => {
    const { api } = fakeCloudApi([cloudPost({ slug: 'secret', title: '私密笔记', visibility: 'private', publishedAt: null })])
    const view = renderAt('secret', api)
    expect(await screen.findByText('这一页走丢了')).toBeTruthy()
    view.unmount()
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    renderAt('secret', api)
    expect(await screen.findByRole('heading', { name: '私密笔记' })).toBeTruthy()
    expect(screen.getByText(/只有解锁编辑后可见/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /分享文章/ })).toBeNull()
    expect(screen.getByRole('link', { name: /编辑文章/ }).getAttribute('href')).toBe('/blog/secret/edit')
  })
  it('offers an accessible mobile contents toggle', async () => {
    renderAt('current')
    await waitFor(() => expect(screen.getByText('正文')).toBeTruthy())
    expect(screen.getByText('文章目录')).toBeTruthy()
    expect(document.querySelector('.blog-toc-mobile summary')).toBeTruthy()
  })

  it('a public online post becomes indexable with a canonical URL; a private one stays noindex', async () => {
    document.head.innerHTML = '<meta name="robots" content="noindex, nofollow">'
    const { api } = fakeCloudApi([cloudPost(), cloudPost({ id: '33333333-3333-4333-8333-333333333333', slug: 'secret', title: '私密笔记', visibility: 'private', publishedAt: null })])
    const view = renderAt('online-post', api)
    await screen.findByRole('heading', { name: '在线文章' })
    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]')).toBeNull())
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe('https://business-web-black.vercel.app/blog/online-post')
    expect(document.title).toMatch(/在线文章/)
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('在线摘要')
    view.unmount()
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    renderAt('secret', api)
    await screen.findByRole('heading', { name: '私密笔记' })
    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow'))
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
  })
})
