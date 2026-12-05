import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import MidTermTheme from './MidTermTheme'
import { MID_TERM_THEMES } from '../data/midTermThemes'
import { COMPANIES, LAYERS, CALENDAR } from '../features/ai-token-economics/investView'

afterEach(() => cleanup())
const renderTheme = (id: 'ai' | 'oncology') =>
  render(
    <MemoryRouter>
      <MidTermTheme id={id} />
    </MemoryRouter>,
  )

describe('中线题材', () => {
  it('AI 主题的分层观点、日历和公司评级直接取自 AI Token 页的投资建议数据', () => {
    renderTheme('ai')
    expect(screen.getByRole('heading', { level: 1, name: 'AI 主题' })).toBeTruthy()
    const layers = screen.getByRole('region', { name: 'AI 主题分层观点' })
    expect(within(layers).getAllByRole('row')).toHaveLength(LAYERS.length + 1)
    const calendar = screen.getByRole('region', { name: 'AI 主题催化剂时间表' })
    expect(within(calendar).getAllByRole('row')).toHaveLength(CALENDAR.length + 1)
    for (const c of COMPANIES.filter((x) => x.rating === '持有')) {
      expect(within(screen.getByRole('region', { name: 'AI 主题相关公司' })).getByText(c.name)).toBeTruthy()
    }
    expect(screen.getByRole('link', { name: /分层观点与公司评级/ }).getAttribute('href')).toBe('/invest/ai-token-economics?tab=invest')
  })

  it('定制抗癌的细分方向直达精准肿瘤对应章节，公司链接到研究页', () => {
    renderTheme('oncology')
    expect(screen.getByRole('heading', { level: 1, name: '定制抗癌' })).toBeTruthy()
    const mrd = screen.getByRole('link', { name: /^MRD 复发监测/ })
    expect(decodeURIComponent(mrd.getAttribute('href')!)).toBe('/industry-landscape?tab=onco&ch=MRD 复发监测')
    const ai = screen.getByRole('link', { name: /^肿瘤数据与 AI/ })
    expect(decodeURIComponent(ai.getAttribute('href')!)).toBe('/industry-landscape?tab=onco&ch=数据与 AI')
    expect(screen.getByRole('link', { name: 'Natera的公司分析' }).getAttribute('href')).toBe('/research-notes/us/NTRA')
  })

  it('两页都有核心逻辑、催化剂、指标、失效条件，且不含荐股措辞', () => {
    for (const t of MID_TERM_THEMES) {
      expect(t.catalysts.length, t.id).toBeGreaterThan(2)
      expect(t.indicators.length, t.id).toBeGreaterThan(2)
      expect(t.invalidation.length, t.id).toBeGreaterThan(1)
      expect(JSON.stringify(t)).not.toMatch(/先买|优先配置|公司推荐|首选|强烈推荐/)
    }
  })
})
