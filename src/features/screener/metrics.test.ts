import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { issuerMarketCap, valuationMetrics, VALUATION_OPEN } from './metrics'
import type { CapQuote, CapSecurity } from './metrics'

const fixture = JSON.parse(readFileSync(resolve(__dirname, '__fixtures__/valuation-cases.json'), 'utf8')) as {
  fxUsd: Record<string, number>
  cases: Array<{
    name: string
    quoteDate: string
    fxOmit?: string[]
    securities: CapSecurity[]
    quotes: Record<string, CapQuote>
    fundamentals?: { reportCcy: string; flags: number; v: Record<string, number | null> }
    primaryQuote?: string
    expect: { mcap: number | null; reason: string | null; metrics?: Record<string, number | null>; notEqual?: Record<string, number> }
    variants?: Array<{ primary: string }>
  }>
}

describe('估值公式（许可未开放前只做夹具）', () => {
  it('默认关闭估值列', () => {
    expect(VALUATION_OPEN).toBe(false)
  })

  for (const c of fixture.cases) {
    it(c.name, () => {
      const fxUsd = (ccy: string | null | undefined) => (ccy && !(c.fxOmit ?? []).includes(ccy) ? fixture.fxUsd[ccy] ?? null : null)
      const quotes = new Map(Object.entries(c.quotes))
      const base = issuerMarketCap(c.securities, quotes, fxUsd, c.quoteDate)
      expect(base.reason).toBe(c.expect.reason)
      if (c.expect.mcap == null) expect(base.value).toBeNull()
      else expect(base.value).toBeCloseTo(c.expect.mcap, 4)
      for (const variant of c.variants ?? []) {
        const flipped = c.securities.map(s => ({ ...s, primary: s.id === variant.primary }))
        expect(issuerMarketCap(flipped, quotes, fxUsd, c.quoteDate).value).toBe(base.value)
      }
      if (c.fundamentals && c.expect.metrics) {
        const quote = c.primaryQuote ? c.quotes[c.primaryQuote] ?? null : null
        const metrics = valuationMetrics(c.fundamentals, base.value, fxUsd, quote)
        for (const [k, want] of Object.entries(c.expect.metrics)) {
          if (want == null) expect(metrics[k as keyof typeof metrics]).toBeNull()
          else expect(metrics[k as keyof typeof metrics]).toBeCloseTo(want, 6)
        }
        for (const [k, wrong] of Object.entries(c.expect.notEqual ?? {})) {
          expect(Math.abs((metrics[k as keyof typeof metrics] ?? 0) - wrong)).toBeGreaterThan(1)
        }
      }
    })
  }
})
