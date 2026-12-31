/**
 * 选股器前端指标（design 第 4.1 节）。MVP 列直接读发布文件；估值列公式与
 * scripts/lib/screener/fields.mjs 的 issuerMarketCapUsd / valuationMetrics 一致，
 * 对 __fixtures__/valuation-cases.json 必须得出相同结果。LIC-USQ 通过前 VALUATION_OPEN 为 false，
 * 页面、筛选、导出都不使用估值列。
 */
import { SCREENER_FLAG, VALUATION_METRIC_KEYS, type ValuationMetricKey } from './types'

export const VALUATION_OPEN = false

export const SHARES_MAX_AGE_DAYS = 120

export const REVENUE_LINKED_KEYS = new Set([
  'revenue', 'grossMargin', 'opMargin', 'netMargin', 'revenueYoY', 'revenueCagr3y',
  'revenueFy0', 'revenueFy1', 'revenueFy2', 'revenueFy3',
])

const DAY = 864e5
const daysBetween = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / DAY

export interface CapSecurity {
  id: string
  kind: 'common' | 'ads' | 'unlisted-common'
  listed: boolean
  quoteCcy: string | null
  shares: number | null
  sharesAsOf: string | null
  underlyingPerUnit: number | null
  convertsTo: string | null
  primary?: boolean
}

export interface CapQuote {
  close: number | null
  quoteCcy?: string | null
  splitsSinceSharesAsOf: number | null
  high52?: number | null
  ma200?: number | null
}

export function issuerMarketCap(
  securities: CapSecurity[],
  quotes: Map<string, CapQuote>,
  fxUsd: (ccy: string | null | undefined) => number | null,
  quoteDate: string,
): { value: number | null; reason: string | null } {
  const fail = (reason: string) => ({ value: null, reason })
  const classes = securities.filter(s => s.kind === 'common' || s.kind === 'unlisted-common')
  if (!classes.length) return fail('no-common-class')
  const byId = new Map(securities.map(s => [s.id, s]))
  const priceUsd = (id: string) => {
    const s = byId.get(id), q = quotes.get(id)
    if (!s?.listed || !(q?.close != null && q.close > 0)) return { error: 'price-missing' as const }
    const fx = fxUsd(q.quoteCcy ?? s.quoteCcy)
    if (!(fx != null && fx > 0)) return { error: 'fx-missing' as const }
    return { usd: q.close * fx, split: q.splitsSinceSharesAsOf ?? null }
  }
  let total = 0
  for (const c of [...classes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!(c.shares != null && c.shares > 0)) return fail('shares-missing')
    if (!c.sharesAsOf || daysBetween(c.sharesAsOf, quoteDate) > SHARES_MAX_AGE_DAYS) return fail('shares-stale')
    let p: { usd?: number; split?: number | null; error?: string }
    if (c.kind === 'common' && c.listed) {
      if (c.underlyingPerUnit !== 1) return fail('class-unknown')
      p = priceUsd(c.id)
    } else if (c.kind === 'unlisted-common' && c.convertsTo) {
      if (!(c.underlyingPerUnit != null && c.underlyingPerUnit > 0)) return fail('conversion-missing')
      p = priceUsd(c.convertsTo)
      if (p.usd != null) p = { ...p, usd: p.usd * c.underlyingPerUnit }
    } else {
      const ads = securities.filter(s => s.kind === 'ads' && s.listed && s.convertsTo === c.id).sort((a, b) => (a.id < b.id ? -1 : 1))[0]
      if (!ads) return fail('price-missing')
      if (!(ads.underlyingPerUnit != null && ads.underlyingPerUnit > 0)) return fail('ADR_RATIO_MISSING')
      p = priceUsd(ads.id)
      if (p.usd != null) p = { ...p, usd: p.usd / ads.underlyingPerUnit }
    }
    if (p.error) return fail(p.error)
    if (p.split == null || !(p.split > 0)) return fail('split-unknown')
    total += (p.usd ?? 0) * c.shares * p.split
  }
  return { value: total, reason: null }
}

export function valuationMetrics(
  f: { v?: Record<string, number | null>; reportCcy?: string; flags?: number } | null,
  mcapUsd: number | null,
  fxUsd: (ccy: string | null | undefined) => number | null,
  quote: CapQuote | null = null,
): Record<ValuationMetricKey, number | null> {
  const out = Object.fromEntries(VALUATION_METRIC_KEYS.map(k => [k, null])) as Record<ValuationMetricKey, number | null>
  const v = f?.v ?? {}
  const ratio = (a: number | null | undefined, b: number | null | undefined) => (a != null && b != null && b !== 0 ? a / b - 1 : null)
  out.pctFrom52wHigh = quote?.close != null && quote.close > 0 && quote?.high52 != null && quote.high52 > 0 ? ratio(quote.close, quote.high52) : null
  out.vsMa200 = quote?.close != null && quote.close > 0 && quote?.ma200 != null && quote.ma200 > 0 ? ratio(quote.close, quote.ma200) : null
  const fx = fxUsd(f?.reportCcy)
  if (!(mcapUsd != null && mcapUsd > 0) || !(fx != null && fx > 0)) return out
  out.mcap = mcapUsd
  const usd = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : x * fx)
  const pos = (x: number | null | undefined) => (x != null && x > 0 ? x : null)
  const div = (a: number | null, b: number | null) => (a != null && b != null ? a / b : null)
  out.pe = div(mcapUsd, pos(usd(v.netIncome)))
  out.ps = div(mcapUsd, pos(usd(v.revenue)))
  out.pb = div(mcapUsd, pos(usd(v.equity)))
  const financial = ((f?.flags ?? 0) & SCREENER_FLAG.FINANCIAL) !== 0
  if (!financial && v.totalDebt != null && v.cashAndSti != null && pos(v.operatingIncome) != null) {
    const ev = mcapUsd + (usd(v.totalDebt + (v.preferred ?? 0) + (v.minority ?? 0) - v.cashAndSti) ?? 0)
    const ebit = usd(v.operatingIncome)
    out.evEbit = ebit != null && ebit !== 0 ? ev / ebit : null
  }
  out.fcfYield = div(usd(v.fcf), mcapUsd)
  out.divYield = div(usd(v.dividendsPaid), mcapUsd)
  return out
}

export function revenueUnverified(flags: number): boolean {
  return (flags & SCREENER_FLAG.REVENUE_UNVERIFIED) !== 0
}
