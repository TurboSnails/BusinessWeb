import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error 巡检脚本是纯 JS（无类型声明），这里只取阈值与 judgeDate 做一致性核对
import * as script from '../../../../scripts/data-freshness-check.mjs'

// 巡检脚本在模块顶层用 fileURLToPath 求仓库根目录；jsdom 环境下 import.meta.url 不是 file:，这里放宽，不影响被测函数
vi.mock('node:url', async importOriginal => {
  const actual = await importOriginal<typeof import('node:url')>()
  const fileURLToPath = (u: string | URL): string => { try { return actual.fileURLToPath(u) } catch { return '/' } }
  return { ...actual, default: { ...actual, fileURLToPath }, fileURLToPath }
})
import { FRESHNESS, frozenStatus, judgeLag, readingStatus, worstStatus } from './freshness'
import { MONITOR_RECORDS, factorGauges, nextReview, parseJsonl } from './records'

// 周六 2026-11-28 12:00 UTC：美股最近已落地交易日 11-27（11-26 感恩节休市），A 股 11-27
const NOW = new Date('2026-11-28T12:00:00Z')

type ScriptModule = {
  THRESHOLDS: Record<string, { unit: string; max: number }>
  judgeDate: (a: { observed: string; market: string; unit: string; max: number; now: Date }) => { status: string; lag?: number }
}
const loadScript = async (): Promise<ScriptModule> => script as ScriptModule

describe('滞后判断与数据新鲜度巡检一致', () => {
  it('阈值与巡检脚本同名同值', async () => {
    const { THRESHOLDS } = await loadScript()
    expect(FRESHNESS.dailyQuote).toEqual(THRESHOLDS.dailyQuote)
    expect(FRESHNESS.monthly).toEqual(THRESHOLDS.monthly)
  })

  it('同一观测日的滞后天数与过期结论和巡检 judgeDate 相同', async () => {
    const { judgeDate } = await loadScript()
    const cases: Array<[string, 'us' | 'cn', keyof typeof FRESHNESS]> = [
      ['2026-11-27', 'us', 'dailyQuote'], ['2026-11-20', 'us', 'dailyQuote'], ['2026-11-24', 'us', 'dailyQuote'],
      ['2026-11-21', 'cn', 'dailyQuote'], ['2026-11-27', 'cn', 'dailyQuote'],
      ['2026-10-31', 'us', 'monthly'], ['2026-10-10', 'us', 'monthly'],
    ]
    for (const [observed, market, key] of cases) {
      const t = FRESHNESS[key]
      const theirs = judgeDate({ observed, market, unit: t.unit, max: t.max, now: NOW })
      const ours = judgeLag(observed, t, NOW, market)
      expect(ours.lag, `${observed} ${market} ${key}`).toBe(theirs.lag)
      expect(ours.stale ? 'stale' : 'ok', `${observed} ${market} ${key}`).toBe(theirs.status)
    }
  })
})

describe('单个读数的状态', () => {
  const daily = (observed: string | null, notBefore?: string) =>
    readingStatus({ observed, threshold: FRESHNESS.dailyQuote, now: NOW, market: 'us', notBefore })

  it('落后不超过 3 个交易日为正常；4–6 个为滞后；超过 6 个为中断', () => {
    expect(daily('2026-11-27').status).toBe('ok')
    expect(daily('2026-11-23').status).toBe('ok') // 11-24、25、27 三个交易日
    expect(daily('2026-11-20').status).toBe('lagging')
    expect(daily('2026-11-18').status).toBe('lagging') // 6 个交易日
    expect(daily('2026-11-17').status).toBe('broken')
  })

  it('没有读数：第一笔应到之前为未开始，之后为中断；日期在未来为中断', () => {
    expect(daily(null, '2026-12-07').status).toBe('pending')
    expect(daily(null, '2026-11-01').status).toBe('broken')
    expect(daily(null).status).toBe('broken')
    expect(daily('2026-12-15').status).toBe('broken')
  })

  it('拒绝不可能的观测日，已有坏记录也不能当作未开始', () => {
    expect(daily('2026-11-31', '2026-12-07')).toMatchObject({ status: 'broken', lag: null })
    expect(daily('2026-00-10')).toMatchObject({ status: 'broken', lag: null })
    expect(daily('坏日期', '2026-12-07')).toMatchObject({ status: 'broken', lag: null })
    expect(daily(null, '2026-13-01')).toMatchObject({ status: 'broken', lag: null })
    expect(judgeLag('2026-02-29', FRESHNESS.monthly, NOW)).toMatchObject({ stale: true, lag: null })
    expect(judgeLag('2028-02-29', FRESHNESS.monthly, new Date('2028-03-01T12:00:00Z'))).toMatchObject({ stale: false, lag: 1 })
  })

  it('交易日观测按市场当地今天判断未来，仍接受提前于采集截止落地的当天数据', () => {
    const now = new Date('2026-11-27T01:00:00Z')
    expect(judgeLag('2026-11-27', FRESHNESS.dailyQuote, now, 'us')).toMatchObject({ stale: true, lag: null })
    expect(judgeLag('2026-11-27', FRESHNESS.dailyQuote, now, 'cn')).toMatchObject({ stale: false, lag: 0 })
    expect(daily('2026-11-29')).toMatchObject({ status: 'broken', lag: null })
  })

  it('月度读数按 45 天计', () => {
    const monthly = (observed: string) => readingStatus({ observed, threshold: FRESHNESS.monthly, now: NOW }).status
    expect(monthly('2026-10-31')).toBe('ok')
    expect(monthly('2026-10-14')).toBe('ok') // 45 天
    expect(monthly('2026-10-13')).toBe('lagging')
    expect(monthly('2026-08-30')).toBe('lagging') // 正好 90 天
    expect(monthly('2026-08-28')).toBe('broken')
    expect(monthly('2026-11-29')).toBe('broken')
  })
})

describe('按月冻结的记录', () => {
  it('第一个冻结月结束前为未开始；结束后 45 天内未写仍正常，之后滞后、再翻倍为中断', () => {
    expect(frozenStatus({ lastFrozen: null, since: '2026-12', now: NOW }).status).toBe('pending')
    expect(frozenStatus({ lastFrozen: null, since: '2026-12', now: new Date('2027-01-14T12:00:00Z') }).status).toBe('ok')
    expect(frozenStatus({ lastFrozen: null, since: '2026-12', now: new Date('2027-01-15T12:00:00Z') }).status).toBe('lagging')
    expect(frozenStatus({ lastFrozen: null, since: '2026-12', now: new Date('2027-03-05T12:00:00Z') }).status).toBe('broken')
  })

  it('已有冻结行时，从最近冻结月的月末算起；记录期满后不再期待新行', () => {
    expect(frozenStatus({ lastFrozen: '2026-12', since: '2026-12', now: new Date('2027-02-10T00:00:00Z') }).status).toBe('ok')
    expect(frozenStatus({ lastFrozen: '2026-12', since: '2026-12', now: new Date('2027-02-20T00:00:00Z') }).status).toBe('lagging')
    expect(frozenStatus({ lastFrozen: '2027-11', since: '2026-12', until: '2027-11', now: new Date('2028-06-01T00:00:00Z') }).status).toBe('ok')
  })

  it('以 UTC 月界线确认冻结，最后一期也必须等到月末过后', () => {
    const period = { lastFrozen: '2026-12', since: '2026-12', until: '2026-12' }
    expect(frozenStatus({ ...period, now: NOW })).toMatchObject({ status: 'broken', lag: null })
    expect(frozenStatus({ ...period, now: new Date('2027-01-01T03:59:59+04:00') })).toMatchObject({ status: 'broken', lag: null })
    expect(frozenStatus({ ...period, now: new Date('2027-01-01T04:00:00+04:00') })).toMatchObject({ status: 'ok', lag: null })
    expect(frozenStatus({ ...period, until: undefined, now: NOW })).toMatchObject({ status: 'broken', lag: null })
    expect(frozenStatus({ ...period, lastFrozen: null, now: NOW })).toMatchObject({ status: 'pending', lag: null })
  })

  it('拒绝无效月份及超出登记区间的冻结行', () => {
    const period = { lastFrozen: '2026-10', since: '2026-10', until: '2026-11', now: NOW }
    const badMonths = [
      { lastFrozen: '无效月份' }, { lastFrozen: '2026-13' }, { lastFrozen: '2026-09' },
      { lastFrozen: '2026-12', until: '2026-10' }, { since: '2026-00' }, { until: '2026-09' },
    ]
    for (const fields of badMonths) {
      expect(frozenStatus({ ...period, ...fields })).toMatchObject({ status: 'broken', lag: null })
    }
  })

  it('研究数据晚到的记录按写定的「3 个月仍缺则带缺项冻结」放宽', () => {
    const at = new Date('2027-02-20T00:00:00Z')
    expect(frozenStatus({ lastFrozen: '2026-12', since: '2026-12', now: at, graceDays: 93 }).status).toBe('ok')
  })

  it('合并取最差；全部未开始才算未开始', () => {
    expect(worstStatus(['ok', 'pending'])).toBe('ok')
    expect(worstStatus(['pending', 'pending'])).toBe('pending')
    expect(worstStatus(['ok', 'lagging', 'broken'])).toBe('broken')
    expect(worstStatus([])).toBe('none')
  })
})

describe('登记表', () => {
  it('包含任务点名的全部记录，且每条都有登记号与起始日', () => {
    const ids = MONITOR_RECORDS.map(r => r.id)
    for (const id of ['macro-posture', 'vol-target', 'defensive-tilt', 'sector-rotation', 'style-rotation', 'late-cycle', 'etf-timing', 'crypto-l039', 'erp-l057', 'factorlab-cn', 'factorlab-hk', 'factorlab-us']) {
      expect(ids).toContain(id)
    }
    for (const r of MONITOR_RECORDS) {
      expect(r.ledger).toMatch(/L-\d{3}/)
      expect(r.start.length).toBeGreaterThan(0)
    }
  })

  it('下一个复核日取今天及以后最早的一个，年月按当月月末计', () => {
    const reviews = [{ date: '2027-11', label: 'b' }, { date: '2027-05', label: 'a' }, { date: '2026-11', label: 'past?' }]
    expect(nextReview(reviews, NOW)?.label).toBe('past?') // 2026-11 月末尚未过
    expect(nextReview(reviews, new Date('2026-12-01T00:00:00Z'))?.label).toBe('a')
    expect(nextReview([], NOW)).toBeNull()
  })

  it('因子撤下进度：未满 24 期不判；满 24 期且 t 值低于 −1 提示应撤下', () => {
    const [young, old, gone] = factorGauges({
      a: { rows: [{ month: '2027-01', n_periods: 2, nw_t: null }] },
      b: { rows: [{ month: '2028-11', n_periods: 24, nw_t: -1.3 }] },
      c: { withdrawn: true, rows: [] },
    })
    expect(young.distance).toContain('还差 22 期')
    expect(old.distance).toContain('应撤下')
    expect(gone.distance).toBe('已撤下')
  })

  it('逐行留档：站点回退的网页内容不算记录', () => {
    expect(parseJsonl('<!doctype html><html></html>')).toEqual([])
    expect(parseJsonl('{"date":"2026-12-01"}\n\n{"date":"2026-12-02"}\nnot json')).toHaveLength(2)
  })
})
