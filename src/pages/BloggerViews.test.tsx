import React from 'react'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BloggerViews from './BloggerViews'
import BloggerViewDetail from './BloggerViewDetail'
import { BLOGGER_VIEWS } from '../data/bloggerViews'
import { resolveSeo } from '../utils/seo'

afterEach(cleanup)

const renderDetail = (slug: string, suffix = '') => render(
  <MemoryRouter initialEntries={[`/invest/blogger-views/${slug}${suffix}`]}>
    <Routes><Route path="/invest/blogger-views/:slug" element={<BloggerViewDetail />} /></Routes>
  </MemoryRouter>,
)

describe('博主观点整理', () => {
  it('列表页列出每位博主并链接到各自的详情页，带「不是本站方法」的说明', () => {
    render(<MemoryRouter><BloggerViews /></MemoryRouter>)
    expect(screen.getByRole('note').textContent).toContain('不是本站的方法')
    expect(screen.getByText(/本站没有核实他们的身份和成绩/)).toBeTruthy()
    expect(screen.getByText(/《操盘手》系列。它讲怎么看股价和成交量/)).toBeTruthy()
    expect(screen.queryByText(/持牌投顾账号|现在每天一条/)).toBeNull()
    for (const view of BLOGGER_VIEWS) {
      expect(screen.getByRole('link', { name: new RegExp(view.name.replace(/[()（）]/g, '.')) }).getAttribute('href')).toBe(`/invest/blogger-views/${view.slug}`)
    }
  })

  it.each(BLOGGER_VIEWS.map(view => [view.slug, view] as const))('详情页 %s 渲染正文、目录和说明', (slug, view) => {
    renderDetail(slug)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(view.name)
    expect(screen.getByRole('note').textContent).toContain('不构成投资建议')
    const toc = screen.getByRole('navigation', { name: '本页目录' })
    expect(toc.querySelectorAll('a').length).toBeGreaterThan(2)
    for (const a of toc.querySelectorAll('a')) expect(document.getElementById(a.getAttribute('href')!.split('#')[1])).not.toBeNull()
    // 目录按总览 / 原文主题 / 反证与复盘分组
    for (const g of ['总览', '原文主题', '反证与复盘']) expect(within(toc).getByRole('heading', { name: new RegExp(g) })).toBeTruthy()
    // 每条技术思路都标了出处：正文里有指向具体视频的链接，且在新窗口打开
    const videoLinks = document.querySelectorAll('article a[href^="https://www.douyin.com/video/"]')
    expect(videoLinks.length).toBeGreaterThan(50)
    expect(videoLinks[0].getAttribute('target')).toBe('_blank')
    // 正文里不出现只在整理者电脑上才有意义的路径
    expect(document.querySelector('article')!.textContent).not.toMatch(/transcripts\/|videos\/|\/Users\//)
  })

  const SLUG = 'xinfa-sidao'
  const visible = () => [...document.querySelectorAll<HTMLElement>('.bv-chapter')].filter(el => !el.hidden)

  it('不带锚点时只显示目录，所有章节原文仍在页面里（收起）', () => {
    renderDetail(SLUG)
    expect(visible()).toHaveLength(0)
    expect(document.querySelectorAll('.bv-chapter').length).toBeGreaterThan(10)
    expect(document.getElementById('blogger-view-section-1')).not.toBeNull()
    expect(screen.getByRole('link', { name: /展开全文/ }).getAttribute('href')).toContain('view=full')
    // 稿件说明（依据、核实范围、风险提醒）在目录页直接展开
    expect(document.querySelector('.bv-preamble')?.hasAttribute('open')).toBe(true)
  })

  it('旧深链 #blogger-view-section-N 直接打开对应章，并提供上/下章与返回目录', () => {
    renderDetail(SLUG, '#blogger-view-section-4')
    const open = visible()
    expect(open).toHaveLength(1)
    expect(open[0].querySelector('h2')!.id).toBe('blogger-view-section-4')
    expect(screen.getAllByText(/第 4 \/ \d+ 章/).length).toBe(1)
    expect(screen.getAllByRole('link', { name: /上一章/ })[0].getAttribute('href')).toContain('#blogger-view-section-3')
    expect(screen.getAllByRole('link', { name: /下一章/ })[0].getAttribute('href')).toContain('#blogger-view-section-5')
    expect(screen.getAllByRole('link', { name: /返回目录/ }).length).toBeGreaterThan(0)
  })

  it('点上一章 / 下一章 / 返回目录切换内容', () => {
    renderDetail(SLUG, '#blogger-view-section-4')
    fireEvent.click(screen.getAllByRole('link', { name: /下一章/ })[0])
    expect(visible().map(el => el.querySelector('h2')!.id)).toEqual(['blogger-view-section-5'])
    fireEvent.click(screen.getAllByRole('link', { name: /返回目录/ })[0])
    expect(visible()).toHaveLength(0)
    expect(document.activeElement?.getAttribute('href')).toContain('#blogger-view-section-5')
  })

  it('指向小节（h3）的锚点会打开它所在的章', () => {
    renderDetail(SLUG, '#blogger-view-item-1')
    const open = visible()
    expect(open).toHaveLength(1)
    expect(open[0].querySelector('#blogger-view-item-1')).not.toBeNull()
  })

  it('?view=full 展开全文：每章都可见，正文不丢', () => {
    renderDetail(SLUG, '?view=full')
    expect(visible().length).toBe(document.querySelectorAll('.bv-chapter').length)
    expect(screen.getByRole('link', { name: '收起为分章阅读' })).toBeTruthy()
  })

  // jsdom 没有布局：用 mock 的 top 表示各标题相对视口顶部的位置
  const placeTops = (tops: Record<string, number>) => {
    for (const [id, top] of Object.entries(tops)) {
      const el = document.getElementById(id)!
      el.getBoundingClientRect = () => ({ top, bottom: top + 20, left: 0, right: 0, width: 0, height: 20, x: 0, y: top, toJSON: () => ({}) })
    }
  }

  it.each(['', '#blogger-view-item-17'])('在全文说明区收起时进入第一章，忽略旧锚点 %s', hash => {
    renderDetail(SLUG, '?view=full' + hash)
    document.querySelectorAll('[id^="blogger-view-"]').forEach(el => placeTops({ [el.id]: 9999 }))
    fireEvent.click(screen.getByRole('link', { name: '收起为分章阅读' }))
    expect(visible()).toHaveLength(1)
    expect(visible()[0].querySelector('#blogger-view-section-1')).toBeTruthy()
  })

  it('从第五章展开全文时重新定位原章，即使锚点没有改变', () => {
    renderDetail(SLUG, '#blogger-view-section-5')
    const heading = document.getElementById('blogger-view-section-5')!
    heading.scrollIntoView = vi.fn()
    placeTops({ 'blogger-view-section-5': 10 })
    window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
    fireEvent.click(screen.getByRole('link', { name: '展开全文' }))
    expect(visible().length).toBeGreaterThan(5)
    expect(window.scrollBy).toHaveBeenCalled()
  })

  it('展开全文保留当前可见小节，不退回章头，收起后仍在该小节所在章', () => {
    renderDetail(SLUG, '#blogger-view-item-17')
    const item = document.getElementById('blogger-view-item-17')!
    const chapterId = item.closest('.bv-chapter')!.querySelector('h2')!.id
    document.querySelectorAll('[id^="blogger-view-"]').forEach(el => placeTops({ [el.id]: 9999 }))
    placeTops({ 'blogger-view-item-17': 119 })
    vi.spyOn(document.querySelector('.bv-bar')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 56, 375, 46))
    window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
    const expand = screen.getByRole('link', { name: '展开全文' })
    fireEvent.click(expand)
    expect(screen.getByRole('link', { name: '收起为分章阅读' })).toBeTruthy()
    expect(window.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    // 键盘（detail=0）切换：焦点留在同位置的切换链接
    fireEvent.click(screen.getByRole('link', { name: '收起为分章阅读' }), { detail: 0 })
    expect(visible()).toHaveLength(1)
    expect(visible()[0].querySelector('#' + chapterId)).not.toBeNull()
    expect(document.activeElement?.textContent).toBe('展开全文')
  })

  it('重选当前章：地址不变也会重新定位', () => {
    renderDetail(SLUG, '#blogger-view-section-5')
    const heading = document.getElementById('blogger-view-section-5')!
    heading.scrollIntoView = vi.fn()
    fireEvent.click(screen.getByText('切换章节'))
    fireEvent(screen.getByText('切换章节').closest('details')!, new Event('toggle'))
    const link = document.querySelector('.bv-catalog a[href$="#blogger-view-section-5"]') as HTMLElement
    fireEvent.click(link)
    expect(heading.scrollIntoView).toHaveBeenCalled()
  })

  it('无效锚点退回目录', () => {
    renderDetail(SLUG, '#blogger-view-section-999')
    expect(visible()).toHaveLength(0)
  })

  it('slug 互不重复，正文都以一级标题开头', () => {
    expect(new Set(BLOGGER_VIEWS.map(v => v.slug)).size).toBe(BLOGGER_VIEWS.length)
    for (const view of BLOGGER_VIEWS) expect(view.markdown.startsWith('# '), view.slug).toBe(true)
  })

  it('未登记的 slug 显示 404', () => {
    renderDetail('no-such-blogger')
    expect(screen.queryByRole('navigation', { name: '本页目录' })).toBeNull()
  })

  it('列表页和详情页都不让搜索引擎收录', () => {
    expect(resolveSeo('/invest/blogger-views').noindex).toBe(true)
    expect(resolveSeo('/invest/blogger-views/xinfa-sidao').noindex).toBe(true)
  })
})
