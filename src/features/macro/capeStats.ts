// CAPE 与此后 10 年实际总回报的历史描述（Campbell & Shiller 1998）。只描述历史，不是预测：
// 窗口逐月重叠，相邻月份几乎是同一段经历，所以除了月份数，还要数这些月份分属几段独立的时期。

export type CapePoint = [string, number, number | null]

/** 估值档：左闭右开 */
export const CAPE_BUCKETS: [number, number][] = [[0, 10], [10, 15], [15, 20], [20, 25], [25, 30], [30, Infinity]]

export interface BucketStat {
  lo: number
  hi: number
  /** 有此后 10 年回报的月份数 */
  n: number
  median: number | null
  min: number | null
  max: number | null
  /** 这些月份分成几段（相隔超过 24 个月算新的一段） */
  episodes: { from: string; to: string }[]
}

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1

export function bucketStat(points: CapePoint[], lo: number, hi: number): BucketStat {
  const inside = points.filter(p => p[2] !== null && p[1] >= lo && p[1] < hi)
  const v = inside.map(p => p[2]!).sort((a, b) => a - b)
  const episodes: BucketStat['episodes'] = []
  for (const p of inside) {
    const last = episodes[episodes.length - 1]
    if (last && monthIndex(p[0]) - monthIndex(last.to) <= 24) last.to = p[0]
    else episodes.push({ from: p[0], to: p[0] })
  }
  const median = v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null
  return { lo, hi, n: v.length, median, min: v[0] ?? null, max: v[v.length - 1] ?? null, episodes }
}

export function bucketOf(cape: number): [number, number] {
  return CAPE_BUCKETS.find(([lo, hi]) => cape >= lo && cape < hi) ?? CAPE_BUCKETS[CAPE_BUCKETS.length - 1]
}

/** 最新 CAPE 在全部月份里的分位（0–100，含相等） */
export function capePercentile(points: CapePoint[]): number {
  const cur = points[points.length - 1][1]
  return (points.filter(p => p[1] <= cur).length / points.length) * 100
}
