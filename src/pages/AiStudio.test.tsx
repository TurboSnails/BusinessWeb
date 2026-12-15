import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import AiStudio from './AiStudio'
import { LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, recommendedDirections } from '../data/aiLab'

afterEach(cleanup)

const wrap = () => render(<MemoryRouter><AiStudio /></MemoryRouter>)

describe('AiStudio', () => {
  it('可以从学习计划入口进入八周路线', () => {
    wrap()
    expect(screen.getByRole('link', { name: /AI 全栈 8 周学习路线/ }).getAttribute('href')).toBe('/ai/fullstack-roadmap')
  })
  it('页头：标题与统计', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 1, name: 'AI实验室' })).toBeTruthy()
    expect(screen.getByText(/作品 4 · 进行中 3 · 已停止 0/)).toBeTruthy()
  })

  it('可下载区提供 Suno 扩展 ZIP', () => {
    wrap()
    const link = screen.getByRole('link', { name: '下载 Suno 音乐下载器完整 ZIP' })
    expect(link.getAttribute('href')).toContain('downloads/suno-music-downloader.zip')
    expect(link.getAttribute('download')).toBe('suno-music-downloader.zip')
  })

  it('作品在 ss-focus 侧栏里，4 个链接', () => {
    const { container } = wrap()
    const focus = container.querySelector('#lab-works') as HTMLElement
    expect(focus).toBeTruthy()
    expect(within(focus).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(LAB_SHOWCASE.map(s => s.path))
    expect(container.querySelector('main')?.classList.contains('lab-page')).toBe(true)
  })

  it('推荐方向用卡片排列，顺序与数据排序一致', () => {
    wrap()
    const section = screen.getByRole('heading', { level: 2, name: /推荐方向/ }).closest('section') as HTMLElement
    // 只看折叠外的第一个 ss-grid
    const mainList = section.querySelector(':scope > .ss-grid') as HTMLElement
    const links = within(mainList).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(recommendedDirections().map(d => `/ai/${d.slug}`))
    // 第一行带匹配度信息
    expect(within(links[0]).getByLabelText('匹配度 5/5')).toBeTruthy()
  })

  it('不推荐组在折叠里，写明数量', () => {
    const { container } = wrap()
    const fold = container.querySelector('details.ss-fold') as HTMLDetailsElement
    expect(fold).toBeTruthy()
    expect(fold.open).toBe(false)
    const summary = fold.querySelector('summary') as HTMLElement
    expect(summary.textContent).toContain(`不推荐（${avoidedDirections().length}）`)
    expect(within(fold).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(
      avoidedDirections().map(d => `/ai/${d.slug}`)
    )
  })

  it('最后是实验规则', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 2, name: /实验规则/ })).toBeTruthy()
  })

  it('商业原理：主张和只盯一个数在外，五小块在折叠里，层级链接指向真实方向', () => {
    wrap()
    const section = screen.getByRole('heading', { level: 2, name: /商业原理/ }).closest('section') as HTMLElement
    // statement 在引言里
    expect(within(section).getByText(LAB_PRINCIPLE.statement)).toBeTruthy()
    expect(within(section).getByText(LAB_PRINCIPLE.caveat)).toBeTruthy()
    // 层级链接在折叠内
    const fold = section.querySelector('details.ss-fold') as HTMLDetailsElement
    expect(fold).toBeTruthy()
    const slugs = LAB_PRINCIPLE.layers.flatMap(l => l.directions)
    expect(within(fold).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(slugs.map(s => `/ai/${s}`))
  })

  it('作品排在推荐方向之前', () => {
    wrap()
    const works = screen.getByRole('heading', { level: 2, name: /作品/ })
    const dirs = screen.getByRole('heading', { level: 2, name: /推荐方向/ })
    expect(works.compareDocumentPosition(dirs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('七个锚点 id 都在页面里', () => {
    const { container } = wrap()
    const ids = ['lab-works', 'lab-directions', 'lab-skills', 'lab-learning', 'lab-principle', 'lab-ask', 'lab-rules']
    for (const id of ids) {
      expect(container.querySelector(`#${id}`)).toBeTruthy()
    }
  })
})
