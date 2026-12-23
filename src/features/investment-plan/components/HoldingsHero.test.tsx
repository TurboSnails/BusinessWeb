import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { OWNER_CAPITAL_USD, OWNER_ENTRY, ownerPlanDocument } from '../ownerPortfolio'
import { OWNER_RESCORE } from '../ownerRescore'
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
  expect(hero.textContent).not.toContain('最大回撤')
  expect(hero.textContent).not.toContain('看不出好坏')
})

it('记录不满一年：显示历史最坏一次大跌约亏多少，真实回撤只在口径里，并写明只记了几天', () => {
  show(quoted())
  const worst = OWNER_RESCORE.crises.reduce((a, b) => (b.mdd < a.mdd ? b : a))
  const cell = screen.getByTestId('ip-worst').textContent
  expect(cell).toContain(`$${(Math.round(OWNER_CAPITAL_USD * -worst.mdd / 10000) * 100).toLocaleString('en-US')}`)
  expect(cell).toContain(`−${Math.abs(worst.mdd).toFixed(1)}%`)
  expect(cell).toContain('按历史估算')
  expect(screen.getByTestId('ip-young').textContent).toMatch(/^只记了 \d+ 个交易日，看不出好坏$/)
  expect(screen.getByTestId('ip-real-drawdown').textContent).toContain('最多回落')
})
