// 「虚假分散」检查：研究持仓和直接买 QQQ / SPY 有多不一样。纯函数，不读写存储。
// - 持仓重合：Σ 共同股票的 min(我的权重, 基金权重)。我的权重 = 研究持仓现价市值占比（和构成环形图同一口径，现金算不重合）；
//   基金权重 = 基金公司公布的持仓（public/data/tech-etf-compare.json；QQQ / SPY 存全部持仓，其他基金只有前 N 大）。
//   持有跟踪同一指数的基金（QQQ / QQQM、SPY / VOO / IVV）按全部重合算；持有数据里有持仓的其他 ETF（XLK、SMH 等）按它的前 N 大穿透。
// - 集中度：最大一条 / 前 3 / 前 5 的占比，等效持仓数 1 / Σw²（不含现金）。
// - 相关性：近一年美股交易日的日收益；加密资产等自然日序列取同一天收盘（周末的涨跌并进周一）。
import type { PriceSeries } from './modelPortfolio'
import { alignToCalendar } from './tracking'

export type EtfHolding = { ticker: string; name: string; weight: number }
export type EtfHoldings = { symbol: string; asOf: string | null; count: number; top: EtfHolding[] }

/** 对比的两只基准 */
export const DIVERSIFY_BENCHMARKS = ['QQQ', 'SPY'] as const
export type DiversifyBenchmark = (typeof DIVERSIFY_BENCHMARKS)[number]

/** 跟踪同一指数的基金：持有它们等于持有基准本身 */
export const SAME_FUND: Record<DiversifyBenchmark, readonly string[]> = {
  QQQ: ['QQQ', 'QQQM'],
  SPY: ['SPY', 'VOO', 'IVV', 'SPLG'],
}

// 同一家公司的不同类别股合并计算（基金持仓里谷歌 GOOGL、GOOG 分两行）
const CLASS_ALIAS: Record<string, string> = { GOOG: 'GOOGL', 'BRK-A': 'BRK-B', FOX: 'FOXA', NWS: 'NWSA' }

/** 代码 → 比较用的键：大写、BRK.B → BRK-B、类别股合并 */
export function issuerKey(ticker: string): string {
  const t = ticker.trim().toUpperCase().replace(/[./]/g, '-')
  return CLASS_ALIAS[t] ?? t
}

/** tech-etf-compare.json → 每只基金的持仓（结构不对的基金跳过） */
export function parseEtfHoldings(body: unknown): Record<string, EtfHoldings> {
  const out: Record<string, EtfHoldings> = {}
  const holdings = body && typeof body === 'object' ? (body as { holdings?: unknown }).holdings : null
  if (!holdings || typeof holdings !== 'object') return out
  for (const [symbol, raw] of Object.entries(holdings as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue
    const h = raw as { asOf?: unknown; count?: unknown; top?: unknown; all?: unknown }
    if (!Array.isArray(h.top)) continue
    const listed = h.top.filter(
      (x): x is EtfHolding =>
        !!x && typeof x === 'object' && typeof x.ticker === 'string' && typeof x.weight === 'number' && Number.isFinite(x.weight) && x.weight > 0 && x.weight <= 1,
    )
    // 有全部持仓（all: [代码, 权重][]，QQQ / SPY）就用全部；名称取前 N 大里的，其余用代码
    const nameOf = new Map(listed.map(x => [x.ticker, typeof x.name === 'string' ? x.name : x.ticker]))
    const all = Array.isArray(h.all)
      ? h.all.filter((x): x is [string, number] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number' && Number.isFinite(x[1]) && x[1] > 0 && x[1] <= 1)
        .map(([ticker, weight]) => ({ ticker, name: nameOf.get(ticker) ?? ticker, weight }))
      : []
    const top = all.length > listed.length ? all : listed
    if (!top.length) continue
    out[symbol] = {
      symbol,
      asOf: typeof h.asOf === 'string' ? h.asOf : null,
      // 用全部持仓时只数就是这份清单（舍到 6 位小数为 0 的极小权重不存，不能再说「只用了前 N 大」）
      count: top === all ? all.length : typeof h.count === 'number' && h.count >= top.length ? h.count : top.length,
      top: top.map(x => ({ ticker: x.ticker, name: typeof x.name === 'string' ? x.name : x.ticker, weight: x.weight })),
    }
  }
  return out
}

/** 一条研究持仓：weight = 占研究持仓合计（含现金）的比例 */
export type DiversifyPosition = { id: string; label: string; symbol: string | null; weight: number; cash?: boolean }

export type OverlapPart = {
  key: string
  name: string
  /** 我的权重（含穿透来的部分） */
  mine: number
  etf: number
  overlap: number
  /** 穿透来源（持有的 ETF 代码） */
  via: string[]
}

export type OverlapResult = {
  benchmark: string
  overlap: number
  parts: OverlapPart[]
  /** 基金公布的持仓只数、这里用到的前 N 大只数与合计权重 */
  totalCount: number
  listedCount: number
  listedWeight: number
  asOf: string | null
  /** 持有跟踪同一指数的基金的合计权重 */
  sameFund: number
  /** 穿透了的 ETF 代码 */
  lookedThrough: string[]
  /** 每只穿透基金的覆盖情况（同代码合并成一条；跟踪同一指数的基金不在内） */
  coverage: LookThroughCoverage[]
  /** 穿透基金里未展开部分占组合的权重合计（只有公布的前 N 大时 > 0） */
  unexpanded: number
  /** 有任何基金只展开了一部分：重合只是已知下限 */
  partial: boolean
}

export type LookThroughCoverage = {
  symbol: string
  asOf: string | null
  /** 展开的持仓只数 / 基金公布的总只数 */
  listedCount: number
  totalCount: number
  /** 展开的持仓占基金权重的合计（0~1） */
  coveredWeight: number
  /** 这只基金占组合的权重（同代码多条合并） */
  heldWeight: number
  /** 未展开部分占组合的权重 = heldWeight × (1 − coveredWeight)；全部持仓时为 0 */
  unexpandedWeight: number
  partial: boolean
  /** 对比的基准基金的持仓日（可能为 null） */
  benchmarkAsOf: string | null
  /** 持仓日和基准基金的持仓日是否不同（跨期）；任一方日期未知时为 null，不作断言 */
  differentDate: boolean | null
}

/**
 * 持仓重合 = Σ min(我的权重, 基金权重)。etfBook 里有持仓的其他 ETF 按前 N 大穿透；跟踪同一指数的基金按全部重合算
 * （它的前 N 大逐只计入，前 N 大以外的部分和基金的同一部分完全重合）。
 */
export function holdingsOverlap(
  positions: readonly DiversifyPosition[],
  benchmark: DiversifyBenchmark,
  etf: EtfHoldings,
  etfBook: Readonly<Record<string, EtfHoldings | undefined>> = {},
): OverlapResult {
  const same = new Set(SAME_FUND[benchmark])
  const etfW = new Map<string, number>()
  const names = new Map<string, string>()
  for (const h of etf.top) {
    const k = issuerKey(h.ticker)
    etfW.set(k, (etfW.get(k) ?? 0) + h.weight)
    if (!names.has(k)) names.set(k, h.name)
  }
  const listedWeight = Math.min(1, [...etfW.values()].reduce((a, b) => a + b, 0))
  const mine = new Map<string, number>()
  const via = new Map<string, Set<string>>()
  const add = (k: string, w: number, from?: string): void => {
    mine.set(k, (mine.get(k) ?? 0) + w)
    if (from) {
      if (!via.has(k)) via.set(k, new Set())
      via.get(k)!.add(from)
    }
  }
  let sameFund = 0
  const lookedThrough: string[] = []
  const held = new Map<string, number>()
  for (const p of positions) {
    if (p.cash || !p.symbol || !(p.weight > 0)) continue
    const sym = p.symbol.trim().toUpperCase()
    if (same.has(sym)) {
      sameFund += p.weight
      continue
    }
    const inner = etfBook[sym]
    if (inner) {
      if (!lookedThrough.includes(sym)) lookedThrough.push(sym)
      held.set(sym, (held.get(sym) ?? 0) + p.weight)
      for (const h of inner.top) add(issuerKey(h.ticker), p.weight * h.weight, sym)
      continue
    }
    add(issuerKey(sym), p.weight)
  }
  if (sameFund > 0) for (const [k, w] of etfW) add(k, sameFund * w, benchmark)
  const parts: OverlapPart[] = []
  for (const [k, e] of etfW) {
    const m = mine.get(k) ?? 0
    const o = Math.min(m, e)
    if (o > 0) parts.push({ key: k, name: names.get(k) ?? k, mine: m, etf: e, overlap: o, via: [...(via.get(k) ?? [])] })
  }
  parts.sort((a, b) => b.overlap - a.overlap || a.key.localeCompare(b.key))
  const overlap = parts.reduce((a, p) => a + p.overlap, 0) + sameFund * (1 - listedWeight)
  const coverage = lookedThrough.map((sym): LookThroughCoverage => {
    const inner = etfBook[sym]!
    const covered = Math.min(1, inner.top.reduce((a, h) => a + h.weight, 0))
    const partial = inner.count > inner.top.length
    const heldWeight = held.get(sym) ?? 0
    return {
      symbol: sym,
      asOf: inner.asOf,
      listedCount: inner.top.length,
      totalCount: Math.max(inner.count, inner.top.length),
      coveredWeight: covered,
      heldWeight,
      unexpandedWeight: partial ? heldWeight * (1 - covered) : 0,
      partial,
      benchmarkAsOf: etf.asOf,
      differentDate: inner.asOf && etf.asOf ? inner.asOf !== etf.asOf : null,
    }
  })
  const unexpanded = coverage.reduce((a, c) => a + c.unexpandedWeight, 0)
  return {
    benchmark,
    overlap: Math.min(1, overlap),
    parts,
    totalCount: etf.count,
    listedCount: etf.top.length,
    listedWeight,
    asOf: etf.asOf,
    sameFund,
    lookedThrough,
    coverage,
    unexpanded,
    partial: unexpanded > 0,
  }
}

export type Concentration = {
  count: number
  top1: number
  top3: number
  top5: number
  /** 等效持仓数 1 / Σw² */
  effectiveN: number
  /** 按权重从大到小（同一代码合并） */
  ranked: { key: string; label: string; weight: number }[]
}

/** 集中度：不含现金，权重在非现金持仓里重新归一；同一代码的多条合并 */
export function concentration(positions: readonly DiversifyPosition[]): Concentration | null {
  const merged = new Map<string, { key: string; label: string; weight: number }>()
  for (const p of positions) {
    if (p.cash || !(p.weight > 0)) continue
    const key = p.symbol ? issuerKey(p.symbol) : `row:${p.id}`
    const cur = merged.get(key)
    if (cur) cur.weight += p.weight
    else merged.set(key, { key, label: p.label, weight: p.weight })
  }
  const total = [...merged.values()].reduce((a, r) => a + r.weight, 0)
  if (!(total > 0)) return null
  const ranked = [...merged.values()].map(r => ({ ...r, weight: r.weight / total })).sort((a, b) => b.weight - a.weight)
  const topN = (n: number): number => ranked.slice(0, n).reduce((a, r) => a + r.weight, 0)
  const hhi = ranked.reduce((a, r) => a + r.weight ** 2, 0)
  return { count: ranked.length, top1: topN(1), top3: topN(3), top5: topN(5), effectiveN: 1 / hhi, ranked }
}

// ---------------------------------------------------------------- 相关性

export const CORR_WINDOW = 252
/** 少于这么多个共同日收益就不算相关系数 */
export const CORR_MIN_RETURNS = 120

/** 序列 → 日收益（长度少 1）；前后任一天缺价为 null */
export function dailyReturns(values: readonly (number | null)[]): (number | null)[] {
  const out: (number | null)[] = []
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1]
    const b = values[i]
    out.push(a !== null && b !== null && a > 0 && b > 0 ? b / a - 1 : null)
  }
  return out
}

/** 皮尔逊相关系数：只用两边都有值的日子；不够 minN 个或一边没有波动返回 null */
export function pearson(a: readonly (number | null)[], b: readonly (number | null)[], minN = CORR_MIN_RETURNS): { r: number; n: number } | null {
  const xs: number[] = []
  const ys: number[] = []
  const n0 = Math.min(a.length, b.length)
  for (let i = 0; i < n0; i++) {
    const x = a[i]
    const y = b[i]
    if (x === null || y === null) continue
    xs.push(x)
    ys.push(y)
  }
  const n = xs.length
  if (n < minN || n < 2) return null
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
  if (!(sxx > 0) || !(syy > 0)) return null
  return { r: Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))), n }
}

/** 相关性用的日历：两只基准都有收盘价的美股交易日，截到所有序列都有价的最后一天，取最近 window + 1 天 */
export function correlationCalendar(
  book: Readonly<Record<string, PriceSeries | undefined>>,
  symbols: readonly string[],
  window = CORR_WINDOW,
): string[] | null {
  const [q, s] = DIVERSIFY_BENCHMARKS.map(b => book[b])
  if (!q?.dates.length || !s?.dates.length) return null
  const lasts = [q, s, ...symbols.map(sym => book[sym]).filter((x): x is PriceSeries => !!x?.dates.length)].map(x => x.dates[x.dates.length - 1])
  const end = lasts.reduce((a, b) => (b < a ? b : a))
  const spy = new Set(s.dates)
  const cal = q.dates.filter(d => d <= end && spy.has(d))
  return cal.length >= 2 ? cal.slice(-(window + 1)) : null
}

export type CorrelationResult =
  | { state: 'no-benchmark' }
  | {
      state: 'ok'
      start: string
      end: string
      /** 参与计算的持仓（有价格、近一年共同日收益够数） */
      included: { id: string; label: string; symbol: string; weight: number }[]
      /** 没有价格或数据太短的持仓 */
      missing: string[]
      /** 参与计算的持仓占非现金持仓的比例 */
      coveredWeight: number
      /** 两两相关系数的简单平均（至少两条持仓才有） */
      avgPairwise: number | null
      pairs: number
      /** 组合（按现在的权重）日收益和基准的相关系数 */
      portfolio: Record<DiversifyBenchmark, number | null>
    }

/**
 * 近一年日收益的相关性。组合日收益 = 参与计算的持仓按现在的权重加权（当天缺价的持仓不计、其余重新归一）；
 * 现金不影响相关系数，不计入。
 */
export function correlationCheck(
  positions: readonly DiversifyPosition[],
  book: Readonly<Record<string, PriceSeries | undefined>>,
  window = CORR_WINDOW,
): CorrelationResult {
  const invested = positions.filter(p => !p.cash && p.weight > 0)
  const priced = invested.filter(p => p.symbol && book[p.symbol]?.dates.length)
  const calendar = correlationCalendar(book, priced.map(p => p.symbol!), window)
  if (!calendar) return { state: 'no-benchmark' }
  const benchRets = Object.fromEntries(DIVERSIFY_BENCHMARKS.map(b => [b, dailyReturns(alignToCalendar(book[b]!, calendar))])) as Record<
    DiversifyBenchmark,
    (number | null)[]
  >
  const included: { id: string; label: string; symbol: string; weight: number; rets: (number | null)[] }[] = []
  const missing: string[] = []
  for (const p of invested) {
    const ser = p.symbol ? book[p.symbol] : undefined
    const rets = ser?.dates.length ? dailyReturns(alignToCalendar(ser, calendar)) : null
    if (!rets || rets.filter(r => r !== null).length < CORR_MIN_RETURNS) {
      missing.push(p.label)
      continue
    }
    included.push({ id: p.id, label: p.label, symbol: p.symbol!, weight: p.weight, rets })
  }
  const investedW = invested.reduce((a, p) => a + p.weight, 0)
  const coveredW = included.reduce((a, p) => a + p.weight, 0)
  let sum = 0
  let pairs = 0
  for (let i = 0; i < included.length; i++)
    for (let j = i + 1; j < included.length; j++) {
      const c = pearson(included[i].rets, included[j].rets)
      if (c) {
        sum += c.r
        pairs++
      }
    }
  const portRets: (number | null)[] = calendar.slice(1).map((_, t) => {
    let w = 0
    let r = 0
    for (const p of included) {
      const x = p.rets[t]
      if (x === null) continue
      w += p.weight
      r += p.weight * x
    }
    return w > 0 ? r / w : null
  })
  const portfolio = Object.fromEntries(
    DIVERSIFY_BENCHMARKS.map(b => [b, included.length ? pearson(portRets, benchRets[b])?.r ?? null : null]),
  ) as Record<DiversifyBenchmark, number | null>
  return {
    state: 'ok',
    start: calendar[0],
    end: calendar[calendar.length - 1],
    included: included.map(({ rets: _r, ...rest }) => rest),
    missing,
    coveredWeight: investedW > 0 ? coveredW / investedW : 0,
    avgPairwise: pairs ? sum / pairs : null,
    pairs,
    portfolio,
  }
}

// ---------------------------------------------------------------- 白话读数

const pct0 = (x: number): string => `${Math.round(x * 100)}%`

/** 重合度的白话：只描述，不评价好坏 */
export function overlapPhrase(x: number): string {
  if (x >= 0.5) return '一半以上的仓位和它是同一批股票'
  if (x >= 0.25) return '有相当一部分仓位和它是同一批股票'
  if (x >= 0.1) return '只有一小部分仓位和它是同一批股票'
  return '几乎没有和它相同的股票'
}

/** 相关系数的白话 */
export function corrPhrase(r: number): string {
  if (r >= 0.9) return '日常涨跌几乎和它同步'
  if (r >= 0.7) return '大多数日子和它同涨同跌'
  if (r >= 0.4) return '有一部分日子和它同涨同跌'
  if (r >= 0) return '日常涨跌和它关系不大'
  return '日常涨跌多数时候和它反着走'
}

/** 一句话读数：「和 QQQ 的持仓重合约 x%，近一年日涨跌的相关系数 0.80，说明……」 */
export function benchmarkReadout(b: string, overlap: OverlapResult | null, corr: number | null): string {
  const bits: string[] = []
  const part = overlap?.partial === true
  if (overlap) bits.push(part ? `和 ${b} 的持仓已知重合至少约 ${pct0(overlap.overlap)}（所持基金只展开了一部分，未展开的约占组合 ${pct0(overlap.unexpanded)}）` : `和 ${b} 的持仓重合约 ${pct0(overlap.overlap)}`)
  else bits.push(`和 ${b} 的持仓重合暂无`)
  bits.push(corr === null ? '近一年日涨跌的相关系数暂无' : `近一年日涨跌和 ${b} 的相关系数 ${corr.toFixed(2)}`)
  const why: string[] = []
  // 部分穿透时只描述已知部分，不下「完全不同」的结论
  if (overlap) why.push(part ? `已知部分：${overlapPhrase(overlap.overlap)}，未展开部分尚无法判断` : overlapPhrase(overlap.overlap))
  if (corr !== null) why.push(corrPhrase(corr))
  return `${bits.join('，')}${why.length ? `，说明${why.join('；')}` : ''}。`
}

/** 集中度的白话 */
export function concentrationReadout(c: Concentration, largestTheme: { label: string; share: number } | null): string {
  const eff = c.effectiveN >= 10 ? Math.round(c.effectiveN).toString() : c.effectiveN.toFixed(1)
  const head = `${c.count} 条持仓（不含现金）按权重算相当于 ${eff} 只等权持仓，最大一条占 ${pct0(c.top1)}${c.count > 3 ? `，前 3 条合计 ${pct0(c.top3)}` : ''}`
  return `${head}${largestTheme ? `；最大的主题「${largestTheme.label}」占研究持仓 ${pct0(largestTheme.share)}` : ''}。`
}
