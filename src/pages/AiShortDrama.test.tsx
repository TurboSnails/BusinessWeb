import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import AiShortDrama from './AiShortDrama'
import { DRAMA_WORTH } from '../data/toolBlueprints'
import { ALTERNATIVES, FACTS, PILOT, PLACEMENT, REFERENCES, STEPS, TERMS, TIPS } from '../data/aiShortDrama'

function renderPage(): void {
  render(<MemoryRouter><AiShortDrama /></MemoryRouter>)
}

describe('自由之路 · AI 短剧工作台', () => {
  it('标明只是策划，链回自由之路、AI 视频工作室和双线发展', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'AI 短剧工作台' })).toBeTruthy()
    expect(document.body.textContent).toContain('还没装 LibTV')
    expect(screen.getByRole('link', { name: /自由之路/ }).getAttribute('href')).toBe('/life')
    expect(screen.getByRole('link', { name: 'AI 视频工作室蓝图' }).getAttribute('href')).toBe('/life/ai-video-studio')
    expect(screen.getByRole('link', { name: /双线发展/ }).getAttribute('href')).toBe('/life/dual-track#dt-portfolio')
  })

  it('放置方案、事实表、流程、建议、条款、试点、备选完整列出', () => {
    renderPage()
    expect(within(screen.getByTestId('asd-place')).getAllByRole('article')).toHaveLength(PLACEMENT.length)
    expect(within(screen.getByTestId('asd-facts')).getAllByRole('row')).toHaveLength(FACTS.length + 1)
    expect(within(screen.getByTestId('asd-flow')).getAllByRole('row')).toHaveLength(STEPS.length + 1)
    expect(screen.getByTestId('asd-tips').querySelectorAll('dt')).toHaveLength(TIPS.length)
    expect(within(screen.getByTestId('asd-terms')).getAllByRole('row')).toHaveLength(TERMS.length + 1)
    expect(within(screen.getByTestId('asd-pilot')).getAllByRole('listitem')).toHaveLength(PILOT.length)
    expect(PILOT.map(p => p.id)).toEqual(['P1', 'P2', 'P3'])
    expect(within(screen.getByTestId('asd-alt')).getAllByRole('row')).toHaveLength(ALTERNATIVES.length + 1)
  })

  it('先说值不值得做；试点每一步都写了最多花多少', () => {
    renderPage()
    expect(screen.getByTestId('asd-worth-rows').querySelectorAll('dt')).toHaveLength(DRAMA_WORTH.length)
    expect(document.body.textContent).toContain('做不做由我定，现在还没定')
    for (const row of within(screen.getByTestId('asd-pilot')).getAllByRole('listitem')) expect(row.textContent).toMatch(/最多花：.+元/)
  })

  it('代码不放进本站：密钥只在本机', () => {
    const code = PLACEMENT.find(p => p.id === '代码')
    expect(code?.why).toContain('密钥')
    expect(TIPS.some(t => t.text.includes('不进 Vercel'))).toBe(true)
  })

  it('本地模型没核实的地方明确写「没找到」', () => {
    expect(FACTS.find(f => f.item === '本地模型')?.status).toBe('没找到')
  })

  it('外链都是 https 且带 noopener', () => {
    renderPage()
    const links = [
      ...within(screen.getByTestId('asd-refs')).getAllByRole('link'),
      ...within(screen.getByTestId('asd-alt')).getAllByRole('link'),
    ]
    expect(links).toHaveLength(REFERENCES.length + ALTERNATIVES.length)
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\//)
      expect(a.getAttribute('rel')).toContain('noopener')
    }
  })
})

it('第一屏先说结论，章节默认收起、能点开', () => {
  cleanup()
  const { container } = render(<MemoryRouter><AiShortDrama /></MemoryRouter>)
  expect(container.querySelector('[data-testid="asd-card"]')?.textContent).toContain('建议暂时当兴趣')
  const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
  expect(folds.length).toBeGreaterThan(5)
  expect(folds.filter(f => f.open).map(f => f.parentElement?.id)).toEqual(['asd-worth'])
  const fold = container.querySelector<HTMLDetailsElement>('#asd-place > details')!
  fireEvent.click(fold.querySelector('summary')!)
  expect(fold.open).toBe(true)
})
