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

  it('机器人概念股在排名表里显示笔记评级「回避」', () => {
    const minz = SECTOR_PICKS.robot.picks.find(p => p.code === '603728')!
    expect(fromNote(minz)).toBe(true)
    render(<MemoryRouter initialEntries={['/future-trends?tab=robot']}><FutureTrends /></MemoryRouter>)
    const table = screen.getByRole('heading', { name: /机器人与具身智能中国公司研究/ }).closest('section')!
    const row = [...table.querySelectorAll('tbody tr')].find(tr => tr.textContent?.includes('603728'))
    expect(row?.textContent).toContain('回避')
    expect(row?.textContent).toContain('专题笔记 2026-12-06')
    expect(row?.textContent).toContain('不设买入价')
  })

  it('智能驾驶排名里笔记覆盖的伯特利显示笔记门槛', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=adas']}><FutureTrends /></MemoryRouter>)
    const table = screen.getByRole('heading', { name: /智能驾驶中国公司综合排序/ }).closest('section')!
    const row = [...table.querySelectorAll('tbody tr')].find(tr => tr.textContent?.includes('603596'))
    expect(row?.textContent).toContain('条件关注')
    expect(row?.textContent).toContain('≤16.8 元')
  })

  it('AI 应用页签显示海外 AI 应用组', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=aiapp']}><FutureTrends /></MemoryRouter>)
    const table = screen.getByRole('heading', { name: /AI 应用海外公司研究/ }).closest('section')!
    expect(table.querySelectorAll('tbody tr')).toHaveLength(12)
    expect(table.textContent).toContain('GOOGL')
  })
})

describe('排名表显示仓位与风险规则、页脚（不恢复程序化「适合买」结论）', () => {
  it('创新药组显示规则与页脚，不显示 summary 的「适合买」标签', () => {
    render(<MemoryRouter initialEntries={['/future-trends?tab=biotech']}><FutureTrends /></MemoryRouter>)
    const section = screen.getByRole('heading', { name: /创新药中国公司研究/ }).closest('section')!
    const s = SECTOR_PICKS.biotech
    expect(section.textContent).toContain('仓位与风险规则')
    expect(section.textContent).toContain(s.rules[0])
    expect(section.textContent).toContain(s.footer.slice(0, 20))
    for (const item of s.summary) expect(section.textContent).not.toContain(item.text)
  })
})
