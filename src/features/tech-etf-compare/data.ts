// 科技 ETF 对比页的数据：public/data/tech-etf-compare.json（scripts/tech-etf-compare.mjs 生成，口径见 scripts/lib/tech-etf-metrics.mjs）。
// 这里做结构校验、格式化、图表序列（$10,000 增长 / 回撤）与页顶白话摘要。

export type WindowId = '1m' | '3m' | 'ytd' | '1y' | '3y' | '5y' | '10y' | '15y' | '20y' | 'max'
export type FundGroup = 'benchmark' | 'tech' | 'semis' | 'theme' | 'growth' | 'contrast'

export interface WindowStat {
  from: string
  to: string
  ret: number
  ann: number | null
  vol: number | null
  sharpe: number | null
  maxDD: number
  ddPeak: string | null
  ddTrough: string | null
  benchRet: number | null
  benchAnn: number | null
  benchMaxDD: number | null
  excess: number | null
}
export interface CrisisStat { maxDD: number; peak: string | null; trough: string | null; partial?: boolean }
export interface Rolling { n: number; winRate: number; median: number; worst: number; best: number; firstStart: string }
export interface SinceStart { ann: number; benchAnn: number; excess: number }
export interface FundMeta {
  name: string
  cn: string
  group: FundGroup
  issuer: string
  index: string
  note: string
  expenseRatio: number | null
  aum: number | null
  inception: string | null
  validFrom?: string
}
export interface FundRow {
  symbol: string
  first: string
  last: string
  stale?: boolean
  windows: Partial<Record<WindowId, WindowStat | null>>
  crises: Record<string, CrisisStat | null>
  drawdown: { dd: number; peak: string | null; trough: string | null; recovered: string | null; underwaterDays: number } | null
  rolling: Partial<Record<'3y' | '5y' | '10y', Rolling | null>>
  sinceStart: (SinceStart | null)[]
  meta: FundMeta
}
export interface Holding { ticker: string; name: string; weight: number }
export interface FundHoldings {
  count: number
  top10: number
  top: Holding[]
  sectors: Record<string, number> | null
  asOf: string | null
  source: string
  sourceUrl: string | null
  stale: boolean
  staleReason?: string
}
export interface TechEtfData {
  asOf: string
  fetchedAt: string
  benchmark: string
  windows: { id: WindowId; label: string }[]
  crises: { id: string; label: string; from: string; to: string }[]
  startDates: { date: string; label: string }[]
  funds: FundRow[]
  holdings: Record<string, FundHoldings | null>
  overlapQqq: Record<string, number | null>
  matrix: { tickers: string[]; names: string[]; weights: Record<string, number[]> } | null
  weekly: { dates: string[]; funds: Record<string, { start: number; v: (number | null)[] }> }
  rfSource: string | null
  priceFailures: string[]
  holdingFailures: string[]
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 结构校验：只查页面真正依赖的骨架，不对就抛错（页面显示「数据结构异常」） */
export function parseTechEtfData(value: unknown): TechEtfData {
  if (!isRecord(value)) throw new Error('不是对象')
  if (typeof value.asOf !== 'string' || !ISO.test(value.asOf)) throw new Error('asOf 缺失')
  if (!Array.isArray(value.funds) || value.funds.length < 2) throw new Error('funds 缺失')
  for (const f of value.funds) {
    if (!isRecord(f) || typeof f.symbol !== 'string' || !isRecord(f.windows) || !isRecord(f.meta) || !Array.isArray(f.sinceStart)) throw new Error('funds[] 结构不对')
  }
  if (!value.funds.some(f => isRecord(f) && f.symbol === value.benchmark)) throw new Error('缺基准 QQQ')
  const weekly = value.weekly
  if (!isRecord(weekly) || !Array.isArray(weekly.dates) || !isRecord(weekly.funds)) throw new Error('weekly 缺失')
  if (!isRecord(value.holdings) || !Array.isArray(value.windows) || !Array.isArray(value.startDates) || !Array.isArray(value.crises)) throw new Error('holdings / windows 缺失')
  return value as unknown as TechEtfData
}

// ---------------------------------------------------------------- 格式化

const MINUS = '−'
/** 小数 → 百分数文字；signed 时正数带 + */
export function pct(x: number | null | undefined, digits = 1, signed = false): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const v = x * 100
  const s = Math.abs(v).toFixed(digits)
  if (Number(s) === 0) return (0).toFixed(digits) + '%'
  return `${v < 0 ? MINUS : signed ? '+' : ''}${s}%`
}
/** 百分点差：+2.3 个百分点 */
export function pp(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const v = x * 100
  const s = Math.abs(v).toFixed(digits)
  if (Number(s) === 0) return (0).toFixed(digits)
  return `${v < 0 ? MINUS : '+'}${s}`
}
/** 规模统一写「亿美元」 */
export function aumText(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const yi = x / 1e8
  return yi >= 100 ? `${Math.round(yi).toLocaleString('en-US')} 亿` : `${yi.toFixed(1)} 亿`
}
export const signOf = (x: number | null | undefined): 'up' | 'down' | undefined =>
  x === null || x === undefined || !Number.isFinite(x) || Math.abs(x) < 5e-4 ? undefined : x > 0 ? 'up' : 'down'

export const GROUP_LABEL: Record<FundGroup, string> = {
  benchmark: '基准：纳指 100',
  tech: '科技板块',
  semis: '半导体',
  theme: '软件 / 互联网',
  growth: '大盘成长',
  contrast: '对照',
}

// ---------------------------------------------------------------- 图表序列

export type RangeId = '1y' | '3y' | '5y' | '10y' | '20y' | 'all'
export const RANGES: { id: RangeId; label: string; months: number | null }[] = [
  { id: '1y', label: '1 年', months: 12 },
  { id: '3y', label: '3 年', months: 36 },
  { id: '5y', label: '5 年', months: 60 },
  { id: '10y', label: '10 年', months: 120 },
  { id: '20y', label: '20 年', months: 240 },
  { id: 'all', label: '全部', months: null },
]

function shiftMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12), nm = total % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** 某只基金在周线轴上第 k 个点的价格（成立前为 null） */
export function weeklyValue(data: TechEtfData, symbol: string, k: number): number | null {
  const f = data.weekly.funds[symbol]
  if (!f || k < f.start) return null
  return f.v[k - f.start] ?? null
}

export interface ChartSeries {
  symbol: string
  /** 与 dates 对齐：$10,000 起点的增长值 */
  growth: (number | null)[]
  /** 与 dates 对齐：距区间内前高的回撤（≤ 0） */
  drawdown: (number | null)[]
}
export interface ChartData {
  dates: string[]
  series: ChartSeries[]
  /** 实际起点（所选基金里最晚成立的那只决定「全部」的起点；所选区间早于它时也从它开始） */
  start: string
  clipped: boolean
}

/**
 * 所选基金在所选区间的 $10,000 增长与回撤。为了公平比较，起点取「区间起点」与「所选基金里最晚的首个周点」中较晚者，
 * 所有基金从同一天开始。
 */
export function chartData(data: TechEtfData, symbols: string[], range: RangeId): ChartData | null {
  const dates = data.weekly.dates
  if (!dates.length || !symbols.length) return null
  const months = RANGES.find(r => r.id === range)?.months ?? null
  const wanted = months === null ? dates[0]! : shiftMonths(data.asOf, -months)
  let k0 = dates.findIndex(d => d >= wanted)
  if (k0 < 0) k0 = 0
  let latestStart = 0
  for (const s of symbols) latestStart = Math.max(latestStart, data.weekly.funds[s]?.start ?? Infinity)
  if (!Number.isFinite(latestStart)) return null
  const clipped = latestStart > k0
  k0 = Math.max(k0, latestStart)
  if (k0 >= dates.length - 1) return null
  const slice = dates.slice(k0)
  const series = symbols.map(symbol => {
    const base = weeklyValue(data, symbol, k0)
    const growth: (number | null)[] = []
    const drawdown: (number | null)[] = []
    let peak = -Infinity
    for (let k = k0; k < dates.length; k++) {
      const v = weeklyValue(data, symbol, k)
      if (v === null || base === null) { growth.push(null); drawdown.push(null); continue }
      const g = (10_000 * v) / base
      peak = Math.max(peak, g)
      growth.push(g)
      drawdown.push(g / peak - 1)
    }
    return { symbol, growth, drawdown }
  })
  return { dates: slice, series, start: slice[0]!, clipped }
}

/** 对数轴刻度：1 / 2 / 5 × 10^n 落在 [lo, hi] 里的值 */
export function logTicks(lo: number, hi: number): number[] {
  const out: number[] = []
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e
      if (v >= lo && v <= hi) out.push(v)
    }
  }
  return out.length >= 2 ? out : [lo, hi]
}

/** 线性刻度：约 5 格的整齐步长 */
export function linearTicks(lo: number, hi: number, count = 5): number[] {
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw
  const out: number[] = []
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)))
  return out
}

export function usd(x: number): string {
  if (x >= 1e6) return `$${(x / 1e6).toFixed(x >= 1e7 ? 0 : 1)}M`
  if (x >= 1e4) return `$${Math.round(x / 1e3)}k`
  if (x >= 1e3) return `$${(x / 1e3).toFixed(1)}k`
  return `$${Math.round(x)}`
}

// ---------------------------------------------------------------- 摘要

export interface Summary {
  bench: FundRow
  beat5: FundRow[]
  lag5: FundRow[]
  beat10: FundRow[]
  lag10: FundRow[]
  sinceQqq: { fund: FundRow; stat: SinceStart }[]
  /** 历史最大回撤没超过 25% 的基金（25% 是页面上的回撤参考线） */
  within25: FundRow[]
  worstDD: FundRow | null
}

export const RISK_LIMIT = -0.25

export function summarize(data: TechEtfData): Summary {
  const bench = data.funds.find(f => f.symbol === data.benchmark)!
  const peers = data.funds.filter(f => f.symbol !== data.benchmark && f.symbol !== 'QQQM')
  const by = (w: WindowId, beat: boolean) => peers
    .filter(f => f.windows[w]?.excess !== null && f.windows[w]?.excess !== undefined && (beat ? f.windows[w]!.excess! > 0 : f.windows[w]!.excess! <= 0))
    .sort((a, b) => (b.windows[w]!.excess! - a.windows[w]!.excess!))
  const i1999 = data.startDates.findIndex(s => s.date === '1999-03-10')
  const sinceQqq = i1999 < 0 ? [] : peers.flatMap(f => (f.sinceStart[i1999] ? [{ fund: f, stat: f.sinceStart[i1999]! }] : []))
  const within25 = data.funds.filter(f => f.drawdown && f.drawdown.dd > RISK_LIMIT)
  // 最深回撤：不算 QQQ / QQQM（基准另说）
  const worstDD = peers.filter(f => f.drawdown).sort((a, b) => a.drawdown!.dd - b.drawdown!.dd)[0] ?? null
  return { bench, beat5: by('5y', true), lag5: by('5y', false), beat10: by('10y', true), lag10: by('10y', false), sinceQqq, within25, worstDD }
}
