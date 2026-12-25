import { describe, expect, it } from 'vitest'
import type { Company } from './companies'
import { pastYearPeOf, roughPriceOf } from './roughPrice'

const at = (priceDate: string, code = 'A1', market: Company['market'] = 'cn') => ({ market, code, marketRefresh: { priceDate } } as unknown as Company)
const file = { basis: { cn: '2026-12-24', us: '2026-12-25' }, items: { 'cn:A1': { g: 30, d: '2026-09-30' }, 'cn:A2': { why: 'spike', d: '2026-09-30' } } }

describe('电脑粗算的便宜价', () => {
  it('原样给出；算不了的给原因；没有这家就没有', () => {
    expect(roughPriceOf(at('2026-12-24'), file, {})).toEqual({ period: '2026-09-30', gate: 30 })
    expect(roughPriceOf(at('2026-12-24', 'A2'), file, {})).toEqual({ period: '2026-09-30', why: 'spike' })
    expect(roughPriceOf(at('2026-12-24', 'A3'), file, {})).toBeUndefined()
  })

  it('粗算以后又送股的，除权日起按比例折算；粗算以前的不重复折', () => {
    const table = { 'cn:A1': [['2026-11-20', 2], ['2027-01-08', 1.5]] as [string, number][] }
    expect(roughPriceOf(at('2027-01-07'), file, table)!.gate).toBe(30)
    expect(roughPriceOf(at('2027-01-08'), file, table)!.gate).toBe(20)
  })

  it('港股按港股自己的拆股表折算，不和美股混', () => {
    const hk = { basis: { hk: '2026-12-25', us: '2026-12-25' }, items: { 'hk:09903': { g: 40, d: '2026-06-30' } } }
    expect(roughPriceOf(at('2027-01-08', '09903', 'hk'), hk, { 'hk:09903': [['2027-01-05', 2]], 'us:09903': [['2027-01-05', 10]] })!.gate).toBe(20)
  })

  it('财报太旧（超过二百天）就不再用；没有行情也不用', () => {
    expect(roughPriceOf(at('2027-04-20'), file, {})).toBeUndefined()
    expect(roughPriceOf({ market: 'cn', code: 'A1' } as Company, file, {})).toBeUndefined()
  })

  it('几倍：先按财报自己算，没有的才用行情商的；最近一年亏损不写；拆股一起折算', () => {
    const quoted = (code: string, trailingPE: number | null, market: Company['market'] = 'us') => ({ market, code, marketRefresh: { priceDate: '2026-12-24', price: 100, trailingPE } } as unknown as Company)
    const f = { basis: { us: '2026-12-01' }, items: { 'us:A': { e: 5, d: '2026-09-30' }, 'us:B': { why: 'loss', d: '2026-09-30' } } }
    expect(pastYearPeOf(quoted('A', 460), f, {})).toBe(20)
    expect(pastYearPeOf(quoted('A', 460), f, { 'us:A': [['2026-12-10', 2]] })).toBe(40)
    expect(pastYearPeOf(quoted('B', 92), f, {})).toBeUndefined()
    expect(pastYearPeOf(quoted('C', 15), f, {})).toBe(15)
    expect(pastYearPeOf(quoted('C', null), f, {})).toBeUndefined()
  })
})
