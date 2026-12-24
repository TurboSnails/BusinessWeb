import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import DualTrackCareer from './DualTrackCareer'
import LifeLab from './LifeLab'
import { EXIT_RULES, INCOME_GOALS, JOB_CONDITIONS, LEARN_LINKS, PORTFOLIO, ROLES, TWELVE_MONTHS, TWELVE_WEEKS } from '../data/dualTrack'

function renderPage(): void {
  render(<MemoryRouter><DualTrackCareer /></MemoryRouter>)
}

describe('自由之路 · 回国后的双线发展', () => {
  it('标明是规划、给出核心战略与返回入口', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: '回国后的双线发展' })).toBeTruthy()
    expect(document.body.textContent).toContain('还没开始执行')
    expect(screen.getByTestId('dt-core').textContent).toContain('远程 AI 内容工程岗位')
    expect(within(screen.getByTestId('dt-tracks')).getAllByRole('article')).toHaveLength(2)
    expect(screen.getByRole('link', { name: /自由之路/ }).getAttribute('href')).toBe('/life')
  })

  it('各张表与清单完整列出', () => {
    renderPage()
    const rows = (id: string): number => within(screen.getByTestId(id)).getAllByRole('row').length
    expect(rows('dt-roles-table')).toBe(ROLES.length + 1)
    expect(rows('dt-weeks-table')).toBe(TWELVE_WEEKS.length + 1)
    expect(rows('dt-portfolio-table')).toBe(PORTFOLIO.length + 1)
    expect(rows('dt-months-table')).toBe(TWELVE_MONTHS.length + 1)
    expect(rows('dt-income-table')).toBe(INCOME_GOALS.length + 1)
    expect(JOB_CONDITIONS).toHaveLength(6)
    expect(TWELVE_WEEKS).toHaveLength(6)
    expect(within(screen.getByTestId('dt-exit')).getAllByRole('listitem')).toHaveLength(EXIT_RULES.length)
  })

  it('学习入口都是安全外链；家庭收支数字不出现在公开页', () => {
    renderPage()
    const links = within(screen.getByTestId('dt-learn')).getAllByRole('link')
    expect(links).toHaveLength(LEARN_LINKS.length)
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\//)
      expect(a.getAttribute('rel')).toContain('noopener')
    }
    const text = document.body.textContent ?? ''
    expect(text).not.toContain('配偶')
    expect(text).not.toContain('20 万')
  })

  it('自由之路首页有入口', () => {
    render(<MemoryRouter><LifeLab /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /12 个月路线/ }).getAttribute('href')).toBe('/life/dual-track')
  })
})

it('第一屏先说结论，章节默认收起、能点开', () => {
  cleanup()
  const { container } = render(<MemoryRouter><DualTrackCareer /></MemoryRouter>)
  expect(container.querySelector('[data-testid="dt-card"]')?.textContent).toContain('还没开始')
  const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
  expect(folds.length).toBeGreaterThan(5)
  expect(folds.filter(f => f.open)).toHaveLength(0)
  const fold = container.querySelector<HTMLDetailsElement>('#dt-strategy > details')!
  fireEvent.click(fold.querySelector('summary')!)
  expect(fold.open).toBe(true)
})
