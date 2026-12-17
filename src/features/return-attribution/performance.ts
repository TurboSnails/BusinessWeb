import type { BenchmarkSeries } from './benchmarkData'
import type { ExternalFlow } from './types'
import { xirr } from './xirr'
import { twr } from './twr'

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000
export function percent(n: number | null, unit = '%') {
  if (n === null || !Number.isFinite(n)) return '—'
  if (Math.abs(n) < 1e-12) return '0.00' + unit
  const abs = Math.abs(n) * 100
  return (n > 0 ? '+' : n < 0 ? '−' : '') + (abs > 0 && abs < 0.005 ? '<0.01' :
    abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + unit
}

function annual(flows: readonly ExternalFlow[], asOf: string, ending: bigint) {
  return xirr([...flows.map(f => ({ date: f.date, amount: -f.amount })), { date: asOf, amount: ending }])
}
export function performance(flows: readonly ExternalFlow[], asOf: string, ending: bigint | null) {
  const missing = flows.filter(f => f.before === null)
  const span = flows.length ? days(flows[0].date, asOf) : 0
  return {
    span, missing,
    annual: ending === null ? { rate: null, reason: '缺少期末估值' } : annual(flows, asOf, ending),
    linked: missing.length ? { rate: null, reason: '缺少资金变动前的账户总资产', segments: [] } :
      twr(flows, asOf, ending),
  }
}

// 只向过去找收盘。收盘和人民币中间价各有自己的交易日历。
export const MAX_LOOKBACK = 4
function quoteAt(points: [string, number][], date: string, name: string) {
  let lo = 0, hi = points.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (points[mid][0] <= date) lo = mid + 1
    else hi = mid
  }
  const point = points[lo - 1]
  if (!point || days(point[0], date) > MAX_LOOKBACK || !Number.isFinite(point[1]) || point[1] <= 0)
    throw new Error(date + ' 缺少有效的' + name)
  return point
}

export function benchmarkAt(series: BenchmarkSeries, foreign: boolean, date: string) {
  const [priceDate, price] = quoteAt(series.prices, date, '基准收盘数据')
  const [fxDate, fx] = foreign ? quoteAt(series.fx, date, '人民币中间价') : [date, 1] as const
  return { date, priceDate, price, fxDate, fx, cny: price * fx }
}
type Quote = ReturnType<typeof benchmarkAt>
export interface Comparison {
  cumulative: number | null
  annual: number | null
  profit: bigint | null
  ending: bigint | null
  prices: Quote[]
  reason: string
}

export function compare(flows: readonly ExternalFlow[], asOf: string, series: BenchmarkSeries, foreign: boolean): Comparison {
  const result: Comparison = { cumulative: null, annual: null, profit: null, ending: null, prices: [], reason: '' }
  if (!flows.length) return { ...result, reason: '需要先记录投入' }
  const quotes = new Map<string, Quote>()
  function at(day: string) {
    const existing = quotes.get(day)
    if (existing) return existing
    const q = benchmarkAt(series, foreign, day)
    quotes.set(day, q)
    return q
  }
  try {
    const start = at(flows[0].date)
    const end = at(asOf)
    result.cumulative = end.cny / start.cny - 1
    // 同额申赎允许小数份额。只在最终估值时舍入至分，不为超额取款假设融资。
    let units = 0
    let principal = 0n
    for (const f of flows) {
      const unitPrice = at(f.date).cny
      if (!Number.isSafeInteger(Number(f.amount))) throw new Error('金额超出可靠计算范围')
      units += Number(f.amount) / unitPrice
      principal += f.amount
      if (units * unitPrice < -0.5) throw new Error(f.date + ' 的出金超过基准模拟余额，无法按相同流水比较')
      units = Math.max(0, units)
    }
    const final = Math.round(units * end.cny)
    if (!Number.isSafeInteger(final)) throw new Error('模拟余额超出可靠计算范围')
    result.ending = BigInt(final)
    result.profit = result.ending - principal
    const irr = annual(flows, asOf, result.ending)
    result.annual = irr.rate
    result.reason = irr.reason
  } catch (e) {
    result.reason = e instanceof Error ? e.message : '基准数据不完整'
  }
  result.prices = [...quotes.values()].sort((a, b) => a.date.localeCompare(b.date))
  return result
}
