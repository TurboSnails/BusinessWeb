import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/sector-early-climb.json'
import SectorEarlyClimbStudy from './SectorEarlyClimbStudy'

function signed(value: number, digits = 3): string {
  const body = Math.abs(value).toFixed(digits)
  return value < 0 ? `−${body}` : `+${body}`
}

describe('研究中 · L-065 启动型板块', () => {
  it('标为探索，主表数字来自回测结果', () => {
    render(
      <MemoryRouter>
        <SectorEarlyClimbStudy />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('lab-sector-early-climb').textContent).toContain('探索')
    expect(screen.getByTestId('lab-sector-early-climb-answer').textContent).toContain(signed(data.main.E1.dS.full))
    expect(screen.getByTestId('lab-sector-early-climb-answer').textContent).toContain(signed(data.main.E2.dS.post2011))

    const rows = within(screen.getByTestId('lab-sector-early-climb-table')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain(data.main.E1.cand.sharpe.toFixed(3))
    expect(rows[1].textContent).toContain(signed(data.main.E2.dS.vsS1Post2011))
    expect(screen.getByTestId('lab-sector-early-climb-s1').textContent).toContain(signed(data.S1ref.dS.full))
    expect(within(screen.getByTestId('lab-sector-early-climb-explore')).getAllByRole('row')).toHaveLength(7)
  })
})
