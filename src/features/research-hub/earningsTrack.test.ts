import { describe, expect, it } from 'vitest'
import { buildTrack, formatMoney, parseEarningsTrack, pctOfForecast, type EarningsEvent, type EarningsTrackFile, type Forecast } from './earningsTrack.ts'

const fc = (o: Partial<Forecast> = {}): Forecast => ({ asOf: '2026-01-10', eps: 1, revenue: 1e9, currency: 'USD', source: 'S1', analysts: 10, revenueAnalysts: 8, ...o })
const ev = (o: Partial<EarningsEvent> = {}): EarningsEvent => ({
  market: 'us', code: 'AAA', name: 'A', date: '2026-02-01', period: 'Q4', periodEnd: '2025-12-31', forecasts: [fc()], result: null, ...o,
})
const res = (o: object = {}) => ({ asOf: '2026-02-01', epsActual: 1.2, revenueActual: 1.1e9, currency: 'USD', source: 'S1', revenuePeriodEnd: '2025-12-31', ...o })
const file = (events: EarningsEvent[], asOf = '2026-03-01'): EarningsTrackFile => ({ schemaVersion: 1, asOf, events })
const row = (events: EarningsEvent[], asOf?: string) => buildTrack(file(events, asOf), 'us', 'AAA').history[0]

describe('parseEarningsTrack', () => {
  it('accepts a valid file and rejects any malformed field', () => {
    expect(parseEarningsTrack(file([ev({ result: res() })])).success).toBe(true)
    expect(parseEarningsTrack({ ...file([]), schemaVersion: 2 }).success).toBe(false)
    expect(parseEarningsTrack({ ...file([]), asOf: '2026-02-30' }).success).toBe(false)
    expect(parseEarningsTrack(file([ev({ date: '2026-13-01' })])).success).toBe(false)
    expect(parseEarningsTrack(file([ev({ forecasts: [fc({ eps: NaN })] })])).success).toBe(false)
    expect(parseEarningsTrack(file([ev({ forecasts: [fc({ source: '' })] })])).success).toBe(false)
    expect(parseEarningsTrack(file([ev({ forecasts: [fc({ currency: '' })] })])).success).toBe(false)
    const { result: _r, ...noResult } = ev()
    expect(parseEarningsTrack(file([noResult as EarningsEvent])).success).toBe(false)
  })
})

describe('buildTrack', () => {
  it('computes first/last forecast, change and surprise with |forecast| denominator', () => {
    const r = row([ev({ forecasts: [fc({ asOf: '2026-01-02', eps: -2 }), fc({ asOf: '2026-01-20', eps: -1 })], result: res({ epsActual: -0.5 }) })])
    expect(r.eps.first?.value).toBe(-2)
    expect(r.eps.last?.value).toBe(-1)
    expect(r.eps.change).toEqual({ abs: 1, pct: 0.5 })
    expect(r.eps.surprise).toEqual({ abs: 0.5, pct: 0.5, direction: 'above', flags: [] })
  })
  it('does not divide by zero', () => {
    expect(pctOfForecast(1, 0)).toBeNull()
    const r = row([ev({ forecasts: [fc({ eps: 0 })], result: res({ epsActual: 0.3 }) })])
    expect(r.eps.surprise?.pct).toBeNull()
  })
  it('marks no surprise without a pre-disclosure value', () => {
    const r = row([ev({ forecasts: [], result: res() })])
    expect(r.eps.surprise).toBeNull()
    expect(r.eps.actual?.value).toBe(1.2)
    expect(r.eps.notes.join()).toContain('无事前预期')
  })
  it('requires forecast date strictly before disclosure and result not before it', () => {
    const r = row([ev({ forecasts: [fc({ asOf: '2026-02-01' }), fc({ asOf: '2026-01-05' })], result: res() })])
    expect(r.excludedForecasts).toBe(1)
    expect(r.eps.last?.asOf).toBe('2026-01-05')
    const bad = row([ev({ result: res({ asOf: '2026-01-31' }) })])
    expect(bad.hasResult).toBe(false)
    expect(bad.eps.surprise).toBeNull()
  })
  it('needs equal non-empty currencies; revenue also needs matching period end', () => {
    expect(row([ev({ result: res({ currency: 'CNY' }) })]).eps.surprise).toBeNull()
    expect(row([ev({ forecasts: [fc({ currency: null })], result: res({ currency: null }) })]).eps.surprise).toBeNull()
    expect(row([ev({ result: res({ revenuePeriodEnd: '2025-09-30' }) })]).revenue.surprise).toBeNull()
    expect(row([ev({ result: res({ revenuePeriodEnd: null }) })]).revenue.surprise).toBeNull()
    expect(row([ev({ result: res() })]).revenue.surprise?.direction).toBe('above')
  })
  it('skips change when sources differ', () => {
    const r = row([ev({ forecasts: [fc({ asOf: '2026-01-02' }), fc({ asOf: '2026-01-20', source: 'S2', eps: 2 })], result: res() })])
    expect(r.eps.change).toBeNull()
    expect(r.eps.last?.source).toBe('S2')
  })
  it('refuses to pick between conflicting same-day forecasts', () => {
    const r = row([ev({ forecasts: [fc({ eps: 1 }), fc({ eps: 2, source: 'S2' })], result: res() })])
    expect(r.eps.last).toBeNull()
    expect(r.eps.surprise).toBeNull()
  })
  it('pairs forecast and result records on same date; rejects period conflicts; labels by-date matches', () => {
    const f = ev()
    const ok = buildTrack(file([f, ev({ forecasts: [], period: null, periodEnd: null, result: res() })]), 'us', 'AAA')
    expect(ok.history).toHaveLength(1)
    expect(ok.history[0].matchedByDate).toBe(true)
    expect(ok.history[0].eps.surprise?.direction).toBe('above')
    expect(ok.history[0].notes.join()).toContain('按披露日')
    expect(ok.history[0].revenue.surprise).not.toBeNull() // forecast periodEnd equals revenuePeriodEnd
    const conflict = buildTrack(file([f, ev({ forecasts: [], period: 'Q3', result: res() })]), 'us', 'AAA')
    expect(conflict.history).toHaveLength(2)
    expect(conflict.history.every(r => r.eps.surprise === null)).toBe(true)
    const otherDate = buildTrack(file([f, ev({ forecasts: [], date: '2026-02-02', period: null, periodEnd: null, result: res({ asOf: '2026-02-02' }) })]), 'us', 'AAA')
    expect(otherDate.history).toHaveLength(2)
  })
  it('does not pair when ambiguous', () => {
    const t = buildTrack(file([ev({ period: 'Q3', periodEnd: null }), ev({ period: 'Q4', periodEnd: null }), ev({ forecasts: [], period: null, periodEnd: null, result: res() })]), 'us', 'AAA')
    expect(t.history.filter(r => r.hasResult && r.hasForecasts)).toHaveLength(0)
  })
  it('splits upcoming from history and never guesses about missing results', () => {
    const t = buildTrack(file([ev({ date: '2026-04-01', period: 'Q1', periodEnd: '2026-03-31' }), ev({ date: '2026-02-01' })], '2026-03-01'), 'us', 'AAA')
    expect(t.upcoming.map(r => r.date)).toEqual(['2026-04-01'])
    expect(t.history[0].phase).toBe('unmatched')
    expect(t.history[0].notes.join()).toContain('不作推断')
  })
  it('keeps stocks separate', () => {
    const f = file([ev(), ev({ code: 'BBB' }), ev({ market: 'hk' })])
    expect(buildTrack(f, 'us', 'AAA').history).toHaveLength(1)
    expect(buildTrack(f, 'us', 'ZZZ').history).toHaveLength(0)
  })
})

describe('formatMoney', () => {
  it('uses 亿 and 万', () => { expect(formatMoney(1.234e9)).toBe('12.34 亿'); expect(formatMoney(5e4)).toBe('5 万') })
})

describe('reschedule, pending, flags, same-event matching', () => {
  const asOf = '2026-03-01'
  it('labels an old schedule when the same period has another dated result, and never merges days', () => {
    const t = buildTrack(file([
      ev({ date: '2026-02-01' }),
      ev({ date: '2026-02-10', forecasts: [fc({ asOf: '2026-02-05', eps: 9 })], result: res({ asOf: '2026-02-10' }) }),
    ], asOf), 'us', 'AAA')
    const old = t.history.find(r => r.date === '2026-02-01')!
    expect(old.schedule).toEqual({ kind: 'old', dates: ['2026-02-10'] })
    expect(old.phase).toBe('rescheduled')
    expect(old.eps.surprise).toBeNull()
    const done = t.history.find(r => r.date === '2026-02-10')!
    expect(done.eps.first?.value).toBe(9) // old-day forecast not folded in
    expect(done.eps.last?.value).toBe(9)
  })
  it('says only "other schedule" when no day has a result', () => {
    const t = buildTrack(file([ev({ date: '2026-02-01' }), ev({ date: '2026-04-01' })], asOf), 'us', 'AAA')
    expect(t.history[0].schedule?.kind).toBe('other')
    expect(t.upcoming[0].schedule?.kind).toBe('other')
    expect(t.history[0].notes.join()).toContain('未证实')
  })
  it('marks same-day disclosure without result as pending (待核), in upcoming', () => {
    const t = buildTrack(file([ev({ date: '2026-03-01' })], asOf), 'us', 'AAA')
    expect(t.upcoming[0].phase).toBe('pending')
    expect(t.history).toHaveLength(0)
    const withResult = buildTrack(file([ev({ date: '2026-03-01', result: res({ asOf: '2026-03-01' }) })], asOf), 'us', 'AAA')
    expect(withResult.history[0].phase).toBe('reported')
  })
  it('flags sign flip, small base and >100% but keeps the absolute difference', () => {
    const r = row([ev({ forecasts: [fc({ eps: -0.0289 })], result: res({ epsActual: 0.33 }) })])
    expect(r.eps.surprise?.abs).toBeCloseTo(0.3589)
    expect(r.eps.surprise?.flags).toEqual(['sign-flip', 'small-base', 'extreme'])
    const small = row([ev({ forecasts: [fc({ eps: 0.02 })], result: res({ epsActual: 0.03 }) })])
    expect(small.eps.surprise?.flags).toEqual(['small-base'])
    expect(row([ev({ result: res({ epsActual: 1.2 }) })]).eps.surprise?.flags).toEqual([])
  })
  it('same-event pairs are always disclosed as matched by date; revenue still needs equal non-null period end', () => {
    const r = row([ev({ result: res() })])
    expect(r.matchedByDate).toBe(true)
    expect(r.notes.join()).toContain('未独立确认')
    expect(r.revenue.surprise).not.toBeNull()
    expect(row([ev({ result: res({ revenuePeriodEnd: null }) })]).revenue.surprise).toBeNull()
    expect(row([ev({ periodEnd: null, result: res() })]).revenue.surprise).toBeNull()
  })
  it('does not compare a USD forecast with a CAD result', () => {
    expect(row([ev({ result: res({ currency: 'CAD' }) })]).eps.surprise).toBeNull()
  })
  it('notes a revenue actual whose period end is not confirmed for the row', () => {
    const r = row([ev({ forecasts: [], result: res({ revenuePeriodEnd: '2025-09-30' }) })])
    expect(r.revenue.notes.join()).toContain('未核对一致')
  })
})
