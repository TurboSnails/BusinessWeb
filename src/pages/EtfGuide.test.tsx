import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import EtfGuide from './EtfGuide'
import { ETF_SCHOOLS } from '../data/etfGuide'

describe('EtfGuide', () => {
  it('包含视频里提到的五个 ETF，并标记来源', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    for (const t of ['VOO', 'SPMO', 'MAGS', 'SOXX', 'SMH', 'DRAM']) {
      expect(screen.getByRole('heading', { name: t })).toBeTruthy()
    }
    expect(screen.getAllByText('视频提到').length).toBe(6)
  })

  it('ticker 不重复，每条都有风险说明', () => {
    const all = ETF_SCHOOLS.flatMap(s => s.etfs)
    expect(new Set(all.map(e => e.ticker)).size).toBe(all.length)
    for (const e of all) expect(e.risk.length, e.ticker).toBeGreaterThan(5)
  })

  it('按品类分层：每个原有锚点和每只 ETF 都在，跟踪、适合、风险文字不丢，并串联清单、比较与笔记', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'ETF 流派目录' })
    expect(within(nav).getAllByRole('link')).toHaveLength(ETF_SCHOOLS.length)
    for (const school of ETF_SCHOOLS) {
      expect(document.getElementById(school.id), school.id).toBeTruthy()
      expect(within(nav).getAllByRole('link').some(a => a.getAttribute('href') === `#${school.id}`)).toBe(true)
    }
    const text = document.body.textContent ?? ''
    for (const etf of ETF_SCHOOLS.flatMap(s => s.etfs)) {
      expect(screen.getAllByRole('heading', { level: 3, name: etf.ticker }).length).toBeGreaterThan(0)
      for (const part of [etf.tracks, etf.fit, etf.risk, etf.intro, etf.focus]) expect(text).toContain(part)
    }
    expect(screen.getAllByRole('group').length).toBe(4)
    const hrefs = screen.getAllByRole('link').map(a => a.getAttribute('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['/industry-etf', '/invest/tech-etf-compare', '/notes', '/notes?kind=broad', '/notes?kind=sector']))
  })
})
