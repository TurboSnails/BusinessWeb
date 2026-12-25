import { expect, it } from 'vitest'
import { MID_TERM_THEMES, midTermTheme } from '../../data/midTermThemes'
import { OUTSIDE_REVIEWS } from '../research/outsideReviews'
import { newerReview, reachedNow, reprice, review, reviewLabel, REVIEW_DAY } from './review'

it('复核覆盖各题材，报价来自正确市场且不晚于复核日，合并概念股独立列为待核', () => {
  const entries = MID_TERM_THEMES.flatMap(t => t.companies.map(c => review(t.id, c)))
  expect(entries).toHaveLength(83)
  expect(entries.filter(r => !r.primary).map(r => r.rating)).toEqual(['等待证据'])
  expect(entries.filter(r => r.model)).toHaveLength(67)
  for (const r of entries) {
    for (const q of [r.primary,...r.others]) if (q) {
      expect(q.date <= REVIEW_DAY && q.date >= '2026-12-17').toBe(true)
      expect(q.value).toBeGreaterThan(0)
      expect(q.currency).toBe(q.code.endsWith('.HK') ? 'HKD' : q.code.endsWith('.T') ? 'JPY' : /^\d+$/.test(q.code) ? 'CNY' : 'USD')
    }
  }
  expect(entries.filter(r=>r.reached).map(r=>r.primary?.code).sort()).toEqual(['6880.HK','LRCX','MSFT','TSM'])
  expect(entries.filter(r=>r.changed)).toHaveLength(16)
})
it('交易币种、盈亏比区间和分母边界', () => {
  expect(reprice(20,'CNY',['HKD',10,40])).toBeUndefined()
  expect(reprice(20,'USD',['USD',10,40])?.ratio).toBe(2)
  for(const price of [9,10,40,42]) expect(reprice(price,'USD',['USD',10,40])?.ratio).toBeNull()
  const ai = midTermTheme('ai')
  const intel = review(ai.id,ai.companies.find(c=>c.code==='INTC')!)
  expect(reviewLabel(intel)).toContain('便宜价算不准')
  expect(intel.reached).toBe(false)
  expect(intel.rating).toBe('回避')
})
it('同一公司按题材与上市地分别评估，不将 A 股价格套入港元情景', () => {
  const lookup = (id: typeof MID_TERM_THEMES[number]['id'], code: string) => review(id,midTermTheme(id).companies.find(c=>c.code.startsWith(code))!)
  expect(lookup('robotics','002050').primary?.code).toBe('2050.HK')
  expect(lookup('robotics','002050').others[0].currency).toBe('CNY')
  expect(lookup('robotics','TSLA').model).toBeUndefined()
  expect(lookup('adas','TSLA').model?.base).toBe(210)
  expect(lookup('biotech-global','2269.HK').model).toBeUndefined()
})
it('是否到便宜价按每天的新报价重算；更早的报价不用；公司库有新结论就听新结论', () => {
  const theme = midTermTheme('biotech-global')
  const item = review(theme.id, theme.companies.find(c => c.code === 'LEGN')!)
  const line = item.model!.threshold
  expect(item.reached).toBe(false)
  expect(reachedNow(item)).toBe(false)
  expect(reachedNow(item, undefined, { LEGN: { day: '2026-12-22', value: line - 0.1 } })).toBe(true)
  expect(reachedNow(item, undefined, { LEGN: { day: item.primary!.date, value: line - 0.1 } })).toBe(false)
  expect(reachedNow(item, undefined, { LEGN: { day: '2026-12-22', value: item.model!.bear * 1.01 } })).toBe(false)
  const newer = { key: 'us:LEGN', market: 'us', code: 'LEGN', name: '传奇生物', rating: '观察', date: '2026-12-24', gate: 10, gap: 0.4 }
  expect(reachedNow(item, newer, { LEGN: { day: '2026-12-22', value: line - 0.1 } })).toBe(false)
  expect(reachedNow(item, { ...newer, gap: -0.01 })).toBe(true)
  expect(reachedNow(item, { ...newer, gap: -0.01, rating: '回避' })).toBe(false)
})
it('单独重算过、不在公司库的：用每天的报价看到没到新的便宜价，旧的便宜价不再算数', () => {
  const theme = MID_TERM_THEMES.find(t => t.companies.some(c => c.code === 'LEGN'))!
  const legn = theme.companies.find(c => c.code === 'LEGN')!
  const item = review(theme.id, legn)
  const at = (value: number) => ({ LEGN: { day: '2026-12-24', value } })
  const check = (value: number) => reachedNow(item, newerReview(OUTSIDE_REVIEWS, legn, at(value)), at(value))
  expect(newerReview(OUTSIDE_REVIEWS, legn)?.gap).toBeUndefined()
  expect([check(16.9), check(13.6), check(13.4)]).toEqual([false, false, true])
})
