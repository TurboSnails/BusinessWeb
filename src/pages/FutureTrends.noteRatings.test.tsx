import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FutureTrends, { fromNote } from './FutureTrends'
import { SECTOR_PICKS } from '../data/futureTrendsSectorPicks'
import { AI_PICKS } from '../data/futureTrendsAiPicks'

describe('研究笔记覆盖的公司在排名表里显示笔记评级', () => {
  it('百济、传奇按笔记评级，非笔记公司仍按 10-09 复核层', () => {
    const picks = SECTOR_PICKS.biotech.picks
    const beigene = picks.find(p => p.name.startsWith('百济神州'))!
    expect(fromNote(beigene)).toBe(true)
    expect(beigene.tier).toBe('高质量不追价')
    const nonNote = picks.find(p => !fromNote(p))
    expect(nonNote).toBeDefined()
    render(<MemoryRouter initialEntries={['/future-trends?tab=biotech']}><FutureTrends /></MemoryRouter>)
    const table = screen.getByRole('heading', { name: /创新药中国公司研究/ }).closest('section')!
    expect(table.textContent).toContain('高质量不追价')
    expect(table.textContent).toContain('专题笔记 2026-12-06')
    expect(table.textContent).toContain('≤US$267')
  })

  it('AI 排名里的中芯、寒武纪、海光来自半导体笔记', () => {
    for (const code of ['688981', '688256', '688041']) {
      const p = AI_PICKS.find(x => x.code.startsWith(code))!
      expect(fromNote(p), code).toBe(true)
    }
  })
})
