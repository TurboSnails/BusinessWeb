import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import IndicatorRow from './IndicatorRow'
import { radarFixture } from './fixture'

afterEach(cleanup)

describe('IndicatorRow stale carry', () => {
  it('计分项超期时在读数旁写「已过期仍沿用」', () => {
    const pe = radarFixture().indicators.find(row => row.id === 'pe')
    expect(pe).toBeTruthy()
    const item = { ...pe!, status: 'stale' as const, ageDays: 90, heat: 'na' as const }
    render(<IndicatorRow item={item} expanded={false} onToggle={() => {}} />)
    expect(screen.getByTestId('mr-value-stale-pe').textContent).toContain('已过期仍沿用 90 天（最长沿用 75 天）')
    expect(screen.getByTestId('mr-stale-carry-pe').textContent).toContain('已过期仍沿用 90 天（最长沿用 75 天）')
  })
})
