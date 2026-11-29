import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import ResearchMap, { mapTally } from './ResearchMap'
import { RESEARCH_MAP, RESEARCH_QUEUE, RESEARCH_GAPS } from './data/research-map'

describe('研究中 · 研究地图', () => {
  it('14 个方向各有三个市场的格子；计数覆盖全部 42 格', () => {
    expect(RESEARCH_MAP).toHaveLength(14)
    for (const row of RESEARCH_MAP) for (const m of ['us', 'cn', 'hk'] as const) expect(row[m].length, `${row.name}/${m}`).toBeGreaterThan(0)
    const t = mapTally()
    expect(t.pass + t.partial + t.doing + t.note + t.fail + t.todo + t.blocked + t.warn).toBe(42)
  })

  it('渲染地图、排队研究与缺口；排队列出 L-050 / L-054 / L-055 / L-059 / L-060', () => {
    render(<MemoryRouter><ResearchMap /></MemoryRouter>)
    expect(within(screen.getByTestId('rm-rows')).getAllByRole('listitem').filter(li => li.classList.contains('rm-row'))).toHaveLength(14)
    const queue = screen.getByTestId('rm-queue')
    for (const id of ['L-050', 'L-054', 'L-055', 'L-059', 'L-060']) expect(queue.textContent).toContain(id)
    expect(queue.querySelectorAll(':scope > li')).toHaveLength(RESEARCH_QUEUE.length)
    expect(screen.getByTestId('rm-gaps').querySelectorAll(':scope > li')).toHaveLength(RESEARCH_GAPS.length)
  })
})
