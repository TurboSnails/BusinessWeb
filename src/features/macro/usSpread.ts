/** 美股股债息差：100 / 标普500 Forward PE − 10 年期美债收益率，周度。
 * A 股那套「滚动均值 ±k 倍标准差」通道在美股上回测无效，这里改看全样本分位与长期收益，
 * 通道只作为对照放在页面上，计算复用 spread.ts。 */
import { average, baselineReturn, buildChannel, forwardReturn, touchEvents, type Band } from './spread'

/** 行口径：own = History of Market forwardOwn（自算 FY1/FY2）；旧终端授权序列已停发 */
export type UsSpreadCaliber = 'own'
/** [日期, 息差（百分点）, 标普500 收盘, Forward PE, 10 年期美债收益率, 可选口径] */
export type UsSpreadRow = [string, number, number, number, number] | [string, number, number, number, number, UsSpreadCaliber]
export interface UsSpreadSnapshot {
  /** 生成时间（ISO；旧快照只有日期），显示时取前 10 位 */
  generatedAt: string
  /** 来源说明（文件顶层 source 是统一外壳的结构化来源列表） */
  sourceNote: string
  /** 该日之前依赖授权终端 Forward PE 的历史不可用（不再再分发） */
  unavailableBefore?: string
  /** 自有序列起点；与旧终端序列不拼接 */
  caliberBreakAt?: string
  caliberNote?: string
  /** FRED 上 10 年期美债的最新观测，可能比 PE 序列新 */
  latestYield?: { date: string; value: number }
  /** FRED 上 10 年期 TIPS 实际利率的最新观测 */
  latestReal?: { date: string; value: number }
  /** [日期, 10 年期 TIPS 实际利率]，日期与 rows 对齐，2003 年起 */
  real?: [string, number][]
  /** 对照用通道：窗口（周）与标准差倍数 */
  window: number
  k: number
  rows: UsSpreadRow[]
}

/** 前瞻期（周）：约 3 个月、半年、1 年、3 年 */
export const US_HORIZONS = [13, 26, 52, 156] as const
export const horizonLabel = (h: number): string => (h >= 52 ? `${h / 52} 年` : `${Math.round(h / 4.33)} 个月`)

/** 全样本里不高于 v 的占比（%） */
export function percentileRank(values: number[], v: number): number {
  if (!values.length) return 0
  return (values.filter(x => x <= v).length / values.length) * 100
}

/** 已排序数组的分位数（线性插值） */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** 年化：h 周涨跌 pct（%）折成每年（%） */
export const annualize = (pct: number, h: number): number => ((1 + pct / 100) ** (52 / h) - 1) * 100

export interface Bucket {
  /** 第几组，0 = 息差最低（股票相对最贵） */
  index: number
  lo: number
  hi: number
  weeks: number
  /** 每个前瞻期：年化平均收益（%）、上涨占比（%）、样本数 */
  stats: { mean?: number; win?: number; n: number }[]
}

/** 按全样本息差分成 groups 组（默认五等分），统计每组之后的年化收益 */
export function spreadBuckets(rows: UsSpreadRow[], horizons: readonly number[] = US_HORIZONS, groups = 5): Bucket[] {
  const sorted = rows.map(r => r[1]).sort((a, b) => a - b)
  const edges = Array.from({ length: groups + 1 }, (_, g) => quantile(sorted, g / groups))
  const of = (v: number): number => Math.min(groups - 1, Math.max(0, edges.findIndex((e, g) => g > 0 && v <= e) - 1))
  return Array.from({ length: groups }, (_, g) => {
    const idx = rows.map((r, i) => (of(r[1]) === g ? i : -1)).filter(i => i >= 0)
    const stats = horizons.map(h => {
      const rets = idx.map(i => forwardReturn(rows, i, h)).filter((v): v is number => v !== undefined)
      if (!rets.length) return { n: 0 }
      return { mean: annualize(average(rets)!, h), win: (rets.filter(v => v > 0).length / rets.length) * 100, n: rets.length }
    })
    return { index: g, lo: edges[g], hi: edges[g + 1], weeks: idx.length, stats }
  })
}

/** 当前值落在第几组 */
export const bucketOf = (buckets: Bucket[], v: number): number => {
  const hit = buckets.findIndex(b => v <= b.hi)
  return hit < 0 ? buckets.length - 1 : hit
}

/** 皮尔逊相关系数 */
export function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  if (n < 3) return NaN
  const ma = average(a.slice(0, n))!, mb = average(b.slice(0, n))!
  let sab = 0, saa = 0, sbb = 0
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : NaN
}

/** 某一指标与 h 周后（年化）收益的散点及相关系数 */
export function forwardPairs(rows: UsSpreadRow[], h: number, pick: (r: UsSpreadRow) => number = r => r[1]): { points: [number, number, number][]; r: number } {
  const points: [number, number, number][] = []
  rows.forEach((row, i) => { const f = forwardReturn(rows, i, h); if (f !== undefined) points.push([pick(row), annualize(f, h), i]) })
  return { points, r: correlation(points.map(p => p[0]), points.map(p => p[1])) }
}

export interface ChannelCheck {
  bands: (Band | null)[]
  ups: number[]
  downs: number[]
  /** 每个前瞻期：上轨后平均、下轨后平均、平时平均（%，未年化），以及上轨/下轨后上涨次数 */
  rows: { h: number; up?: number; down?: number; base?: number; upWin: number; upN: number; downWin: number; downN: number }[]
}

/** 把 A 股的通道规则原样套到美股：窗口 window 周，±k 倍标准差，相隔不到 gap 周的触轨算一次 */
export function channelCheck(rows: UsSpreadRow[], window: number, k: number, gap = 4, horizons: readonly number[] = US_HORIZONS): ChannelCheck {
  const bands = buildChannel(rows, window, k)
  const ups = touchEvents(rows, bands, 'upper', gap)
  const downs = touchEvents(rows, bands, 'lower', gap)
  const from = Math.max(0, bands.findIndex(b => b !== null))
  const tally = (events: number[], h: number) => {
    const rets = events.map(i => forwardReturn(rows, i, h)).filter((v): v is number => v !== undefined)
    return { mean: average(rets), win: rets.filter(v => v > 0).length, n: rets.length }
  }
  return {
    bands, ups, downs,
    rows: horizons.map(h => {
      const u = tally(ups, h), d = tally(downs, h)
      return { h, up: u.mean, down: d.mean, base: baselineReturn(rows, from, h), upWin: u.win, upN: u.n, downWin: d.win, downN: d.n }
    }),
  }
}

/** 实际口径息差：盈利收益率 − 10 年期 TIPS 实际利率，与 rows 一一对齐，没有 TIPS 的周为 undefined。
 * 盈利收益率本身接近实际回报，用实际利率比较可以扣掉「利率高只是因为通胀高」的部分。 */
export function realSpreads(data: UsSpreadSnapshot): (number | undefined)[] {
  const tips = new Map(data.real ?? [])
  return data.rows.map(r => { const t = tips.get(r[0]); return t === undefined ? undefined : 100 / r[3] - t })
}

export interface PeriodAvg { label: string; spread?: number; real?: number; y10?: number; pe?: number }

/** 按时期统计名义、实际口径息差及 10 年期、PE 的均值；from/to 为含首尾的日期前缀 */
export function periodAverages(rows: UsSpreadRow[], real: (number | undefined)[], periods: { label: string; from: string; to: string }[]): PeriodAvg[] {
  return periods.map(({ label, from, to }) => {
    const idx = rows.map((r, i) => (r[0] >= from && r[0].slice(0, to.length) <= to ? i : -1)).filter(i => i >= 0)
    return {
      label,
      spread: average(idx.map(i => rows[i][1])),
      real: average(idx.map(i => real[i])),
      y10: average(idx.map(i => rows[i][4])),
      pe: average(idx.map(i => rows[i][3])),
    }
  })
}

export interface Reversion {
  label: string
  /** 中位数取值（息差为百分点，PE 为倍数） */
  median: number
  unit: 'pp' | 'x'
  targetPe: number
  /** 利率和 Forward EPS 不变时，指数需要的涨跌（%） */
  priceChange: number
  /** 价格和 EPS 不变时，利率需要降到多少（%），以及是哪种利率；PE 锚点为 undefined */
  rateNeeded?: number
  rateName?: string
  /** 价格横盘、EPS 按 g 增长时，需要几年把 PE 消化到目标；目标高于现值时为 0 */
  years: number
}

/** 「回到中位数」的几种锚点：名义息差（全样本 / 零利率之前）、扣除通胀后的息差、Forward PE 本身。
 * 只算现在离中位数有多远，不代表一定会回去。 */
export function reversionScenarios(data: UsSpreadSnapshot, real: (number | undefined)[], growth: number): Reversion[] {
  const { rows } = data
  const last = rows.length - 1
  const now = rows[last]
  const pe = now[3], ey = 100 / pe, y10 = now[4]
  const median = (v: number[]): number => quantile([...v].sort((a, b) => a - b), 0.5)
  const realNow = real[last]
  const tips = realNow === undefined ? undefined : ey - realNow
  const out: Reversion[] = []
  const add = (label: string, m: number, unit: Reversion['unit'], targetPe: number, rateNeeded?: number, rateName?: string): void => {
    out.push({
      label, median: m, unit, targetPe, rateNeeded, rateName,
      priceChange: (targetPe / pe - 1) * 100,
      years: targetPe >= pe ? 0 : Math.log(pe / targetPe) / Math.log(1 + growth),
    })
  }
  const all = median(rows.map(r => r[1]))
  add('名义息差 · 1990 年以来中位数', all, 'pp', 100 / (all + y10), ey - all, '10 年期美债')
  const pre = rows.filter(r => r[0] < '2009').map(r => r[1])
  if (pre.length) { const m = median(pre); add('名义息差 · 1990–2008 中位数（零利率之前）', m, 'pp', 100 / (m + y10), ey - m, '10 年期美债') }
  const rv = real.filter((v): v is number => v !== undefined)
  if (rv.length && tips !== undefined) {
    const m = median(rv)
    add(`扣除通胀后的息差 · ${rows[real.findIndex(v => v !== undefined)][0].slice(0, 4)} 年以来中位数`, m, 'pp', 100 / (m + tips), ey - m, 'TIPS 实际利率')
    // 2003 年以来大半是零利率期，另给零利率之前与本轮高利率期两个对照
    const slice = (from: string, to: string): number[] => real.filter((v, i): v is number => v !== undefined && rows[i][0].slice(0, 4) >= from && rows[i][0].slice(0, 4) <= to)
    for (const [label, from, to] of [['2003–2008 中位数（零利率之前）', '2003', '2008'], ['2022 年至今中位数（本轮高利率期）', '2022', '9999']] as const) {
      const v = slice(from, to)
      if (v.length >= 26) { const mm = median(v); add(`扣除通胀后的息差 · ${label}`, mm, 'pp', 100 / (mm + tips), ey - mm, 'TIPS 实际利率') }
    }
  }
  const pm = median(rows.map(r => r[3]))
  add('Forward PE · 1990 年以来中位数', pm, 'x', pm)
  return out
}
