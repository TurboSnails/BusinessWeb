// 指标公式（纯函数）。口径逐项见 design 第 4.1 节：
// - SMA / EMA / MACD 原样搬自工作台 src/features/stock-lookup/chart/indicators.ts（EMA 用前 n 根 SMA 作初值、预热为 null、
//   MACD 柱 = DIF − DEA，不乘 2）。CHT-6 之前不得改动，抽取前后输出必须完全相同（core.legacy.test.ts）。
// - RSI / BOLL / KDJ 与 scripts/ths-screener-lib.mjs（技术选股）对同一数组逐值一致，含它的 1e−9 容差判断；
//   运算顺序也照抄，保证浮点结果逐位相同（core.screener.test.ts）。
// - ATR / OBV / VWAP / VOL 为新增，以口径表为准。
// 对外一律用 null 表示不足窗口（选股库用 NaN）。

import type { KBar, Series } from './types'

/** 与 scripts/ths-screener-lib.mjs 的 EPS 相同 */
export const EPS = 1e-9

export interface MacdPoint {
  dif: number | null
  dea: number | null
  hist: number | null
}

/** 简单移动平均；不足 period 的位置为 null */
export function sma(values: readonly number[], period: number): Series {
  if (period <= 0) throw new Error('period must be > 0')
  const out: Series = Array(values.length).fill(null)
  if (!values.length) return out
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

/** EMA（工作台口径）；seed 用前 period 根 SMA，前 period−1 根为 null */
export function ema(values: readonly number[], period: number): Series {
  if (period <= 0) throw new Error('period must be > 0')
  const out: Series = Array(values.length).fill(null)
  if (values.length < period) return out
  const k = 2 / (period + 1)
  let prev = 0
  for (let i = 0; i < period; i++) prev += values[i]
  prev /= period
  out[period - 1] = prev
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k)
    out[i] = prev
  }
  return out
}

/** MACD（工作台口径）：DIF = EMA(fast)−EMA(slow)，DEA = 只对非 null 的 DIF 做 EMA(signal)，柱 = DIF−DEA（不乘 2） */
export function macd(
  closes: readonly number[],
  fast = 12,
  slow = 26,
  signal = 9,
): MacdPoint[] {
  const fastE = ema(closes, fast)
  const slowE = ema(closes, slow)
  const dif: Series = closes.map((_, i) => {
    const a = fastE[i], b = slowE[i]
    return a == null || b == null ? null : a - b
  })
  // DEA 只对已有 DIF 的序列算 EMA：把 null 前段跳过，用连续 DIF 值
  const difVals: number[] = []
  const difIdx: number[] = []
  dif.forEach((v, i) => { if (v != null) { difVals.push(v); difIdx.push(i) } })
  const deaOnDif = ema(difVals, signal)
  const deaByIndex = new Map<number, number | null>()
  difIdx.forEach((idx, j) => deaByIndex.set(idx, deaOnDif[j]))

  return closes.map((_, i) => {
    const d = dif[i]
    const dea = deaByIndex.has(i) ? deaByIndex.get(i)! : null
    return {
      dif: d,
      dea,
      hist: d != null && dea != null ? d - dea : null,
    }
  })
}

/**
 * RSI（选股口径，Wilder / 同花顺 SMA(X,N,1) 平滑）：下标 1 起 up = max(d,0)、all = |d|，之后 (x + (n−1)·prev)/n；
 * RSI = up/all×100。下标 0 为 null；平滑后的 all ≤ 1e−9（完全或近似横盘）为 null。没有 n 根预热。
 */
export function rsi(closes: readonly number[], n = 14): Series {
  const out: Series = Array(closes.length).fill(null)
  let up = 0, all = 0
  for (let k = 1; k < closes.length; k++) {
    const d = closes[k] - closes[k - 1]
    up = k === 1 ? Math.max(d, 0) : (Math.max(d, 0) + (n - 1) * up) / n
    all = k === 1 ? Math.abs(d) : (Math.abs(d) + (n - 1) * all) / n
    out[k] = all > EPS ? (up / all) * 100 : null
  }
  return out
}

export interface BollSeries { mid: Series; upper: Series; lower: Series }

/** BOLL（选股口径）：中轨 = SMA(n)，上下轨 = 中轨 ± k × 样本标准差（除以 n−1）；前 n−1 根为 null */
export function boll(closes: readonly number[], n = 20, k = 2): BollSeries {
  const mid = sma(closes, n)
  const upper: Series = Array(closes.length).fill(null)
  const lower: Series = Array(closes.length).fill(null)
  for (let i = n - 1; i < closes.length; i++) {
    const m = mid[i] as number
    let ss = 0
    for (let j = i - n + 1; j <= i; j++) ss += (closes[j] - m) ** 2
    const sd = Math.sqrt(ss / (n - 1))
    upper[i] = m + k * sd
    lower[i] = m - k * sd
  }
  return { mid, upper, lower }
}

function maxOf(a: readonly number[], from: number, to: number): number {
  let m = -Infinity
  for (let i = from; i <= to; i++) if (a[i] > m) m = a[i]
  return m
}
function minOf(a: readonly number[], from: number, to: number): number {
  let m = Infinity
  for (let i = from; i <= to; i++) if (a[i] < m) m = a[i]
  return m
}

export interface KdjSeries { k: number[]; d: number[]; j: number[] }

/**
 * KDJ（选股口径，参数化）：RSV = (C − LLV(L,n)) ÷ (HHV(H,n) − LLV(L,n)) × 100，不足 n 根用已有记录；
 * HHV − LLV ≤ 1e−9 时 RSV 沿用上一值（首根沿用初值 50）；K = (RSV + (m1−1)K′)/m1，D = (K + (m2−1)D′)/m2，初值 50；
 * J = 3K − 2D（不裁剪）。第 0 根起就有值。
 */
export function kdj(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[],
  n = 9,
  m1 = 3,
  m2 = 3,
): KdjSeries {
  const len = closes.length
  const K: number[] = Array(len), D: number[] = Array(len), J: number[] = Array(len)
  let k0 = 50, d0 = 50, rsv = 50
  for (let i = 0; i < len; i++) {
    const from = Math.max(0, i - n + 1)
    const hh = maxOf(highs, from, i), ll = minOf(lows, from, i)
    if (hh - ll > EPS) rsv = ((closes[i] - ll) / (hh - ll)) * 100
    k0 = (rsv + (m1 - 1) * k0) / m1
    d0 = (k0 + (m2 - 1) * d0) / m2
    K[i] = k0; D[i] = d0; J[i] = 3 * k0 - 2 * d0
  }
  return { k: K, d: D, j: J }
}

/** ATR：TR₀ = H₀ − L₀；TRᵢ = max(H−L, |H−C′|, |L−C′|)；第 n−1 根取前 n 个 TR 的 SMA，之后 Wilder 平滑；前 n−1 根为 null */
export function atr(bars: readonly KBar[], n = 14): Series {
  const out: Series = Array(bars.length).fill(null)
  if (n <= 0 || bars.length < n) return out
  const tr = bars.map((b, i) => {
    if (i === 0) return b.h - b.l
    const pc = bars[i - 1].c
    return Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc))
  })
  let prev = 0
  for (let i = 0; i < n; i++) prev += tr[i]
  prev /= n
  out[n - 1] = prev
  for (let i = n; i < bars.length; i++) {
    prev = (tr[i] + (n - 1) * prev) / n
    out[i] = prev
  }
  return out
}

/** OBV：OBV₀ = 0；收涨 +v、收跌 −v、平盘 0；v = 0 视为当根无量 */
export function obv(bars: readonly KBar[]): number[] {
  const out: number[] = Array(bars.length)
  let acc = 0
  for (let i = 0; i < bars.length; i++) {
    if (i > 0) {
      const d = bars[i].c - bars[i - 1].c
      const v = bars[i].v > 0 ? bars[i].v : 0
      if (d > 0) acc += v
      else if (d < 0) acc -= v
    }
    out[i] = acc
  }
  return out
}

const utcDay = (t: number): string => new Date(t * 1000).toISOString().slice(0, 10)

/**
 * VWAP（只用于分钟周期）：按交易所当地日期分段重置，Σ((H+L+C)/3 × v) / Σv；
 * v = 0 的根不计入；当段第一根 v > 0 之前为 null，整段无量全为 null。
 */
export function vwap(bars: readonly KBar[], dayKey: (t: number) => string = utcDay): Series {
  const out: Series = Array(bars.length).fill(null)
  let day = ''
  let pv = 0, vv = 0
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const key = dayKey(b.t)
    if (key !== day) { day = key; pv = 0; vv = 0 }
    if (b.v > 0) {
      pv += ((b.h + b.l + b.c) / 3) * b.v
      vv += b.v
    }
    out[i] = vv > 0 ? pv / vv : null
  }
  return out
}

/** 整段数据是否都没有成交量（多数指数）：OBV / VOL / VWAP 不画并提示 */
export function hasNoVolume(bars: readonly KBar[]): boolean {
  return bars.length > 0 && bars.every(b => !(b.v > 0))
}
