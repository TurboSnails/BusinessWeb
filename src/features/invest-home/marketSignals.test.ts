import { expect, it } from 'vitest'
import { marketSignals, monthDrop, belowDropLine } from './useDailyOwner'

type Args = Parameters<typeof marketSignals>
const row = (market: string, tone: string, unavailable: string[] = []) => ({ board: { market, unavailable }, focus: { tone, state: '回撤提醒' } })
const rows = (...list: ReturnType<typeof row>[]) => list as unknown as Args[0]
const ready = { status: 'ready' } as Args[1]

it('市场提醒：读全才能说没有，已看到的照说', () => {
  expect(marketSignals(rows(row('us', 'support')), ready)).toEqual([])
  expect(marketSignals(rows(row('us', 'support', ['breadth'])), ready)).toBeNull()
  expect(marketSignals(rows(row('us', 'support')), { status: 'loading' })).toBeNull()
  expect(marketSignals(undefined, ready)).toBeNull()
  expect(marketSignals(rows(row('qqq', 'risk', ['breadth'])), ready)).toEqual(['QQQ 回撤提醒'])
})

it('当月跌幅对照上月底收盘，刚好跌一成时不提醒', () => {
  const month = (close: number) => monthDrop([['2026-11-30', 100], ['2026-12-24', close]], '2026-12-26')
  expect(month(89.9)).toBe(true)
  expect(month(90)).toBe(false)
  expect(month(98)).toBe(false)
  expect(monthDrop([['2026-12-01', 100], ['2026-12-24', 80]], '2026-12-26')).toBe(false)
})

it('纳指从高点跌超过一成才显示纪律提醒', () => {
  expect(belowDropLine(-0.05)).toBe(false)
  expect(belowDropLine(-0.10)).toBe(false)
  expect(belowDropLine(-0.10001)).toBe(true)
})
