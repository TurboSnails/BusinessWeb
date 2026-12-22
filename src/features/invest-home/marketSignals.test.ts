import { expect, it } from 'vitest'
import { marketSignals } from './useDailyOwner'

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
