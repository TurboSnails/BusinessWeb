import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AiStudio from './AiStudio'
import { LAB_DIRECTIONS, LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, recommendedDirections } from '../data/aiLab'

afterEach(() => { cleanup(); vi.unstubAllEnvs() })

const wrap = () => render(<MemoryRouter><AiStudio /></MemoryRouter>)

describe('AiStudio', () => {
  it('可以从学习计划入口进入八周路线', () => {
    wrap()
    expect(screen.getByRole('link', { name: /AI 全栈 8 周学习路线/ }).getAttribute('href')).toBe('/ai/fullstack-roadmap')
  })
  it('页头：标题与统计', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 1, name: 'AI实验室' })).toBeTruthy()
    expect(screen.getByText(`${LAB_SHOWCASE.length} 个作品 · ${LAB_DIRECTIONS.length} 个实验方向`)).toBeTruthy()
    expect(screen.queryByText(/已停止/)).toBeNull()
  })

  it('可下载区提供 Suno 扩展 ZIP', () => {
    wrap()
    const link = screen.getByRole('link', { name: '下载 Suno 音乐下载器完整 ZIP' })
    expect(link.getAttribute('href')).toContain('downloads/suno-music-downloader.zip')
    expect(link.getAttribute('download')).toBe('suno-music-downloader.zip')
  })

  it('作品区按展示顺序列出 4 个链接', () => {
    const { container } = wrap()
    const focus = container.querySelector('#lab-works') as HTMLElement
    expect(focus).toBeTruthy()
    expect(within(focus).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(LAB_SHOWCASE.map(s => s.path))
    expect(container.querySelector('main')?.classList.contains('lab-page')).toBe(true)
  })

  it('推荐方向用卡片排列，顺序与数据排序一致', () => {
    wrap()
    const section = screen.getByRole('heading', { level: 2, name: /实验方向/ }).closest('section') as HTMLElement
    // 只看折叠外的第一个 ss-grid
    const mainList = section.querySelector(':scope > .ss-grid') as HTMLElement
    const links = within(mainList).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(recommendedDirections().map(d => `/ai/${d.slug}`))
    // 第一行带匹配度信息
    expect(within(links[0]).getByLabelText('匹配度 5/5')).toBeTruthy()
  })

  it('不推荐组在折叠里，写明数量', () => {
    const { container } = wrap()
    const fold = container.querySelector('#lab-directions details.ss-fold') as HTMLDetailsElement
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

  it('分区顺序：作品 → 下载 → 学习 → 方向 → 原理 → 规则，目录在作品前且顺序一致', () => {
    const { container } = wrap()
    const ids = ['lab-works', 'lab-skills', 'lab-learning', 'lab-directions', 'lab-principle', ...(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY ? ['lab-ask'] : []), 'lab-rules']
    expect(Array.from(container.querySelectorAll('main section[id]')).map(el => el.id)).toEqual(ids)
    const toc = container.querySelector('nav.lab-toc') as HTMLElement
    expect(within(toc).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(ids.map(id => `#${id}`))
    expect(toc.compareDocumentPosition(container.querySelector('#lab-works') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('方向排序说明匹配的是作者自身条件', () => {
    wrap()
    expect(screen.getByText(/按我的技能和时间排序/)).toBeTruthy()
  })

  it('未配置 Supabase：不显示试问 AI 的标题和目录项', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
    const { container } = wrap()
    expect(container.querySelector('#lab-ask')).toBeNull()
    expect(screen.queryByRole('heading', { name: '试问 AI' })).toBeNull()
    expect(screen.queryByRole('link', { name: '试问' })).toBeNull()
  })

  it('已配置 Supabase：试问 AI 位于原理之后、规则之前，目录同步出现', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
    const { container } = wrap()
    const ids = Array.from(container.querySelectorAll('main section[id]')).map(el => el.id)
    expect(ids.indexOf('lab-ask')).toBe(ids.indexOf('lab-principle') + 1)
    expect(ids.indexOf('lab-rules')).toBe(ids.indexOf('lab-ask') + 1)
    expect(screen.getByRole('link', { name: '试问' }).getAttribute('href')).toBe('#lab-ask')
  })

  it('七个锚点 id 都在页面里（试问 AI 需配置）', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
    const { container } = wrap()
    const ids = ['lab-works', 'lab-directions', 'lab-skills', 'lab-learning', 'lab-principle', 'lab-ask', 'lab-rules']
    for (const id of ids) {
      expect(container.querySelector(`#${id}`)).toBeTruthy()
    }
  })
})
