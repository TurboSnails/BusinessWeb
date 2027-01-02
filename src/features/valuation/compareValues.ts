import { METHODS, METHOD_LABELS, type Method, type ScenarioKey, type ValuationReport } from './types'

type Report = ValuationReport
const day = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value

// 倍数法的 price 可能对应预测年。DCF 的 price 已折现，不能再次折现。
export function presentValue(report: Report, method: Method, scenario: ScenarioKey = 'base') {
  const r = report.results[scenario][method]
  const cashflow = method === 'dcf' || method === 'multistage'
  if (r.status !== 'calculated' || r.price === null || !report.assumptions.methodSuitability[method].applicable) return null
  const price = cashflow ? r.price : r.presentPrice
  return price != null && Number.isFinite(price) ? price : null
}

export function snapshotPrice({ snapshot }: Report) {
  const p = snapshot.facts.price
  return p?.status === 'available' && p.basis === 'spot' && p.currency === snapshot.security.quoteCurrency &&
    p.unit === 'currency/share' && p.value != null && p.value > 0 && day(p.periodEnd) && day(snapshot.asOf) &&
    p.periodEnd <= snapshot.asOf ? p.value : null
}

export function methodRange(report: Report) {
  const results = METHODS.flatMap(method => {
    const price = presentValue(report, method)
    return price !== null && price > 0 ? [{ method, price }] : []
  }).sort((a,b) => a.price - b.price)
  const low = results[0], high = results.at(-1)
  if (!high || low.price.toFixed(2) === high.price.toFixed(2)) return null
  return { low, high }
}

// 只限制界面上的百分比和报价两侧提示，保留旧报价与原始日期以便复核。
export function comparableQuote(report: Report) {
  const spot = snapshotPrice(report)
  return spot !== null && Date.parse(report.snapshot.asOf) - Date.parse(report.snapshot.facts.price.periodEnd) <= 7 * 86400000
    ? spot : null
}

export function disagreements(a: Report, b: Report): string[] {
  if (a.assumptions.scenarios.base.year !== b.assumptions.scenarios.base.year ||
      JSON.stringify(a.snapshot) !== JSON.stringify(b.snapshot)) return []
  const spot = comparableQuote(a)
  const messages: string[] = []
  for (const m of METHODS) {
    if (a.assumptions.methodSuitability[m].applicable !== b.assumptions.methodSuitability[m].applicable) {
      messages.push(METHOD_LABELS[m] + ' 的适用性判断不同')
      continue
    }
    const x = presentValue(a, m), y = presentValue(b, m)
    if (spot === null || x === null || y === null) continue
    const quote = Number(spot.toFixed(2))
    const from = Number(x.toFixed(2)), to = Number(y.toFixed(2))
    if ((from < quote && to > quote) || (from > quote && to < quote))
      messages.push(METHOD_LABELS[m] + ' 的现值分别位于快照报价两侧')
  }
  return messages
}

// 只用已有报告里可核对的实际营收期末，不能把预计披露日、行情日当成财报更新。
export function laterPeriod(current: Report, history: Report[]) {
  const a = current.snapshot
  const revenue = a.facts.revenue
  if (!revenue || !['annual','quarter','ttm'].includes(revenue.basis) ||
    revenue.status !== 'available' || revenue.value == null || !day(revenue.periodEnd) ||
    !day(a.asOf) || revenue.periodEnd > a.asOf) return null
  let latest: Report | null = null
  for (const other of history) {
    const b = other.snapshot, next = b.facts.revenue
    if (a.security.market !== b.security.market || a.security.code !== b.security.code ||
        !next || next.status !== 'available' || next.value == null || next.basis !== revenue.basis ||
        next.unit !== revenue.unit || next.currency !== revenue.currency ||
        !day(next.periodEnd) || !day(b.asOf) || next.periodEnd > b.asOf ||
        next.periodEnd <= revenue.periodEnd) continue
    if (!latest || latest.snapshot.facts.revenue.periodEnd < next.periodEnd) latest = other
  }
  return latest
}
