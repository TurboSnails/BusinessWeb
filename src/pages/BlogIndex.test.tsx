import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import BlogIndex from './BlogIndex'
import type { BlogEntry } from '../features/blog/catalog'
import { cloudPost, fakeCloudApi, PASSWORD } from '../features/blog/fakeCloudApi'
import type { BlogCloudApi } from '../features/blog/cloud'

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear() })
const entries: BlogEntry[] = [
  { slug: 'invest', title: '投资规则', summary: '慢慢投资', category: '投资', tags: ['规则'], publishedAt: '2026-10-13', status: 'published', file: 'src/content/blog/posts/invest.md' },
  { slug: 'ai', title: 'AI 工作流', summary: '写代码', category: 'AI', tags: ['工具'], publishedAt: '2026-10-12', status: 'published', file: 'src/content/blog/posts/ai.md' },
]
const emptyCloud = fakeCloudApi().api
function Where(): JSX.Element { const location = useLocation(); return <output data-testid="where">{location.pathname + location.hash}</output> }
const renderAt = (url = '/blog', posts = entries, cloudApi: BlogCloudApi = emptyCloud) => render(<MemoryRouter initialEntries={[url]}><Where /><Routes><Route path="/blog" element={<BlogIndex entries={posts} cloudApi={cloudApi} />} /><Route path="/blog/write" element={<p>口令页</p>} /></Routes></MemoryRouter>)

describe('BlogIndex', () => {
  it('shows published article title, summary and date with a working article link', () => {
    renderAt()
    expect(screen.getByRole('link', { name: /投资规则/ }).getAttribute('href')).toBe('/blog/invest')
    expect(screen.getByText('慢慢投资')).toBeTruthy()
    expect(screen.getByText('13')).toBeTruthy()
  })
  it('周报列表先读安排和日期，再读市场消息', () => {
    renderAt('/blog', [{ ...entries[0], tags: ['周报'], summary: '股价涨了。按月调整的那笔钱这周不用动，3 月 8 日中午前后看结果。' }])
    expect(screen.getByText(/想看本周安排/)).toBeTruthy()
    expect(screen.getByRole('article').querySelector('p')?.textContent).toBe('按本站方案，按月调整的那笔钱这周不用动。北京时间 3 月 8 日中午前后，再看下个月的结果。股价涨了。')
  })

  it('restores combined search and category filters from the URL, and can reset no-match state', () => {
    renderAt('/blog?category=AI&q=不存在')
    expect(screen.queryByText('投资规则')).toBeNull()
    expect(screen.getByText(/没有找到/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清空筛选' }))
    expect(screen.getByText('投资规则')).toBeTruthy()
    expect(screen.getByText('AI 工作流')).toBeTruthy()
  })
  it('filters by search and category together', () => {
    renderAt('/blog?category=投资&q=慢慢')
    expect(screen.getByText('投资规则')).toBeTruthy()
    expect(screen.queryByText('AI 工作流')).toBeNull()
  })
  it('points to existing book and AI pages when there are no public posts', async () => {
    renderAt('/blog', [])
    expect((await screen.findByRole('link', { name: /我的书/ })).getAttribute('href')).toBe('/first-book')
    expect(screen.getByRole('heading', { name: '还没有公开文章' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '一人公司笔记' }).getAttribute('href')).toBe('/life/one-person-company')
    expect(screen.getByRole('link', { name: /AI 实验室/ }).getAttribute('href')).toBe('/ai')
  })

  it('在线服务不可用时不把加载失败写成没有文章', async () => {
    renderAt('/blog', [], { ...emptyCloud, list: async () => { throw new Error('offline') } })
    expect(await screen.findByRole('heading', { name: '暂时无法加载在线文章' })).toBeTruthy()
    expect(screen.queryByText('还没有公开文章')).toBeNull()
  })
  it('merges public online posts; private ones stay hidden from visitors', async () => {
    const { api } = fakeCloudApi([cloudPost(), cloudPost({ id: '33333333-3333-4333-8333-333333333333', slug: 'secret', title: '私密笔记', visibility: 'private', publishedAt: null })])
    renderAt('/blog', entries, api)
    expect((await screen.findByRole('link', { name: /在线文章/ })).getAttribute('href')).toBe('/blog/online-post')
    expect(screen.queryByText('私密笔记')).toBeNull()
    expect(screen.queryByRole('link', { name: /写文章/ })).toBeNull()
  })
  it('visitors see no edit entry at all', async () => {
    const { api } = fakeCloudApi([cloudPost()])
    renderAt('/blog', entries, api)
    await screen.findByRole('link', { name: /在线文章/ })
    expect(screen.queryByRole('button', { name: /编辑|解锁/ })).toBeNull()
    expect(screen.queryByPlaceholderText('输入编辑口令')).toBeNull()
    expect(screen.queryByRole('link', { name: /写文章|编辑/ })).toBeNull()
  })
  it('after unlocking, the owner sees private posts, write and edit links, and can lock again', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api } = fakeCloudApi([cloudPost(), cloudPost({ id: '33333333-3333-4333-8333-333333333333', slug: 'secret', title: '私密笔记', visibility: 'private', publishedAt: null })])
    renderAt('/blog', entries, api)
    expect(await screen.findByText('私密笔记')).toBeTruthy()
    expect(screen.getByRole('link', { name: /写文章/ }).getAttribute('href')).toBe('/blog/write')
    expect(screen.getByRole('link', { name: '编辑「私密笔记」' }).getAttribute('href')).toBe('/blog/secret/edit')
    fireEvent.click(screen.getByRole('button', { name: /锁定/ }))
    await waitFor(() => expect(screen.queryByText('私密笔记')).toBeNull())
    expect(screen.queryByRole('link', { name: /写文章/ })).toBeNull()
    expect(sessionStorage.getItem('blog-edit-token')).toBeNull()
  })
  it('a stale password is dropped and the page falls back to the visitor view', async () => {
    sessionStorage.setItem('blog-edit-token', 'wrong-password')
    const { api } = fakeCloudApi([cloudPost()])
    renderAt('/blog', entries, api)
    expect(await screen.findByRole('link', { name: /在线文章/ })).toBeTruthy()
    await waitFor(() => expect(sessionStorage.getItem('blog-edit-token')).toBeNull())
    expect(screen.queryByRole('link', { name: /写文章/ })).toBeNull()
  })

  it('a device that has unlocked before shows an unlock entry even when locked', async () => {
    localStorage.setItem('blog-owner-device', '1')
    renderAt('/blog', entries, fakeCloudApi([cloudPost()]).api)
    await screen.findByRole('link', { name: /在线文章/ })
    expect(screen.getByRole('link', { name: /解锁编辑/ }).getAttribute('href')).toBe('/blog/write#unlock')
    expect(screen.queryByRole('link', { name: /写文章/ })).toBeNull()
  })
  it('tapping the eyebrow five times quickly opens the unlock page on a new device', async () => {
    renderAt('/blog', entries)
    const eyebrow = screen.getAllByText('手记').find(el => el.closest('[aria-hidden="true"]') === null)!
    for (let i = 0; i < 4; i++) fireEvent.click(eyebrow)
    expect(screen.getByTestId('where').textContent).toBe('/blog')
    fireEvent.click(eyebrow)
    expect(screen.getByTestId('where').textContent).toBe('/blog/write#unlock')
  })
})
