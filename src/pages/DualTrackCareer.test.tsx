import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import DualTrackCareer from './DualTrackCareer'
import LifeLab from './LifeLab'
import { DIRECTIONS, EXIT_RULES, INCOME_GOALS, INCOME_REALITY, JOB_CONDITIONS, LEARN_LINKS, PHASES, PORTFOLIO, ROLES, STEPS, TWELVE_WEEKS, WORK_USES } from '../data/dualTrack'
import { OPPORTUNITIES } from '../data/opportunities'

afterEach(cleanup)

const renderPage = () => render(<MemoryRouter><DualTrackCareer /></MemoryRouter>)
const rows = (id: string): number => within(screen.getByTestId(id)).getAllByRole('row').length

describe('自由之路 · 回国后的双线发展', () => {
  it('第一屏说清：还没开始、只是建议、先投简历再学', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '回国后的双线发展' })).toBeTruthy()
    const card = screen.getByTestId('dt-card').textContent
    expect(card).toContain('还没开始')
    expect(card).toContain('投 10 份简历，再决定学什么')
    expect(card).toContain('现在还没定')
    expect(screen.getByRole('link', { name: /自由之路/ }).getAttribute('href')).toBe('/life')
  })

  it('每个方向都写了查到什么、最大的疑问、看到什么继续和停', () => {
    renderPage()
    expect(rows('dt-directions')).toBe(DIRECTIONS.length + 1)
    for (const d of DIRECTIONS) {
      const row = screen.getByRole('rowheader', { name: new RegExp(d.name) }).closest('tr')!.textContent
      for (const t of [d.seen, d.doubt, d.go, d.stop]) expect(row).toContain(t)
      expect(d.place).toMatch(/建议/)
      if (!d.sources.length) expect(row).toContain('没有可公开的来源')
    }
    expect(within(screen.getByTestId('dt-steps-list')).getAllByRole('listitem')).toHaveLength(STEPS.length)
  })

  it('三个作品就是「找生意」页的三个练习，名字对得上', () => {
    renderPage()
    expect(WORK_USES.map(w => w.name)).toEqual(OPPORTUNITIES.practice.steps.map(s => s.name))
    const table = screen.getByTestId('dt-works-table').textContent
    for (const s of OPPORTUNITIES.practice.steps) expect(table).toContain(s.pass)
    expect(screen.getByRole('link', { name: /三个练习/ }).getAttribute('href')).toBe('/life/opportunities#opp-practice')
  })

  it('路线、底线和原计划完整列出', () => {
    renderPage()
    expect(rows('dt-months-table')).toBe(PHASES.length + 1)
    expect(rows('dt-income-table')).toBe(INCOME_GOALS.length + 1)
    expect(JOB_CONDITIONS).toHaveLength(6)
    expect(within(screen.getByTestId('dt-exit')).getAllByRole('listitem')).toHaveLength(EXIT_RULES.length)
    expect(rows('dt-roles-table')).toBe(ROLES.length + 1)
    expect(rows('dt-weeks-table')).toBe(TWELVE_WEEKS.length + 1)
    expect(rows('dt-portfolio-table')).toBe(PORTFOLIO.length + 1)
    for (const id of ['dt-roles', 'dt-weeks', 'dt-portfolio']) expect(document.getElementById(id)?.closest('#dt-old')).toBeTruthy()
  })

  it('外链都是安全的 https；家庭收支数字不出现在公开页', () => {
    const { container } = renderPage()
    const links = [...container.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')]
    const urls = [...DIRECTIONS.flatMap(d => d.sources), INCOME_REALITY.source, ...LEARN_LINKS].map(s => s.url)
    expect(links.map(a => a.getAttribute('href')).sort()).toEqual([...urls].sort())
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\//)
      expect(a.getAttribute('rel')).toContain('noopener')
    }
    expect(container.textContent).not.toContain('配偶')
    expect(container.textContent).not.toContain('20 万')
  })

  it('自由之路首页有入口', () => {
    render(<MemoryRouter><LifeLab /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /查到什么、先做什么/ }).getAttribute('href')).toBe('/life/dual-track')
  })

  it('三个方向先铺开，其余章节在手机上收着、能点开', () => {
    const { container } = renderPage()
    const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds.filter(f => f.open).map(f => f.parentElement?.id)).toEqual(['dt-market'])
    const fold = container.querySelector<HTMLDetailsElement>('#dt-steps > details')!
    fireEvent.click(fold.querySelector('summary')!)
    expect(fold.open).toBe(true)
  })
})
