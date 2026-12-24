import { describe, expect, it } from 'vitest'
import { anchorOptions, evaluatePriceAlert } from './priceAlert'

const value = (kind?: string) => ({ low: 22.5, base: 30, date: kind === 'future' ? '2027-12-31' : null, primaryMethod: 'PE', ...(kind ? { kind } : {}) })
const base = (kind?: string) => ({
  valuation: { currency: 'CNY', asOf: '2026-12-16', value: value(kind) },
  autoDcf: { buyBelow: 16.7, currency: 'CNY', credibility: 'medium', priceDate: '2026-12-16', fair: 20, current: 25 },
  price: 25, today: '2026-12-16',
})

describe('anchorOptions 的期限口径', () => {
  it('future：不预填研究锚点、不对账，只留自动 DCF，并说明原因', () => {
    const b = anchorOptions(base('future'))
    expect(b.options.map(o => o.type)).toEqual(['dcf-buy-below'])
    expect(b.reconcile).toBeNull()
    expect(b.conflictNote).toBeUndefined()
    expect(b.timingNote).toContain('2027-12-31')
    expect(b.timingNote).toContain('未折现')
  })
  it('future 且没有 DCF：没有任何默认锚点', () => {
    expect(anchorOptions({ valuation: base('future').valuation, price: 25, today: '2026-12-16' }).options).toEqual([])
  })
  it('undated：不预填研究锚点、不对账，只留自动 DCF，并说明期限未定义', () => {
    const b = anchorOptions(base('undated'))
    expect(b.options.map(o => o.type)).toEqual(['dcf-buy-below'])
    expect(b.reconcile).toBeNull()
    expect(b.conflictNote).toBeUndefined()
    expect(b.timingNote).toContain('期限未定义')
    expect(b.timingNote).toContain('不作当下条件价锚点')
    expect(b.timingNote).not.toContain('未折现')
    expect(b.timingNote).not.toContain('历史口径')
  })
  it('undated 且没有 DCF：没有任何默认锚点', () => {
    expect(anchorOptions({ valuation: base('undated').valuation, price: 25, today: '2026-12-16' }).options).toEqual([])
  })
  it('缺省 kind（当下）与原行为一致，无期限说明；缺 kind 不视为 undated', () => {
    const b = anchorOptions(base())
    expect(b.options.map(o => o.type)).toEqual(['research-bear', 'research-base', 'dcf-buy-below'])
    expect(b.reconcile?.grade).toBe('conflict')
    expect(b.timingNote).toBeUndefined()
  })
  it('空输入', () => {
    expect(anchorOptions({})).toEqual({ options: [], reconcile: null })
  })
  it('已设的 research 锚点提醒规则不受影响', () => {
    const rule = { kind: 'price-below' as const, threshold: 30, currency: 'CNY' as const, anchor: { type: 'research-base' as const, value: 30, asOf: '2026-12-01' }, enabled: true, createdAt: '2026-12-01T00:00:00.000Z' }
    const obs = [{ price: 28, currency: 'CNY', date: '2026-12-16', source: 't' }]
    expect(evaluatePriceAlert(rule, obs, '2026-12-16', true).status).toBe('hit')
  })
})

describe('anchorOptions：自动 DCF 不参与判断', () => {
  const dcf = (over: object) => ({ buyBelow: 40, currency: 'CNY', credibility: 'medium', priceDate: '2026-12-16', fair: 50, current: 25, ...over })
  const run = (over: object) => anchorOptions({ valuation: base().valuation, autoDcf: dcf(over), price: 25, today: '2026-12-16' })
  it('恰好 2 倍照常作锚点；超过 2 倍或可信度低：不作锚点、不对账、给一句说明', () => {
    expect(run({}).options.map(o => o.type)).toContain('dcf-buy-below')
    expect(run({}).dcfNote).toBeUndefined()
    for (const over of [{ fair: 51 }, { credibility: 'low' }]) {
      const b = run(over)
      expect(b.options.map(o => o.type)).toEqual(['research-bear', 'research-base'])
      expect(b.reconcile).toBeNull()
      expect(b.conflictNote).toBeUndefined()
      expect(b.dcfNote).toContain('不拿它当条件价')
    }
  })
})
