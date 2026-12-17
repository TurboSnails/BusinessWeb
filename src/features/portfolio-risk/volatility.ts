import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import type { Series } from './replay'
import type { Portfolio } from './types'

export type VolatilityRow = {
  key: string
  weight: number
  own: number | null
  contribution: number | null
  share: number | null
  reason?: string
}
export type VolatilityResult = {
  rows: VolatilityRow[]
  covered: number
  unknown: number
  cash: number
  n: number
  skipped: number
  from: string | null
  to: string | null
  annual: number | null
  factor: number | null
  common: string[]
}

const MIN_RETURNS = 30
const MAX_GAP_DAYS = 7
const NEAR_ZERO = 1e-12
const dayMs = 86_400_000
const gap = (a: string, b: string) => (Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / dayMs

type Prices = { ok: true; byDay: Map<string, number> } | { ok: false; reason: string }

function prices(s: Series | undefined, start: string, end: string): Prices {
  if (!s) return { ok: false, reason: '缺少价格序列，未纳入波动计算' }
  const { dates, values } = s
  const bad = { ok: false, reason: '价格序列无效，未纳入波动计算' } as const
  if (!Array.isArray(dates) || !Array.isArray(values) || dates.length !== values.length) return bad
  const byDay = new Map<string, number>()
  let prev: string | null = null
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i]
    const v = values[i]
    if (typeof d !== 'string' || !validDate(d) || (prev !== null && d <= prev)) return bad
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return bad
    if (d >= start && d <= end) byDay.set(d, v)
    prev = d
  }
  if (s.weekly) return { ok: false, reason: '仅有周线，未纳入波动计算' }
  if (byDay.size < MIN_RETURNS + 1) return { ok: false, reason: `区间内日线不足 ${MIN_RETURNS + 1} 个，未纳入波动计算` }
  return { ok: true, byDay }
}

const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length
function cov(xs: number[], ys: number[]) {
  const mx = mean(xs)
  const my = mean(ys)
  let s = 0
  for (let i = 0; i < xs.length; i++) s += (xs[i] - mx) * (ys[i] - my)
  return s / (xs.length - 1)
}

/** 各持仓对组合年化波动的 Euler 贡献；未覆盖持仓与现金视为不变（收益 0）。 */
export function volatility(
  portfolio: Portfolio,
  series: Map<string, Series>,
  start: string,
  end: string,
): VolatilityResult {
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
  const lim = end < asOf ? end : asOf
  const T = Number(total)
  const items = ranked.map(([key, v]) => ({
    key, v, weight: Number(v) / T,
    px: prices(series.get(key), start, lim),
  }))
  const included = items.flatMap(i => i.px.ok ? [{ weight:i.weight, v:i.v, byDay:i.px.byDay }] : [])
  let coveredV = 0n
  for (const i of included) coveredV += i.v
  const covered = Number(coveredV) / T
  const unknown = Number(total - cash - coveredV) / T

  // 共同交易日
  let common: string[] = []
  if (included.length) {
    const first = included[0].byDay
    common = [...first.keys()].filter(d => included.every(i => i.byDay.has(d))).sort()
  }
  const rets = included.map(() => [] as number[])
  let skipped = 0
  let days = 0
  let from: string | null = null
  let to: string | null = null
  for (let t = 1; t < common.length; t++) {
    const g = gap(common[t - 1], common[t])
    if (g > MAX_GAP_DAYS) { skipped++; continue }
    included.forEach((it, j) => {
      const m = it.byDay
      rets[j].push(m.get(common[t])! / m.get(common[t - 1])! - 1)
    })
    days += g
    from ??= common[t - 1]
    to = common[t]
  }
  const n = rets.length ? rets[0].length : 0
  const ok = n >= MIN_RETURNS
  const factor = ok ? (365.25 * n) / days : null

  const rows: VolatilityRow[] = items.map(i => ({
    key: i.key, weight: i.weight, own: null, contribution: null, share: null,
    ...(i.px.ok ? {} : { reason: i.px.reason }),
  }))
  const out = { covered, unknown, cash: Number(cash) / T, n, skipped, from, to, common }
  if (!ok || factor === null) {
    if (included.length) {
      const why = `共同日线有效收益 ${n} 个，不足 ${MIN_RETURNS} 个`
      rows.forEach((r, k) => { if (items[k].px.ok) r.reason = why })
    }
    return { rows, ...out, annual: null, factor: null }
  }

  const rp = Array.from({ length: n }, (_, t) => included.reduce((s, it, j) => s + it.weight * rets[j][t], 0))
  const variance = cov(rp, rp)
  const annual = Math.sqrt(Math.max(0, variance) * factor)
  if (!Number.isFinite(annual)) throw Error('组合波动无效')
  let j = 0
  rows.forEach((r, k) => {
    if (!items[k].px.ok) return
    const ri = rets[j++]
    r.own = Math.sqrt(Math.max(0, cov(ri, ri)) * factor)
    if (!Number.isFinite(r.own)) throw Error('持仓波动无效')
    if (annual < NEAR_ZERO) {
      r.reason = '组合波动近零，不分解贡献'
      return
    }
    r.contribution = (items[k].weight * cov(ri, rp) * factor) / annual
    r.share = r.contribution / annual
  })
  return { rows, ...out, annual, factor }
}
