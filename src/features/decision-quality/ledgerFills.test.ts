import { describe, expect, it } from 'vitest'
import { fillsForDecision, formatLedgerFills, shouldHintUnlinked } from './ledgerFills'
import type { Entry } from '../return-attribution/types'

const at = '2026-12-03T02:00:00.000Z'
const otherAt = '2026-12-10T02:00:00.000Z'

function fill(over: Partial<Entry> & Pick<Entry, 'id' | 'kind'>): Entry {
  return {
    date: '2026-12-05',
    currency: 'USD',
    amount: '100.00',
    rate: '7.1',
    fee: '0.00',
    tax: '0.00',
    symbol: 'AAPL',
    shares: '10',
    ...over,
  }
}

describe('fillsForDecision', () => {
  it('跨美股分组、港股补零能对上，at 不同不匹配', () => {
    const entries = [
      fill({ id: 'us', kind: 'buy', decision: { market: 'us', code: 'AAPL', at } }),
      fill({ id: 'hk', kind: 'sell', date: '2026-12-20', symbol: '00700', shares: '5', currency: 'HKD', decision: { market: 'hk', code: '700', at } }),
      fill({ id: 'late', kind: 'buy', date: '2026-12-11', decision: { market: 'ndx', code: 'AAPL', at: otherAt } }),
    ]
    expect(fillsForDecision(entries, { market: 'ndx', code: 'AAPL', decision: { at } })).toEqual([
      { date: '2026-12-05', kind: 'buy', shares: '10' },
    ])
    expect(fillsForDecision(entries, { market: 'hk', code: '00700', decision: { at } })).toEqual([
      { date: '2026-12-20', kind: 'sell', shares: '5' },
    ])
    expect(fillsForDecision(entries, { market: 'adr', code: 'AAPL', decision: { at: otherAt } })).toEqual([
      { date: '2026-12-11', kind: 'buy', shares: '10' },
    ])
    expect(fillsForDecision(entries, { market: 'us', code: 'AAPL', decision: { at: '2026-12-03T02:00:00.001Z' } })).toEqual([])
  })

  it('时区写法不同但同一毫秒算同一条；关联代码与流水证券不一致则忽略', () => {
    const entries = [
      fill({ id: 'tz', kind: 'buy', decision: { market: 'us', code: 'AAPL', at: '2026-12-03T10:00:00+08:00' } }),
      fill({ id: 'wrong', kind: 'buy', symbol: 'MSFT', decision: { market: 'us', code: 'AAPL', at } }),
    ]
    expect(fillsForDecision(entries, { market: 'ndx', code: 'AAPL', decision: { at: '2026-12-03T02:00:00.000Z' } })).toEqual([
      { date: '2026-12-05', kind: 'buy', shares: '10' },
    ])
  })

  it('展示只含日期、类型、份额', () => {
    expect(formatLedgerFills([
      { date: '2026-12-05', kind: 'buy', shares: '10' },
      { date: '2026-12-20', kind: 'sell', shares: '5' },
    ])).toBe('账本成交 2 笔：2026-12-05 买入 10 份 · 2026-12-20 卖出 5 份')
  })

  it('准备买入/买入过冷静期且无成交才提示', () => {
    expect(shouldHintUnlinked('plan-buy', at, '2026-12-06', 0)).toBe(true)
    expect(shouldHintUnlinked('buy', at, '2026-12-04', 0)).toBe(false)
    expect(shouldHintUnlinked('buy', at, '2026-12-06', 1)).toBe(false)
    expect(shouldHintUnlinked('sell', at, '2026-12-20', 0)).toBe(false)
  })
})
