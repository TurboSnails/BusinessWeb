import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import type { Series } from './replay'
import type { Portfolio } from './types'

export type CorrelationPair = {
  left: string
  right: string
  r: number | null
  n: number
  from: string | null
  to: string | null
  reason?: 'missing' | 'invalid' | 'weekly' | 'insufficient' | 'constant'
}
export type CorrelationResult = {
  pairs: CorrelationPair[]
  covered: number
  missing: string[]
  omitted: number
}

const TOP = 20
const MIN_RETURNS = 30
const MAX_GAP_DAYS = 7
const dayMs = 86_400_000
const gap = (a: string, b: string) => (Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / dayMs

type Reason = NonNullable<CorrelationPair['reason']>
type Prices = { ok: true; byDay: Map<string, number> } | { ok: false; reason: Reason }

function prices(s: Series | undefined, start: string, end: string): Prices {
  if (!s) return { ok: false, reason: 'missing' }
  const { dates, values } = s
  if (!Array.isArray(dates) || !Array.isArray(values) || dates.length !== values.length) return { ok: false, reason: 'invalid' }
  const byDay = new Map<string, number>()
  let prev: string | null = null
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i]
    const v = values[i]
    if (typeof d !== 'string' || !validDate(d) || (prev !== null && d <= prev)) return { ok: false, reason: 'invalid' }
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return { ok: false, reason: 'invalid' }
    if (d >= start && d <= end) byDay.set(d, v)
    prev = d
  }
  if (s.weekly) return { ok: false, reason: 'weekly' }
  if (byDay.size < MIN_RETURNS + 1) return { ok: false, reason: 'insufficient' }
  return { ok: true, byDay }
}

function pair(left: string, right: string, a: Prices, b: Prices): CorrelationPair {
  const bad = (reason: Reason): CorrelationPair => ({ left, right, r: null, n: 0, from: null, to: null, reason })
  if (!a.ok) return bad(a.reason)
  if (!b.ok) return bad(b.reason)
  const common = [...a.byDay.keys()].filter(d => b.byDay.has(d)).sort()
  const xs: number[] = []
  const ys: number[] = []
  let from: string | null = null
  let to: string | null = null
  for (let i = 1; i < common.length; i++) {
    const d0 = common[i - 1]
    const d1 = common[i]
    if (gap(d0, d1) > MAX_GAP_DAYS) continue
    xs.push(a.byDay.get(d1)! / a.byDay.get(d0)! - 1)
    ys.push(b.byDay.get(d1)! / b.byDay.get(d0)! - 1)
    from ??= d0
    to = d1
  }
  const n = xs.length
  if (n < MIN_RETURNS) return { left, right, r: null, n, from, to, reason: 'insufficient' }
  if (xs.every(v => v === xs[0]) || ys.every(v => v === ys[0])) return { left, right, r: null, n, from, to, reason: 'constant' }
  const mx = xs.reduce((s, v) => s + v, 0) / n
  const my = ys.reduce((s, v) => s + v, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx
    const dy = ys[i] - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  const den = Math.sqrt(sxx * syy)
  const r = sxy / den
  if (!(den > 0) || !Number.isFinite(r)) return { left, right, r: null, n, from, to, reason: 'constant' }
  return { left, right, r: Math.max(-1, Math.min(1, r)), n, from, to }
}

/** 前 20 大非现金持仓两两日线简单收益 Pearson 相关；缺价/非法/周线/样本不足只标记，不补 0。 */
export function correlate(
  portfolio: Portfolio,
  series: Map<string, Series>,
  start: string,
  end: string,
): CorrelationResult {
  const { total, cash, holdings, asOf } = portfolio
  if (!validDate(asOf)) throw new Error(`估值日期非法：${asOf}`)
  if (!validDate(start)) throw new Error(`起点日期非法：${start}`)
  if (!validDate(end)) throw new Error(`终点日期非法：${end}`)
  if (start > end) throw new Error(`起点晚于终点：${start} > ${end}`)
  if (total <= 0n) throw new Error('总资产必须大于 0')
  if (cash < 0n) throw new Error('现金不能为负')

  let sum = cash
  const merged = new Map<string, bigint>()
  for (const h of holdings) {
    if (h.value < 0n) throw new Error(`持仓金额为负：${h.symbol}`)
    sum += h.value
    if (h.value === 0n) continue
    const k = `${h.currency}:${h.symbol}`
    merged.set(k, (merged.get(k) ?? 0n) + h.value)
  }
  if (sum !== total) throw new Error(`持仓加现金 ${sum} 与总额 ${total} 不一致`)

  const ranked = [...merged].sort((a, b) => (a[1] === b[1] ? (a[0] < b[0] ? -1 : 1) : a[1] > b[1] ? -1 : 1))
  const picked = ranked.slice(0, TOP)
  const lim = end < asOf ? end : asOf // 不越估值日
  const px = picked.map(([k]) => (start > lim ? ({ ok: false, reason: 'insufficient' } as Prices) : prices(series.get(k), start, lim)))

  const missing: string[] = []
  let cov = 0n
  picked.forEach(([k, v], i) => {
    if (px[i].ok) cov += v
    else missing.push(k)
  })

  const pairs: CorrelationPair[] = []
  for (let i = 0; i < picked.length; i++) {
    for (let j = i + 1; j < picked.length; j++) pairs.push(pair(picked[i][0], picked[j][0], px[i], px[j]))
  }
  return { pairs, covered: Number(cov) / Number(total), missing, omitted: ranked.length - picked.length }
}
