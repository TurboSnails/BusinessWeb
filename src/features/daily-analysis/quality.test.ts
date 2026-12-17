import { describe, expect, it } from 'vitest'
import { canReplaceSnapshot } from './quality.mjs'
import { dailySnapshot } from './fixtures'

describe('canReplaceSnapshot', () => {
  it('已收盘快照不被同日 previous/intraday 覆盖，避免休市实时接口改写收盘归档', () => {
    const closed = dailySnapshot('2026-12-17')
    closed.session = 'closed'
    closed.fetchedAt = '2026-12-17T07:15:00.000Z'
    const previous = dailySnapshot('2026-12-17')
    previous.session = 'previous'
    previous.fetchedAt = '2026-12-18T01:00:00.000Z'
    previous.flows = { inflow: [{ name: '周末误采', amount: 99 }], outflow: [] }
    expect(canReplaceSnapshot(closed, previous)).toBe(false)

    const intraday = { ...previous, session: 'intraday' as const, fetchedAt: '2026-12-17T08:00:00.000Z' }
    expect(canReplaceSnapshot(closed, intraday)).toBe(false)
  })

  it('同日更新的收盘快照仍可替换更早的收盘快照；previous 可被 closed 替换', () => {
    const olderClosed = dailySnapshot('2026-12-17')
    olderClosed.session = 'closed'
    olderClosed.fetchedAt = '2026-12-17T07:15:00.000Z'
    const newerClosed = dailySnapshot('2026-12-17')
    newerClosed.session = 'closed'
    newerClosed.fetchedAt = '2026-12-17T07:30:00.000Z'
    expect(canReplaceSnapshot(olderClosed, newerClosed)).toBe(true)

    const previous = dailySnapshot('2026-12-17')
    previous.session = 'previous'
    previous.fetchedAt = '2026-12-17T06:00:00.000Z'
    expect(canReplaceSnapshot(previous, newerClosed)).toBe(true)
  })
})
