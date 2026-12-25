import { describe, expect, it } from 'vitest'
import { GRADE_LABEL, reconcileValuations, type ValuationSourceInput } from './reconcile'

const TODAY = '2026-11-30'
const src = (over: Partial<ValuationSourceInput> & Pick<ValuationSourceInput, 'kind' | 'base'>): ValuationSourceInput => ({
  currency: 'USD', asOf: '2026-11-27', ...over,
})

describe('reconcileValuations', () => {
  it('研究与自动 DCF 一个在现价上、一个在现价下 → conflict，不给合成值', () => {
    // 英伟达量级：研究 ~465、DCF ~50、现价 ~150
    const rec = reconcileValuations([
      src({ kind: 'research-valuation', base: 464.95, low: 350, high: 580 }),
      src({ kind: 'dcf-auto', base: 50.26, credibility: 'medium' }),
    ], { price: 150.49, currency: 'USD', today: TODAY })
    expect(rec.grade).toBe('conflict')
    expect(rec.straddle).toBe(true)
    expect(rec.central).toBeNull()
    expect(rec.dispersion).toBeCloseTo(464.95 / 50.26, 2)
    expect(rec.summary).toContain('高于现价')
    expect(rec.summary).toContain('低于现价')
    expect(rec.summary).toContain('方向相反')
    expect(GRADE_LABEL.conflict).toBe('有的说贵、有的说便宜')
  })

  it('同侧且离散度 ≤ 1.3 → consistent，给加权合成；同族只计权优先来源', () => {
    const rec = reconcileValuations([
      src({ kind: 'research-valuation', base: 100 }),
      src({ kind: 'research-scenarios', base: 90 }), // 同族，不计权
      src({ kind: 'dcf-auto', base: 110, credibility: 'high' }),
    ], { price: 80, currency: 'USD', today: TODAY })
    expect(rec.grade).toBe('consistent')
    expect(rec.straddle).toBe(false)
    expect(rec.central).toBeGreaterThan(100)
    expect(rec.central).toBeLessThan(110)
    expect(rec.sources.find(s => s.kind === 'research-scenarios')?.excluded).toMatch(/同属研究/)
    expect(rec.sources.find(s => s.kind === 'research-valuation')?.weight).toBeGreaterThan(0)
  })

  it('离散度 1.3–2 → spread；>2 → wide 且不合成', () => {
    const spread = reconcileValuations([
      src({ kind: 'research-valuation', base: 100 }),
      src({ kind: 'dcf-auto', base: 150 }),
    ], { price: 50, currency: 'USD', today: TODAY })
    expect(spread.grade).toBe('spread')
    expect(spread.central).not.toBeNull()

    const wide = reconcileValuations([
      src({ kind: 'research-valuation', base: 100 }),
      src({ kind: 'dcf-auto', base: 250 }),
    ], { price: 50, currency: 'USD', today: TODAY })
    expect(wide.grade).toBe('wide')
    expect(wide.central).toBeNull()
  })

  it('与现价相差 10 倍以上：不计权但仍参与方向；币种不同不计方向', () => {
    const outlier = reconcileValuations([
      src({ kind: 'research-valuation', base: 2000 }),
      src({ kind: 'dcf-auto', base: 40 }),
    ], { price: 100, currency: 'USD', today: TODAY })
    expect(outlier.sources.find(s => s.kind === 'research-valuation')?.outlier).toBe(true)
    expect(outlier.straddle).toBe(true)
    expect(outlier.grade).toBe('conflict')

    const ccy = reconcileValuations([
      src({ kind: 'research-valuation', base: 200, currency: 'CNY' }),
      src({ kind: 'dcf-auto', base: 40, currency: 'USD' }),
    ], { price: 100, currency: 'USD', today: TODAY })
    expect(ccy.sources.find(s => s.kind === 'research-valuation')?.excluded).toMatch(/币种/)
    expect(ccy.straddle).toBe(false)
  })

  it('只有一种方法 → single；没有可比 → none', () => {
    expect(reconcileValuations([src({ kind: 'dcf-auto', base: 50 })], { price: 40, currency: 'USD', today: TODAY }).grade).toBe('single')
    expect(reconcileValuations([], { price: 40, currency: 'USD', today: TODAY }).grade).toBe('none')
    expect(reconcileValuations([src({ kind: 'dcf-auto', base: 50, unreliable: '待核' })], { price: 40, currency: 'USD', today: TODAY }).grade).toBe('none')
  })
})
