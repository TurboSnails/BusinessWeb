import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { ownerPlanDocument } from '../ownerPortfolio'
import { OWNER_RESCORE } from '../ownerRescore'
import { ownerWorstReplay, StressSection } from './StressSection'

vi.mock('../../portfolio-rebalance/data', async () => (await import('./modelPortfolioTestData')).priceDataMock)
afterEach(cleanup)

it('作者持仓：写明还有一次更深的大跌不在表里，并链接到「对照目标」', async () => {
  const deepest = Math.min(...OWNER_RESCORE.crises.map(c => c.mdd))
  expect(ownerWorstReplay()?.mdd).toBe(deepest)
  const { unmount } = render(<MemoryRouter><StressSection doc={ownerPlanDocument()} fold={{ id: 'x', title: '压力测试' }} /></MemoryRouter>)
  const note = await screen.findByTestId('ip-stress-deeper')
  expect(note.textContent).toContain(`最多跌 ${Math.abs(deepest).toFixed(1)}%`)
  expect(note.querySelector('a')!.getAttribute('href')).toContain('#ip-owner-objective-title')
  unmount()
  // 本机计划没有按同一套方法算过，不显示
  render(<MemoryRouter><StressSection doc={ownerPlanDocument()} /></MemoryRouter>)
  expect(screen.queryByTestId('ip-stress-deeper')).toBeNull()
})
