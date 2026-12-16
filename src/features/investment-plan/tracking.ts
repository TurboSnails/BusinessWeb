// 组合跟踪：按研究持仓里记录的份额，从建仓日起「买入后一直持有」算每日组合市值（美元），和同样本金买 QQQ / SPY 对比。
// 价格用 portfolio-prices 的复权收盘价（含分红再投资），不算交易费用和税；纯函数，不读写存储。
// 日历 = 两只基准都有收盘价的美股交易日；加密资产（自然日序列）取同一天的收盘价，个别缺的日子沿用前一天。
import type { ResearchPosition } from './types'
import type { PriceSeries } from './modelPortfolio'
import { priceSymbolOf } from './volatility'

export const BENCHMARKS = ['QQQ', 'SPY'] as const
export type Benchmark = (typeof BENCHMARKS)[number]

/** 建仓时把剩余现金记成一行研究持仓用的标签 */
export const CASH_LABEL = '美元现金（建仓余数）'

/** 记成研究持仓的美元现金：没有代码、原币美元、只有金额没有份额，标签里有「现金」 */
export function isCashRow(row: Pick<ResearchPosition, 'label' | 'instrument' | 'candidateRef' | 'holding'>): boolean {
  const h = row.holding
  return !row.instrument && !row.candidateRef && !!h && h.currency === 'USD' && h.shares === null && h.amount !== null && /现金/.test(row.label)
}

export type TrackPosition = { id: string; label: string; symbol: string | null; shares: number; asOf: string | null }

export type TrackInputs = {
  positions: TrackPosition[]
  /** 记录的美元现金合计 */
  cashUsd: number
  /** 没记份额的研究持仓（不参与跟踪） */
  noShares: string[]
}

/** 研究持仓 → 跟踪用的输入：有份额的行、美元现金行 */
export function trackInputs(research: readonly ResearchPosition[]): TrackInputs {
  const positions: TrackPosition[] = []
  const noShares: string[] = []
  let cashUsd = 0
  for (const row of research) {
    if (isCashRow(row)) {
      cashUsd += Number(row.holding!.amount)
      continue
    }
    const shares = row.holding?.shares ? Number(row.holding.shares) : NaN
    if (!(shares > 0)) {
      noShares.push(row.label)
      continue
    }
    positions.push({ id: row.id, label: row.label, symbol: priceSymbolOf(row), shares, asOf: row.mark.asOf })
  }
  return { positions, cashUsd, noShares }
}

/** 序列对齐到给定日历：每天取不晚于这天的最近收盘价（沿用前值）；日历日早于序列首日为 null */
export function alignToCalendar(series: PriceSeries, calendar: readonly string[]): (number | null)[] {
  const out: (number | null)[] = []
  let j = 0
  let last: number | null = null
  for (const d of calendar) {
    while (j < series.dates.length && series.dates[j] <= d) {
      last = series.adjClose[j]
      j++
    }
    out.push(last)
  }
  return out
}

export type Drawdown = { depth: number; peak: string; trough: string }

/** 最大回撤（≤ 0）及其峰、谷日期 */
export function maxDrawdown(dates: readonly string[], values: readonly number[]): Drawdown {
  let peak = values[0] ?? 0
  let peakDate = dates[0] ?? ''
  let best: Drawdown = { depth: 0, peak: peakDate, trough: peakDate }
  for (let i = 0; i < values.length; i++) {
    if (values[i] > peak) {
      peak = values[i]
      peakDate = dates[i]
    }
    const dd = peak > 0 ? values[i] / peak - 1 : 0
    if (dd < best.depth) best = { depth: dd, peak: peakDate, trough: dates[i] }
  }
  return best
}

/** 年化：满一年（365 个自然日）才算，否则 null */
export function annualize(totalReturn: number, start: string, end: string): number | null {
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000
  if (!(days >= 365) || !(totalReturn > -1)) return null
  return (1 + totalReturn) ** (365.25 / days) - 1
}

export type SeriesStats = { totalReturn: number; annualized: number | null; drawdown: Drawdown; end: number }

function stats(dates: readonly string[], values: readonly number[]): SeriesStats {
  const total = values[values.length - 1] / values[0] - 1
  return {
    totalReturn: total,
    annualized: annualize(total, dates[0], dates[dates.length - 1]),
    drawdown: maxDrawdown(dates, values),
    end: values[values.length - 1],
  }
}

export type TrackedRow = {
  id: string
  label: string
  symbol: string
  shares: number
  p0: number
  p1: number
  v0: number
  v1: number
  /** 起点 / 现在占组合（含现金）的比例 */
  w0: number
  w1: number
  ret: number
  /** 对组合总收益的贡献（小数；×100 = 百分点） */
  contrib: number
}

export type ExcludedRow = { id: string; label: string; reason: 'no-price' | 'no-start-price' }

export type TrackingResult =
  | { state: 'no-positions'; excluded: ExcludedRow[] }
  /** 有价格的持仓都没有估值日，又没选起点 */
  | { state: 'no-start'; excluded: ExcludedRow[] }
  | { state: 'no-benchmark'; missing: string[] }
  | { state: 'no-dates'; start: string; excluded: ExcludedRow[] }
  | {
      state: 'ok'
      start: string
      /** 默认起点（各行估值日里最早的一天） */
      defaultStart: string | null
      end: string
      dates: string[]
      nav: number[]
      bench: Record<Benchmark, number[]>
      capital: number
      cashUsd: number
      rows: TrackedRow[]
      excluded: ExcludedRow[]
      summary: { portfolio: SeriesStats; bench: Record<Benchmark, SeriesStats> } | null
      /** 截止日比最新价格早（有价格文件没更新） */
      cappedBy: string | null
    }

/**
 * 买入持有净值。start 不传时用各行估值日（mark.asOf）里最早的一天；不是交易日则顺延到下一个交易日。
 * 同一起点、同样本金（起点组合市值，含现金）分别买入 QQQ、SPY 作对比。
 */
export function computeTracking(input: {
  positions: readonly TrackPosition[]
  cashUsd: number
  book: Readonly<Record<string, PriceSeries | undefined>>
  start?: string | null
  /** 盘中模拟建仓的成交价和同期基准价，在当日第一笔后续估值之前单列。 */
  opening?: Record<string, number>
}): TrackingResult {
  const missing = BENCHMARKS.filter(b => !input.book[b]?.dates.length)
  if (missing.length) return { state: 'no-benchmark', missing }
  const priced = input.positions.filter(p => p.symbol && input.book[p.symbol]?.dates.length)
  const noPrice: ExcludedRow[] = input.positions
    .filter(p => !priced.includes(p))
    .map(p => ({ id: p.id, label: p.label, reason: 'no-price' as const }))
  const asOfs = priced.map(p => p.asOf).filter((d): d is string => !!d).sort()
  const defaultStart = asOfs[0] ?? null
  const wantStart = input.start || defaultStart
  if (!priced.length) return { state: 'no-positions', excluded: noPrice }
  if (!wantStart) return { state: 'no-start', excluded: noPrice }

  const [q, s] = BENCHMARKS.map(b => input.book[b]!)
  const spySet = new Set(s.dates)
  let calendar = q.dates.filter(d => d >= wantStart && spySet.has(d))
  if (!calendar.length) return { state: 'no-dates', start: wantStart, excluded: noPrice }
  const start = calendar[0]

  const excluded = [...noPrice]
  const included = priced.filter(p => {
    const ser = input.book[p.symbol!]!
    if (ser.dates[0] > start) {
      excluded.push({ id: p.id, label: p.label, reason: 'no-start-price' })
      return false
    }
    return true
  })
  if (!included.length) return { state: 'no-positions', excluded }

  // 截止日：基准与每只持仓都有收盘价的最后一天（某只价格没更新时整体停在那天，免得拿旧价当新价）
  const lasts = [q, s, ...included.map(p => input.book[p.symbol!]!)].map(ser => ser.dates[ser.dates.length - 1])
  const end0 = lasts.reduce((a, b) => (b < a ? b : a))
  const latestBench = [q, s].map(ser => ser.dates[ser.dates.length - 1]).reduce((a, b) => (b > a ? b : a))
  calendar = calendar.filter(d => d <= end0)
  if (!calendar.length) return { state: 'no-dates', start, excluded }

  const aligned = included.map(p => alignToCalendar(input.book[p.symbol!]!, calendar))
  const opening = start === defaultStart ? input.opening : undefined
  const benchmarkValues = BENCHMARKS.map(b => alignToCalendar(input.book[b]!, calendar) as number[])
  if (opening) {
    calendar.unshift(start)
    included.forEach((p, i) => aligned[i].unshift(opening[p.symbol!]))
    BENCHMARKS.forEach((b, i) => benchmarkValues[i].unshift(opening[b]))
  }
  const nav = calendar.map((_, i) => input.cashUsd + included.reduce((sum, p, k) => sum + p.shares * (aligned[k][i] as number), 0))
  const capital = nav[0]
  const bench = {} as Record<Benchmark, number[]>
  for (const [i, b] of BENCHMARKS.entries()) {
    const vals = benchmarkValues[i]
    bench[b] = vals.map(v => (capital * v) / vals[0])
  }
  const last = calendar.length - 1
  const navEnd = nav[last]
  const rows: TrackedRow[] = included.map((p, k) => {
    const p0 = aligned[k][0] as number
    const p1 = aligned[k][last] as number
    const v0 = p.shares * p0
    const v1 = p.shares * p1
    return {
      id: p.id,
      label: p.label,
      symbol: p.symbol!,
      shares: p.shares,
      p0,
      p1,
      v0,
      v1,
      w0: capital > 0 ? v0 / capital : 0,
      w1: navEnd > 0 ? v1 / navEnd : 0,
      ret: p1 / p0 - 1,
      contrib: capital > 0 ? (v1 - v0) / capital : 0,
    }
  })
  const summary =
    calendar.length >= 2
      ? {
          portfolio: stats(calendar, nav),
          bench: Object.fromEntries(BENCHMARKS.map(b => [b, stats(calendar, bench[b])])) as Record<Benchmark, SeriesStats>,
        }
      : null
  return {
    state: 'ok',
    start,
    defaultStart,
    end: calendar[last],
    dates: calendar,
    nav,
    bench,
    capital,
    cashUsd: input.cashUsd,
    rows,
    excluded,
    summary,
    cappedBy: end0 < latestBench ? end0 : null,
  }
}

/** 持仓表的一行：跟踪结果里有的用现价，没有的用记录的美元金额（现价、收益为 null） */
export type HoldingRow = {
  id: string
  /** 代码（美股代码 / BTC 等）；现金为 null */
  code: string | null
  name: string
  label: string
  themes: string[]
  sharesText: string | null
  costPrice: number | null
  price: number | null
  /** 现在的美元市值 */
  value: number | null
  /** 起点美元市值（跟踪到的才有） */
  value0: number | null
  /** 占本表合计市值 */
  weight: number | null
  ret: number | null
  contrib: number | null
  cash: boolean
}

const CODE_RE = /^[A-Z0-9][A-Z0-9.-]{0,11}$/

/** 研究持仓 + 跟踪结果 → 持仓表（顺序同研究持仓，现金也是一行） */
export function buildHoldingRows(research: readonly ResearchPosition[], result: TrackingResult | null): HoldingRow[] {
  const tracked = new Map(result?.state === 'ok' ? result.rows.map(r => [r.id, r]) : [])
  const ok = result?.state === 'ok'
  const rows: HoldingRow[] = research.map(row => {
    const cash = isCashRow(row)
    const h = row.holding
    const first = row.label.split(/\s+/)[0]
    const code = cash ? null : row.instrument?.code ?? (CODE_RE.test(first) ? first : null)
    const name = code && row.label.startsWith(code) ? row.label.slice(code.length).trim() || code : row.label
    const shares = h?.shares ? Number(h.shares) : null
    const cost = h?.cost != null ? Number(h.cost) : null
    const recorded = h?.currency === 'USD' && h.amount !== null ? Number(h.amount) : null
    const t = tracked.get(row.id)
    return {
      id: row.id,
      code,
      name,
      label: row.label,
      themes: row.riskTags,
      sharesText: h?.shares ?? null,
      costPrice: shares && cost !== null && shares > 0 ? cost / shares : null,
      price: t ? t.p1 : null,
      value: t ? t.v1 : recorded,
      value0: t ? t.v0 : cash ? recorded : null,
      weight: null,
      ret: t ? t.ret : cash && ok ? 0 : null,
      contrib: t ? t.contrib : cash && ok ? 0 : null,
      cash,
    }
  })
  const total = rows.reduce((a, r) => a + (r.value ?? 0), 0)
  for (const r of rows) r.weight = r.value !== null && total > 0 ? r.value / total : null
  return rows
}
