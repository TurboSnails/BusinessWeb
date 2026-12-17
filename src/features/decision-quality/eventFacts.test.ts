import { describe, expect, it } from 'vitest'
import type { EarningsEvent, EarningsTrackFile, Result } from '../research-hub/earningsTrack'
import { eventFacts } from './eventFacts'
import type { Subject } from './types'

const TODAY = '2026-12-18'
const subj = (market: Subject['market'], code: string): Subject =>
  ({ market, code, decision: { at: '2026-10-20T08:00:00.000Z', action: 'watch', why: 'w', wrong: 'x', nextCheck: '2026-11-30' } })
const res = (o: Partial<Result> = {}): Result =>
  ({ asOf: '2026-11-14', epsActual: 2.1, revenueActual: null, currency: 'USD', source: 'yahoo', revenuePeriodEnd: null, ...o })
const ev = (o: Partial<EarningsEvent> = {}): EarningsEvent =>
  ({ market: 'us', code: 'AAPL', name: '苹果', date: '2026-11-02', period: 'FY2026Q4', periodEnd: null, forecasts: [], result: res(), ...o })
const file = (events: EarningsEvent[], asOf = '2026-12-17'): EarningsTrackFile => ({ schemaVersion: 1, asOf, events })

describe('eventFacts', () => {
  it('美股别名 ndx/adr 与 us 同一证券；EPS 原值', () => {
    const r = eventFacts(file([ev({ market: 'ndx' })]), subj('us', 'AAPL'), TODAY)
    expect(r.facts).toHaveLength(1)
    expect(r.facts[0]).toMatchObject({ window: 'event', period: 'FY2026Q4', end: null, disclosed: '2026-11-02', asOf: '2026-11-14', metric: 'eps', value: 2.1, unit: 'USD' })
    expect(r.facts[0].note).toContain('EPS 可能经过调整，每股单位待核')
    expect(r.facts[0].note).not.toMatch(/ADS|；/)
  })
  it('港股与 A 股隔离：同数字代码不串', () => {
    const f = file([ev({ market: 'cn', code: '000700', period: 'FY2026Q3', periodEnd: '2026-09-30' }), ev({ market: 'hk', code: '00700', period: null, periodEnd: '2026-09-30' })])
    expect(eventFacts(f, subj('hk', '700'), TODAY).facts.map(x => x.value)).toHaveLength(1)
    expect(eventFacts(f, subj('cn', '000700'), TODAY).facts).toHaveLength(1)
    expect(eventFacts(f, subj('cn', '000701'), TODAY).facts).toHaveLength(0)
  })
  it('营收：期末一致才出，除 1e8，cnReport 备注累计口径', () => {
    const e = ev({ market: 'cn', code: '000100', period: 'FY2026Q3', periodEnd: '2026-09-30', result: res({ currency: 'CNY', source: 'cnReport', revenueActual: 138756474276, revenuePeriodEnd: '2026-09-30' }) })
    const r = eventFacts(file([e]), subj('cn', '000100'), TODAY)
    const rev = r.facts.find(x => x.metric === 'reportedRevenue')
    expect(rev).toMatchObject({ value: 1387.56474276, unit: '亿CNY', end: '2026-09-30' })
    expect(rev?.note).toMatch(/年初至今累计/)
    const bad = ev({ ...e, result: res({ ...e.result!, revenuePeriodEnd: '2026-06-30' }) })
    expect(eventFacts(file([bad]), subj('cn', '000100'), TODAY).facts.map(x => x.metric)).toEqual(['eps'])
    const none = ev({ ...e, result: res({ ...e.result!, revenuePeriodEnd: null }) })
    expect(eventFacts(file([none]), subj('cn', '000100'), TODAY).facts.map(x => x.metric)).toEqual(['eps'])
  })
  it('无明确财期不出值；仅真实期末日用期末作财期', () => {
    expect(eventFacts(file([ev({ period: null })]), subj('us', 'AAPL'), TODAY).facts).toEqual([])
    expect(eventFacts(file([ev({ period: '第三季度业绩', periodEnd: '2026-02-30' })]), subj('us', 'AAPL'), TODAY).facts).toEqual([])
    expect(eventFacts(file([ev({ period: '第三季度业绩', periodEnd: '2026-09-30' })]), subj('us', 'AAPL'), TODAY).facts[0]).toMatchObject({ period: '2026-09-30', end: '2026-09-30' })
  })
  it('日期链 date<=result.asOf<=file.asOf<=today，期末不晚于披露', () => {
    const s = subj('us', 'AAPL')
    expect(eventFacts(file([ev({ result: res({ asOf: '2026-11-01' }) })]), s, TODAY).facts).toEqual([])
    expect(eventFacts(file([ev({ result: res({ asOf: '2026-12-20' }) })]), s, TODAY).facts).toEqual([])
    expect(eventFacts(file([ev()], '2026-12-19'), s, TODAY).facts).toEqual([])
    expect(eventFacts(file([ev({ periodEnd: '2026-11-30' })]), s, TODAY).facts).toEqual([])
  })
  it('缺币种、EPS 为空不出值', () => {
    const s = subj('us', 'AAPL')
    expect(eventFacts(file([ev({ result: res({ currency: null }) })]), s, TODAY).facts).toEqual([])
    expect(eventFacts(file([ev({ result: res({ epsActual: null }) })]), s, TODAY).facts).toEqual([])
  })
  it('同财期重复或冲突全部拒绝并给出警告；预测不当实际', () => {
    const s = subj('us', 'AAPL')
    const dup = file([ev(), ev({ date: '2026-11-03', result: res({ epsActual: 9 }) })])
    const r = eventFacts(dup, s, TODAY)
    expect(r.facts).toEqual([])
    expect(r.warning).toMatch(/2/)
    const fcOnly = ev({ result: null, forecasts: [{ asOf: '2026-10-01', eps: 2, revenue: 1, currency: 'USD', source: 'yahoo', analysts: 3, revenueAnalysts: 3 }] })
    expect(eventFacts(file([fcOnly]), s, TODAY).facts).toEqual([])
  })
  it('periodEnd 非空但日期非法：即使有 FY 标签也拒收', () => {
    expect(eventFacts(file([ev({ periodEnd: '2026-02-30' })]), subj('us', 'AAPL'), TODAY).facts).toEqual([])
    expect(eventFacts(file([ev({ periodEnd: 'abc' })]), subj('us', 'AAPL'), TODAY).facts).toEqual([])
  })
  it('币种仅限三位大写代码', () => {
    for (const currency of ['usd', 'US', 'USDT', ' USD', '']) {
      expect(eventFacts(file([ev({ result: res({ currency }) })]), subj('us', 'AAPL'), TODAY).facts).toEqual([])
    }
  })
  it('ADR 提示 ADS，营收备注不提 ADS；cnReport 与来源不明的港股有各自提示', () => {
    const adr = eventFacts(file([ev({ market: 'adr', code: 'BIDU' })]), subj('adr', 'BIDU'), TODAY).facts[0]
    expect(adr.note).toMatch(/ADR 的 EPS 须核对是否按 ADS 计/)
    const hkRev = ev({ market: 'hk', code: '09868', period: null, periodEnd: '2026-09-30', result: res({ currency: 'CNY', revenueActual: 2e10, revenuePeriodEnd: '2026-09-30' }) })
    const hk = eventFacts(file([hkRev]), subj('hk', '09868'), TODAY).facts
    expect(hk.find(f => f.metric === 'reportedRevenue')?.note).not.toMatch(/ADS/)
    expect(hk[0].note).not.toMatch(/ADR/)
    const odd = ev({ market: 'hk', code: '09868', period: null, periodEnd: '2026-09-30', result: res({ currency: 'HKD', source: 'manual' }) })
    expect(eventFacts(file([odd]), subj('hk', '09868'), TODAY).facts[0].note).toMatch(/口径不明/)
    const cn = ev({ market: 'cn', code: '000100', result: res({ currency: 'CNY', source: 'cnReport' }) })
    expect(eventFacts(file([cn]), subj('cn', '000100'), TODAY).facts[0].note).toMatch(/年初至今累计口径/)
  })
})
