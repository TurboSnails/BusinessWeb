import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { OWNER_ENTRY, ownerPlanDocument } from '../ownerPortfolio'
import { ownerMarks } from '../ownerMarks'
import { ModelTrackingView } from './ModelTrackingView'

afterEach(() => vi.useRealTimers())

const show = (marks: ReturnType<typeof ownerMarks>) =>
  render(<MemoryRouter><ModelTrackingView doc={ownerPlanDocument()} marks={marks} /></MemoryRouter>)
const quoted = () => ownerMarks(OWNER_ENTRY, {}, { asOf: '2026-12-17 10:00:00', prices: OWNER_ENTRY.prices, previousClose: OWNER_ENTRY.prices })

it('报价超过五天在重点块里写明停在哪天、距今几天；没超过就不提示', () => {
  vi.useFakeTimers({ now: new Date('2026-12-27T15:00:00Z'), toFake: ['Date'] })
  const { unmount } = show(quoted())
  expect(screen.getByTestId('ip-kpis').textContent).toContain('报价停在 2026-12-17，距今 10 天，可能已过期。')
  unmount()
  vi.setSystemTime(new Date('2026-12-18T15:00:00Z'))
  show(quoted())
  expect(screen.getByTestId('ip-kpis').textContent).not.toContain('可能已过期')
})

it('还没有建仓后的报价时照实说明，不给对比和回撤数字', () => {
  show(ownerMarks(OWNER_ENTRY, {}, null))
  const hero = screen.getByTestId('ip-kpis')
  expect(hero.textContent).toContain('还没有建仓后的报价，市值按建仓价暂计。')
  expect(hero.textContent).toContain('对比 QQQ—')
  expect(hero.textContent).toContain('最大回撤—')
})
