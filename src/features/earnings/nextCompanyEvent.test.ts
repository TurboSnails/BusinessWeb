import { describe, expect, it } from 'vitest'
import { calendar, item } from './fixtures'
import { exchangeDay, exchangeDays, hasReported, nextCompanyEvent } from './nextCompanyEvent'

const now = new Date('2026-11-21T01:00:00Z')

describe('公司页财报日程', () => {
  it('exchangeDay：同一瞬间美东 / 北京可以落在不同自然日', () => {
    // 2026-11-14T02:00Z = 美东周五晚、北京周六上午
    const edge = new Date('2026-11-14T02:00:00Z')
    expect(exchangeDay('us', edge)).toBe('2026-11-13')
    expect(exchangeDay('cn', edge)).toBe('2026-11-14')
    expect(exchangeDay('ndx', edge)).toBe('2026-11-13')
    expect(exchangeDays(edge)).toEqual({ us: '2026-11-13', hk: '2026-11-14', cn: '2026-11-14' })
  })

  it('跨市场午夜按交易所当地日期筛选，即使日历快照已经落后', () => {
    const us = item({ date: '2026-11-20' })
    const hk = item({ market: 'hk', code: '00700', date: '2026-11-20' })
    const later = { ...hk, date: '2026-11-23', confirmed: false }
    const cal = calendar({ items: [later, item({ date: '2026-11-17' }), hk, us] })
    expect(nextCompanyEvent(cal, 'ndx', 'NVDA', now)).toEqual(us)
    expect(nextCompanyEvent(cal, 'hk', '0700', now)).toEqual(later)
  })

  it('hasReported：有实际 EPS 即视为已公布，不再当下一场', () => {
    const reported = item({ date: '2026-11-20', confirmed: false, result: calendar().items.find(e => e.result)!.result })
    expect(hasReported(reported)).toBe(true)
    expect(nextCompanyEvent(calendar({ items: [reported] }), 'us', 'NVDA', now)).toBeNull()
  })

  it('交易日当天的上季营收不能证明本期已披露', () => {
    const result = calendar().items.find(e => e.result)!.result!
    const event = item({ date: '2026-11-20', periodEnd: '2026-09-30', result: {
      ...result, epsActual: null, revenuePeriodEnd: '2026-06-30',
    } })
    expect(nextCompanyEvent(calendar({ items: [event] }), 'us', 'NVDA', now)).toEqual(event)
    const published = { ...event, result: { ...event.result!, revenuePeriodEnd: event.periodEnd } }
    expect(nextCompanyEvent(calendar({ items: [published] }), 'us', 'NVDA', now)).toBeNull()
  })

  it('略过已公布结果或已实际披露的日程，旧快照耗尽时返回空', () => {
    const reported = calendar().items.find(e => e.result)!.result
    const cal = calendar({ items: [
      item({ date: '2026-11-20', result: reported }),
      item({ date: '2026-11-20', appoint: { actual: '2026-11-20', changes: 0, first: '2026-11-20' } }),
      item({ date: '2026-11-19' }),
    ] })
    expect(nextCompanyEvent(cal, 'us', 'NVDA', now)).toBeNull()
    expect(nextCompanyEvent(null, 'us', 'NVDA', now)).toBeNull()
  })
})
