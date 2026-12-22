// 危机回放里「当时还没有价格」的个股怎么近似：所在市场的宽基每期涨跌 × 这只股票的 beta，再逐期复利。
//
// 下面的口径在看到任何回放结果之前写定，不按结果调（2026-12-22）：
// - 频率：周收益。每个自然周取个股与基准都有收盘的最后一天；只用相邻两周都有共同收盘的周，
//   停牌、断档的那几周整段不用，不把复牌后的累计涨跌当成一周；没走完的最近一周不用。
// - 窗口：最近 104 个周收益（约两年），普通最小二乘斜率，基准为标普 500 ETF 的复权收盘价。
// - 样本：满 52 周直接用估计值；26–51 周取「估计值与保守取值里较大的」；不到 26 周、没有自己的价格或没有基准，用保守取值。
// - 保守取值：2 倍。恒生科技本身就是高波动的主题指数，不是宽基，按它近似时取 1.5 倍。
// - 上下限：1 到 3 倍。下限 1 保证结果不会比直接按宽基更乐观；上限 3 防止个别极端估计把一周的跌幅放大到失真。
// 只对研究持仓里的个股放大；「股票类」这样的配置类别本来就是宽基，黄金按金价，都保持 1 倍。
import type { OwnSeries } from '../plan/stressTest'

export const BETA_WEEKS = 104
export const BETA_FULL_WEEKS = 52
export const BETA_MIN_WEEKS = 26
export const BETA_FLOOR = 1
export const BETA_CAP = 3
export const BETA_CONSERVATIVE = 2
export const BETA_CONSERVATIVE_HSTECH = 1.5
/** 估 beta 用的基准价格代码 */
export const BETA_BENCHMARK = 'SPY'

export type StockBeta = {
  /** 实际使用的倍数 */
  beta: number
  /** 样本内的原始估计；样本不到 26 周为 null */
  raw: number | null
  /** 用到的周收益个数 */
  weeks: number
  /** estimated = 样本够；short = 样本偏短，不低于保守取值；default = 没法估，直接用保守取值 */
  basis: 'estimated' | 'short' | 'default'
}

const DAY_MS = 86400000
/** 自然周序号（周一为一周的开始）；1970-01-05 是周一 */
const weekOf = (day: string): number => Math.floor((Date.parse(day) / DAY_MS - 4) / 7)
const isFriday = (day: string): boolean => new Date(day).getUTCDay() === 5

/** 两条序列对齐后的周收益 [基准, 个股]，按时间升序 */
export function pairedWeeklyReturns(stock: OwnSeries, bench: OwnSeries): [number, number][] {
  const own = new Map(stock.dates.map((d, i) => [d, stock.adjClose[i]]))
  const weeks: { week: number; day: string; b: number; s: number }[] = []
  bench.dates.forEach((day, i) => {
    const b = bench.adjClose[i]
    const s = own.get(day)
    if (!(b > 0) || s === undefined || !(s > 0)) return
    const week = weekOf(day)
    const row = { week, day, b, s }
    if (weeks.at(-1)?.week === week) weeks[weeks.length - 1] = row
    else weeks.push(row)
  })
  const lastBench = bench.dates.at(-1)
  if (lastBench && !isFriday(lastBench) && weeks.at(-1)?.week === weekOf(lastBench)) weeks.pop()
  const out: [number, number][] = []
  for (let i = 1; i < weeks.length; i++) {
    const a = weeks[i - 1]
    const c = weeks[i]
    if (c.week - a.week === 1) out.push([c.b / a.b - 1, c.s / a.s - 1])
  }
  return out
}

const clamp = (n: number): number => Math.min(BETA_CAP, Math.max(BETA_FLOOR, n))

export function estimateBeta(stock: OwnSeries | null, bench: OwnSeries | null, conservative = BETA_CONSERVATIVE): StockBeta {
  const pairs = stock && bench ? pairedWeeklyReturns(stock, bench).slice(-BETA_WEEKS) : []
  const weeks = pairs.length
  const fallback: StockBeta = { beta: conservative, raw: null, weeks, basis: 'default' }
  if (weeks < BETA_MIN_WEEKS) return fallback
  const mx = pairs.reduce((s, p) => s + p[0], 0) / weeks
  const my = pairs.reduce((s, p) => s + p[1], 0) / weeks
  const variance = pairs.reduce((s, p) => s + (p[0] - mx) ** 2, 0)
  if (!(variance > 0)) return fallback
  const raw = pairs.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / variance
  return weeks >= BETA_FULL_WEEKS
    ? { beta: clamp(raw), raw, weeks, basis: 'estimated' }
    : { beta: clamp(Math.max(raw, conservative)), raw, weeks, basis: 'short' }
}

/** 指数序列每期涨跌 × beta 后逐期复利，起点为 1。单期最多跌光，不会变成负数 */
export function scaleByBeta(series: readonly number[], beta: number): number[] {
  const out: number[] = []
  series.forEach((v, i) => {
    out.push(i === 0 ? 1 : out[i - 1] * Math.max(1e-6, 1 + beta * (v / series[i - 1] - 1)))
  })
  return out
}
