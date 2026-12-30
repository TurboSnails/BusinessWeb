import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AiStudio from './AiStudio'
import { LAB_DIRECTIONS, LAB_PRINCIPLE, LAB_SHOWCASE, avoidedDirections, recommendedDirections } from '../data/aiLab'

afterEach(() => { cleanup(); vi.unstubAllEnvs() })

const wrap = () => render(<MemoryRouter><AiStudio /></MemoryRouter>)

describe('AiStudio', () => {
  it('页头可以直达工具下载和八周路线，保留原有学习计划入口', () => {
    const { container } = wrap()
    const hero = within(container.querySelector('header')!)
    expect(hero.getByRole('link', { name: '下载工具' }).getAttribute('href')).toBe('#lab-skills')
    expect(hero.getByRole('link', { name: '8 周学习路线' }).getAttribute('href')).toBe('/ai/fullstack-roadmap')
    expect(screen.getByRole('link', { name: /AI 全栈 8 周学习路线/ }).getAttribute('href')).toBe('/ai/fullstack-roadmap')
  })
  it('页头：标题与统计', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 1, name: 'AI实验室' })).toBeTruthy()
    const running = LAB_DIRECTIONS.filter(d => d.status === '进行中').length
    expect(screen.getByText(`${running} 个方向进行中 · ${LAB_SHOWCASE.length} 个作品 · ${LAB_DIRECTIONS.length} 个实验方向`)).toBeTruthy()
    expect(screen.queryByText(/已停止/)).toBeNull()
  })

  it('可下载区提供 Suno 扩展与 dev-team ZIP', () => {
    const { container } = wrap()
    const downloads = container.querySelector('#lab-skills') as HTMLElement
    const link = within(downloads).getByRole('link', { name: '下载扩展 ZIP（Suno 音乐下载器）' })
    expect(link.getAttribute('href')).toContain('downloads/suno-music-downloader.zip')
    expect(link.getAttribute('download')).toBe('suno-music-downloader.zip')
    const devTeam = within(downloads).getByRole('link', { name: '下载 dev-team ZIP（Orca 开发团队）' })
    expect(devTeam.getAttribute('href')).toContain('ai-skills/dev-team.zip')
    expect(devTeam.getAttribute('download')).toBe('dev-team.zip')
    for (const button of [link, devTeam]) expect(button.getAttribute('aria-label')).toContain(button.textContent!.trim())
  })

  it('作品区按展示顺序列出 4 个链接', () => {
    const { container } = wrap()
    const works = container.querySelector('#lab-works .alh-works') as HTMLElement
    expect(works).toBeTruthy()
    expect(within(works).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(LAB_SHOWCASE.map(s => s.path))
    expect(container.querySelector('main')?.classList.contains('lab-page')).toBe(true)
  })

  it('正在做按最近日志倒序，只列进行中的方向，带每周时间', () => {
    const { container } = wrap()
    const now = container.querySelector('#lab-now') as HTMLElement
    const running = recommendedDirections().filter(d => d.status === '进行中')
    expect(running.length).toBeGreaterThan(0)
    const links = within(now).getAllByRole('link')
    const dates = links.map(a => a.querySelector('time')?.dateTime)
    expect(dates).toEqual([...dates].sort().reverse())
    expect(links).toHaveLength(running.length)
    running.forEach(d => {
      // 取日期最新的一条，而不是数组第一条
      const latest = [...d.logs].sort((a, b) => b.date.localeCompare(a.date))[0]
      const link = links.find(a => a.getAttribute('href') === `/ai/${d.slug}`)!
      expect(latest).toBeTruthy()
      expect(within(link).getByText(`每周 ${d.hoursPerWeek} 小时`)).toBeTruthy()
      expect(within(link).getByText(latest.date)).toBeTruthy()
      expect(within(link).getByText(latest.did)).toBeTruthy()
    })
  })

  it('简介显示匹配度和理由，切回日志时项目次序和链接保持不变', () => {
    const { container } = wrap()
    const now = container.querySelector('#lab-now')!
    const links = () => [...now.querySelectorAll('a')].map(a => a.getAttribute('href'))
    const initial = links()
    const group = within(screen.getByRole('group', { name: '实验信息' }))
    fireEvent.click(group.getByRole('button', { name: '简介' }))
    expect(group.getByRole('button', { name: '简介', pressed: true })).toBeTruthy()
    expect(now.querySelector('time')).toBeNull()
    for (const d of recommendedDirections().filter(d => d.status === '进行中')) {
      const link = now.querySelector<HTMLElement>(`a[href="/ai/${d.slug}"]`)!
      expect(link.textContent).toContain(d.reason)
      expect(within(link).getByLabelText(`匹配度 ${d.fit}/5`)).toBeTruthy()
    }
    expect(links()).toEqual(initial)
    fireEvent.click(group.getByRole('button', { name: '日志' }))
    expect(group.getByRole('button', { name: '日志', pressed: true })).toBeTruthy()
    expect(now.querySelectorAll('time')).toHaveLength(initial.length)
    expect(links()).toEqual(initial)
  })

  it('候选方向：进行中之外的推荐方向按数据排序成行，带匹配度和状态', () => {
    wrap()
    const section = screen.getByRole('heading', { level: 2, name: /候选方向/ }).closest('section') as HTMLElement
    const mainList = section.querySelector('.pf-body > .alh-rows') as HTMLElement
    const links = within(mainList).getAllByRole('link')
    const candidates = recommendedDirections().filter(d => d.status !== '进行中')
    expect(links.map(a => a.getAttribute('href'))).toEqual(candidates.map(d => `/ai/${d.slug}`))
    expect(within(links[0]).getByLabelText(`匹配度 ${candidates[0].fit}/5`)).toBeTruthy()
    expect(within(links[0]).getByText(candidates[0].status)).toBeTruthy()
  })

  it('正在做 + 候选方向合起来就是全部推荐方向，不重不漏', () => {
    const { container } = wrap()
    const hrefs = [
      ...within(container.querySelector('#lab-now') as HTMLElement).getAllByRole('link'),
      ...within(container.querySelector('#lab-directions .pf-body > .alh-rows') as HTMLElement).getAllByRole('link'),
    ].map(a => a.getAttribute('href'))
    expect([...hrefs].sort()).toEqual(recommendedDirections().map(d => `/ai/${d.slug}`).sort())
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

  it('实验规则在商业原理旁边，逐关验证直接展开显示', () => {
    const { container } = wrap()
    expect(screen.getByRole('heading', { level: 3, name: /实验规则/ })).toBeTruthy()
    const rules = container.querySelector('#lab-principle #lab-rules') as HTMLElement
    expect(rules).toBeTruthy()
    const gates = within(rules).getByRole('list', { name: '逐关验证' })
    expect(within(gates).getAllByRole('listitem')).toHaveLength(LAB_PRINCIPLE.gates.length)
  })

  it('商业原理：主张和只盯一个数在外，四小块在折叠里，层级链接指向真实方向', () => {
    wrap()
    const section = screen.getByRole('heading', { level: 2, name: /商业原理/ }).closest('section') as HTMLElement
    expect(within(section).getByText(LAB_PRINCIPLE.statement)).toBeTruthy()
    expect(within(section).getByText(LAB_PRINCIPLE.caveat)).toBeTruthy()
    const fold = section.querySelector('details.ss-fold') as HTMLDetailsElement
    expect(fold).toBeTruthy()
    for (const name of ['我的本钱', '价值怎样变成收入', '三层结构', '六条规矩']) {
      expect(within(fold).getByRole('heading', { level: 3, name })).toBeTruthy()
    }
    const slugs = LAB_PRINCIPLE.layers.flatMap(l => l.directions)
    expect(within(fold).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(slugs.map(s => `/ai/${s}`))
  })

  it('分区顺序：正在做 → 作品与下载 → 方向 → 原理与规则，目录在正在做前且顺序一致', () => {
    const { container } = wrap()
    const hasAsk = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY)
    const ids = ['lab-now', 'lab-works', 'lab-skills', 'lab-learning', 'lab-directions', 'lab-principle', 'lab-rules', ...(hasAsk ? ['lab-ask'] : [])]
    expect(Array.from(container.querySelectorAll('main section[id]')).map(el => el.id)).toEqual(ids)
    const toc = screen.getByRole('navigation', { name: 'AI实验室页内目录' })
    const tocIds = ['lab-now', 'lab-works', 'lab-directions', 'lab-principle', ...(hasAsk ? ['lab-ask'] : [])]
    expect(within(toc).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(tocIds.map(id => `#${id}`))
    expect(toc.compareDocumentPosition(container.querySelector('#lab-now') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('实验、作品和学习入口始终展开，窄屏上的候选方向和规则可折叠', () => {
    const { container } = wrap()
    for (const id of ['lab-now', 'lab-works', 'lab-learning', 'lab-skills']) {
      expect(container.querySelector(`#${id}`)!.closest('details')).toBeNull()
    }
    const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds.length).toBeGreaterThanOrEqual(2)
    expect(folds.some(f => f.open)).toBe(false)
    fireEvent.click(folds[0].querySelector('summary')!)
    expect(folds[0].open).toBe(true)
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
    expect(screen.queryByRole('link', { name: '试问 AI' })).toBeNull()
  })

  it('已配置 Supabase：试问 AI 位于原理与规则之后，目录同步出现', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
    const { container } = wrap()
    const ids = Array.from(container.querySelectorAll('main section[id]')).map(el => el.id)
    expect(ids.indexOf('lab-ask')).toBe(ids.indexOf('lab-rules') + 1)
    expect(screen.getByRole('link', { name: '试问 AI' }).getAttribute('href')).toBe('#lab-ask')
  })

  it('页头按钮指向页内真实锚点', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
    const { container } = wrap()
    for (const id of ['lab-now', 'lab-works', 'lab-directions', 'lab-skills', 'lab-learning', 'lab-principle', 'lab-ask', 'lab-rules']) {
      expect(container.querySelector(`#${id}`)).toBeTruthy()
    }
    for (const a of Array.from(container.querySelectorAll('a[href^="#"]'))) {
      expect(container.querySelector(a.getAttribute('href')!)).toBeTruthy()
    }
  })
})
