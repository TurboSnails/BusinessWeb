import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import AiVideoStudio from './AiVideoStudio'
import { STUDIO_GATES, STUDIO_WORTH } from '../data/toolBlueprints'
import { MILESTONES, MODELS_A, MODELS_B, MODES, REFERENCES } from '../data/aiVideoStudio'

function renderPage(): void {
  render(<MemoryRouter><AiVideoStudio /></MemoryRouter>)
}

describe('自由之路 · AI 视频工作室', () => {
  it('标明只是设计方案，给出原版 PDF 下载与返回入口', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'AI 视频工作室' })).toBeTruthy()
    expect(document.body.textContent).toContain('还没有在任何设备上安装')
    const pdf = screen.getByRole('link', { name: /下载原版 PDF/ })
    expect(pdf.getAttribute('href')).toBe('/downloads/AI_Video_Studio_Local_and_Pro.pdf')
    expect(screen.getByRole('link', { name: /自由之路/ }).getAttribute('href')).toBe('/life')
    expect(screen.getByTestId('avs-core').textContent).toContain('不把全部工作交给一个视频模型')
  })

  it('三种模式、两张选型表、五个里程碑完整列出', () => {
    renderPage()
    expect(within(screen.getByTestId('avs-modes')).getAllByRole('article')).toHaveLength(MODES.length)
    expect(within(screen.getByTestId('avs-models-a')).getAllByRole('row')).toHaveLength(MODELS_A.length + 1)
    expect(within(screen.getByTestId('avs-models-b')).getAllByRole('row')).toHaveLength(MODELS_B.length + 1)
    expect(within(screen.getByTestId('avs-milestones')).getAllByRole('listitem')).toHaveLength(MILESTONES.length)
    expect(MILESTONES.map(m => m.id)).toEqual(['M1', 'M2', 'M3', 'M4', 'M5'])
  })

  it('先说值不值得做：有现成的、资质的疑问、四关都写了最多花多少', () => {
    renderPage()
    expect(screen.getByTestId('avs-worth-rows').querySelectorAll('dt')).toHaveLength(STUDIO_WORTH.length)
    const gates = within(screen.getByTestId('avs-gates')).getAllByRole('listitem')
    expect(gates).toHaveLength(STUDIO_GATES.length)
    for (const g of gates) expect(g.textContent).toMatch(/最多花：.+过：.+没过：.+/)
    expect(document.body.textContent).toContain('这是建议，做不做由我定，现在还没定')
  })

  it('18 条参考资料全是外链，选型表里的引用编号都能跳到对应条目', () => {
    renderPage()
    expect(REFERENCES.map(r => r.no)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1))
    const links = within(screen.getByTestId('avs-refs')).getAllByRole('link')
    expect(links).toHaveLength(REFERENCES.reduce((n, r) => n + r.urls.length, 0))
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\//)
      expect(a.getAttribute('rel')).toContain('noopener')
    }
    const cited = new Set([...MODELS_A, ...MODELS_B].flatMap(r => r.refs))
    for (const n of cited) expect(document.getElementById(`avs-ref-${n}`)).toBeTruthy()
  })
})

it('第一屏先说结论，章节默认收起、能点开', () => {
  cleanup()
  const { container } = render(<MemoryRouter><AiVideoStudio /></MemoryRouter>)
  expect(container.querySelector('[data-testid="avs-card"]')?.textContent).toContain('建议先别装')
  const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
  expect(folds.length).toBeGreaterThan(5)
  expect(folds.filter(f => f.open).map(f => f.parentElement?.id)).toEqual(['avs-worth'])
  const fold = container.querySelector<HTMLDetailsElement>('#avs-strategy > details')!
  fireEvent.click(fold.querySelector('summary')!)
  expect(fold.open).toBe(true)
})
