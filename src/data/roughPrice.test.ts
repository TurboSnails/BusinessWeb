import { describe, expect, it } from 'vitest'
import type { Company } from './companies'
import { roughPriceOf } from './roughPrice'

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

  it('财报太旧（超过二百天）就不再用；没有行情也不用', () => {
    expect(roughPriceOf(at('2027-04-20'), file, {})).toBeUndefined()
    expect(roughPriceOf({ market: 'cn', code: 'A1' } as Company, file, {})).toBeUndefined()
  })
})
