import { expect, it } from 'vitest'
import { MID_TERM_THEMES, midTermTheme } from '../../data/midTermThemes'
import { reprice, review, reviewLabel, REVIEW_DAY } from './review'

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
  expect(reviewLabel(intel)).toContain('比例失真')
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
