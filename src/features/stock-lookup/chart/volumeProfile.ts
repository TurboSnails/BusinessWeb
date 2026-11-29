/**
 * 价位成交量（volume profile）——纯函数，不依赖图表库。
 *
 * 估算方法（不是逐笔 / 分价成交数据）：
 * - 只用当前可见区间已加载的 OHLCV K 线，不另取数据。
 * - 可见区间最低价到最高价等分成 N 档。
 * - 每根 K 线的成交量假设在它的「最低价 → 最高价」之间均匀成交，
 *   按该区间与每档重叠的价格长度比例分配；最高 = 最低（一字线）时整根量进落点那一档。
 * - 收 ≥ 开 记为上涨量，收 < 开 记为下跌量（整根归属，不再细分）。
 * - POC（成交最多价位）= 成交量最大的一档；并列时取价格较低的一档。
 * - 70% 价值区：从 POC 档出发，每次把上下相邻两档中成交更大的一档并入，
 *   直到区内成交 ≥ 总成交的 70%；两侧相等时先并入下方。
 */

export interface ProfileBar {
  o: number
  h: number
  l: number
  c: number
  v: number
}

export interface VolumeBin {
  /** 档位下沿（含） */
  low: number
  /** 档位上沿（不含，最高档含） */
  high: number
  mid: number
  upVolume: number
  downVolume: number
  total: number
}

export interface VolumeProfileResult {
  bins: VolumeBin[]
  /** 成交最多价位（档中点） */
  poc: number | null
  pocIndex: number | null
  /** 70% 价值区下沿 / 上沿（价格） */
  valueAreaLow: number | null
  valueAreaHigh: number | null
  /** 价值区覆盖的档位下标（含两端） */
  valueAreaLowIndex: number | null
  valueAreaHighIndex: number | null
  /** 价值区内成交量 */
  valueAreaVolume: number
  /** 实际分配到各档的总成交量 */
  totalVolume: number
  note: string
}

export const VOLUME_PROFILE_NOTE = '估算：按每根 K 线最高到最低均匀分配成交量'
export const VALUE_AREA_RATIO = 0.7
export const DEFAULT_BIN_COUNT = 40

/** 按主图高度估算档数：约每 8px 一档，夹在 [16, 60]；拿不到高度时 40 档 */
export function binCountForHeight(heightPx: number): number {
  if (!(heightPx > 0)) return DEFAULT_BIN_COUNT
  return Math.max(16, Math.min(60, Math.round(heightPx / 8)))
}

function emptyResult(): VolumeProfileResult {
  return {
    bins: [],
    poc: null,
    pocIndex: null,
    valueAreaLow: null,
    valueAreaHigh: null,
    valueAreaLowIndex: null,
    valueAreaHighIndex: null,
    valueAreaVolume: 0,
    totalVolume: 0,
    note: VOLUME_PROFILE_NOTE,
  }
}

function usable(b: ProfileBar): boolean {
  return Number.isFinite(b.h) && Number.isFinite(b.l) && b.h >= b.l
    && Number.isFinite(b.v) && b.v > 0
}

/**
 * 从 POC 向两侧扩展价值区。返回 [lowIndex, highIndex, volume]。
 * 导出供单测直接验证扩展规则。
 */
export function expandValueArea(
  totals: readonly number[],
  pocIndex: number,
  ratio = VALUE_AREA_RATIO,
): [number, number, number] {
  const sum = totals.reduce((s, x) => s + x, 0)
  const target = sum * ratio
  let lo = pocIndex
  let hi = pocIndex
  let acc = totals[pocIndex] ?? 0
  while (acc < target - 1e-9 * Math.max(1, sum) && (lo > 0 || hi < totals.length - 1)) {
    const below = lo > 0 ? totals[lo - 1] : -Infinity
    const above = hi < totals.length - 1 ? totals[hi + 1] : -Infinity
    if (below >= above) {
      lo -= 1
      acc += totals[lo]
    } else {
      hi += 1
      acc += totals[hi]
    }
  }
  return [lo, hi, acc]
}

/**
 * 把可见区间 K 线的成交量按价格分档（见文件头的估算说明）。
 * binCount 会被取整并至少为 1。
 */
export function computeVolumeProfile(
  bars: readonly ProfileBar[],
  binCount: number = DEFAULT_BIN_COUNT,
): VolumeProfileResult {
  if (!bars.length || !(binCount >= 1)) return emptyResult()

  let minP = Infinity
  let maxP = -Infinity
  for (const b of bars) {
    if (!(Number.isFinite(b.h) && Number.isFinite(b.l) && b.h >= b.l)) continue
    if (b.l < minP) minP = b.l
    if (b.h > maxP) maxP = b.h
  }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return emptyResult()

  const n = maxP === minP ? 1 : Math.max(1, Math.floor(binCount))
  const step = n === 1 ? Math.max(maxP - minP, 0) : (maxP - minP) / n
  const bins: VolumeBin[] = Array.from({ length: n }, (_, i) => {
    const low = minP + i * step
    const high = i === n - 1 ? maxP : minP + (i + 1) * step
    return { low, high, mid: (low + high) / 2, upVolume: 0, downVolume: 0, total: 0 }
  })

  const indexOf = (price: number): number =>
    step > 0 ? Math.min(n - 1, Math.max(0, Math.floor((price - minP) / step))) : 0

  const add = (i: number, vol: number, up: boolean) => {
    const bin = bins[i]
    if (up) bin.upVolume += vol
    else bin.downVolume += vol
    bin.total += vol
  }

  let totalVolume = 0
  for (const b of bars) {
    if (!usable(b)) continue
    const up = b.c >= b.o
    totalVolume += b.v
    const span = b.h - b.l
    if (!(span > 0) || n === 1) {
      add(indexOf(b.l), b.v, up)
      continue
    }
    const first = indexOf(b.l)
    const last = indexOf(b.h)
    for (let i = first; i <= last; i++) {
      const overlap = Math.min(b.h, bins[i].high) - Math.max(b.l, bins[i].low)
      if (overlap > 0) add(i, b.v * (overlap / span), up)
    }
  }

  if (!(totalVolume > 0)) return { ...emptyResult(), bins }

  let pocIndex = 0
  for (let i = 1; i < n; i++) {
    if (bins[i].total > bins[pocIndex].total) pocIndex = i
  }
  const [lo, hi, vaVol] = expandValueArea(bins.map(b => b.total), pocIndex)

  return {
    bins,
    poc: bins[pocIndex].mid,
    pocIndex,
    valueAreaLow: bins[lo].low,
    valueAreaHigh: bins[hi].high,
    valueAreaLowIndex: lo,
    valueAreaHighIndex: hi,
    valueAreaVolume: vaVol,
    totalVolume,
    note: VOLUME_PROFILE_NOTE,
  }
}
