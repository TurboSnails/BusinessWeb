import { describe, expect, it } from 'vitest'
import { dailyRecommendations } from '../strategy-guide/daily'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { premiumState, spActionPremiums } from './ownerPlanDomestic'

const date = '2026-12-30'
const now = new Date('2026-12-30T12:00:00Z')
const etf = { code: '513500', kind: 'etf', tracks: '标普 500', latest: { date, close: 1.01, iopv: 1 } }
const lof = { code: '161125', kind: 'lof', tracks: '标普 500', latest: { date, close: 1.02, nav: 1, navDate: '2026-12-29' } }
const file = {
  schemaVersion: 1, asOf: date, generatedAt: date + 'T07:00:00Z', status: 'complete', funds: [etf, lof],
  source: [{ id: 'test', url: null, fetchedAt: null }], frequency: 'daily', expectedLagDays: 3,
  calendar: 'cn', currency: 'CNY', units: {},
}
const check = (input: unknown) => premiumState(spActionPremiums(input, now), now).pick
const action = (premium: unknown) => dailyRecommendations({ premium }, now, [], false, {}, realRegistry).short[0]

describe('境内标普基金溢价的可用时间和报价来源', () => {
  it('盘中生成的文件在收盘后仍不可用，收盘时点本身允许核对', () => {
    const intraday = { ...file, generatedAt: date + 'T06:59:59Z' }
    expect(check(intraday)).toBeUndefined()
    expect(action(intraday)).toMatchObject({ state: '待更新' })
    expect(check(file)?.code).toBe('513500')
    expect(action(file).state).toBe('核对')
  })

  it('日历、频率、计价币种和交易日不符时不产生可执行读数', () => {
    for (const patch of [{ calendar: 'us' }, { frequency: 'weekly' }, { currency: 'USD' }]) {
      expect(check({ ...file, ...patch })).toBeUndefined()
    }
    for (const day of ['2026-12-27', '2027-01-01']) {
      const holiday = { ...file, asOf: day, generatedAt: day + 'T10:00:00Z',
        funds: [{ ...etf, latest: { ...etf.latest, date: day } }] }
      expect(spActionPremiums(holiday, new Date(day + 'T12:00:00Z'))).toEqual([])
    }
  })

  it('代码与品种不符、或日线冒用收盘参考净值时，不能抢占可信报价', () => {
    for (const bad of [
      { ...etf, kind: 'lof' },
      { ...etf, closeSource: 'sina' },
      { ...etf, latest: { ...etf.latest, quoteSource: 'daily' } },
      { ...etf, latest: { ...etf.latest, quoteSource: 'none' } },
    ]) {
      expect(check({ ...file, funds: [bad, lof] })).toMatchObject({ code: '161125', navDate: '2026-12-29' })
    }
  })

  it('LOF 只按已公布净值核对，备用日线仍可明确列出净值日期', () => {
    const bad = { ...lof, latest: { ...lof.latest, iopv: 2 } }
    expect(check({ ...file, funds: [bad] })).toMatchObject({ code: '161125', navDate: '2026-12-29', base: 1 })
    const fallback = { ...etf, closeSource: 'sina', latest: { ...lof.latest, quoteSource: 'daily', iopv: null } }
    expect(check({ ...file, funds: [fallback] })).toMatchObject({ code: '513500', navDate: '2026-12-29' })
  })
})
