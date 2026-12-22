// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { OWNER_ENTRY } from '../investment-plan/ownerPortfolio'
import { ownerMarks } from '../investment-plan/ownerMarks'
import { dailyHero } from './dailyHero'
import { HoldingsSummary, TodayFocus } from './HomeHero'
import { ownerBook } from './ownerModel'
import { ownerValue } from './useDailyOwner'

afterEach(cleanup)
const entry = OWNER_ENTRY!
const day = '2026-12-21'
const series = Object.fromEntries(Object.entries(entry.prices).map(([code, price]) =>
  [code, { dates: ['2026-12-18', day], close: [price, price * 1.01], adjClose: [price, price * 1.01] }])) as unknown as Parameters<typeof ownerMarks>[1]
const show = (marks: ReturnType<typeof ownerMarks> | undefined, now: string) => {
  render(<MemoryRouter><HoldingsSummary book={ownerBook(marks, new Date(now))} value={ownerValue(marks)}/></MemoryRouter>)
  return screen.getByRole('region', { name: '作者模拟持仓概况' }).textContent!
}

it('行情有效时给市值、带正负号的盈亏和日期', () => {
  const text = show(ownerMarks(entry, series, null), '2026-12-22T15:00:00Z')
  expect(text).toMatch(/\$[\d,]+\.\d\d/)
  expect(text).toMatch(/当日\+\d+\.\d\d%累计\+\d+\.\d\d%/)
  expect(text).toContain(day)
})

it('行情过期、读取中、缺失都写明，不显示市值与盈亏', () => {
  const stale = show(ownerMarks(entry, series, null), '2027-01-20T15:00:00Z')
  expect(stale).toContain('已过期')
  expect(stale).toContain(day)
  cleanup()
  const empty = ownerMarks(entry, {}, null)
  const missing = show(empty, '2026-12-22T15:00:00Z')
  expect(missing).toContain('行情暂缺')
  cleanup()
  const loading = show({ ...empty, label: '正在读取行情，暂按建仓价' }, '2026-12-22T15:00:00Z')
  expect(loading).toContain('正在读取行情')
  for (const text of [stale, missing, loading]) expect(text).not.toMatch(/\$|当日|累计/)
})

it('今天这件事直接用每日页的结论；没有事项也成立', () => {
  const mount = (hero: ReturnType<typeof dailyHero>) => render(<MemoryRouter><TodayFocus hero={hero}/></MemoryRouter>)
  mount(dailyHero({ tasks: [{ title: '核对甲', note: '说明乙', to: '/x', tone: 'watch' }], checking: false, nextReview: null }))
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('核对甲')
  expect(screen.getByText('说明乙')).toBeTruthy()
  expect(screen.getByRole('link', { name: '去核对' }).getAttribute('href')).toBe('/x')
  cleanup()
  mount(dailyHero({ tasks: [], checking: false, nextReview: '2026-12-31' }))
  expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('今天没有需要处理的事')
  expect(screen.getByRole('link', { name: '打开每日决策' }).getAttribute('href')).toBe('/invest/daily')
})
