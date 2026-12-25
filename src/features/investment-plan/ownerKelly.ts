import { kellyFraction } from './positionSizing'

type Series = { dates: string[]; adjClose: number[] }
export type WeeklySample = { wins: number; losses: number; gain: number; loss: number }

// 以周一为起点，每周仅取末个交易日。合成仓位必须使用相同的起止交易日。
function weekEnds(series: Series, cutoff: string) {
  const ends = new Map<number, { date: string; price: number }>()
  series.dates.forEach((date, i) => {
    if (date > cutoff) return
    const week = Math.floor((Date.parse(date) / 86400000 + 3) / 7)
    const price = series.adjClose[i]
    if (!Number.isFinite(price) || price <= 0) throw new Error('复权价缺失')
    ends.set(week, { date, price })
  })
  return ends
}

export function weeklyStats(first: Series, cutoff: string, second?: { series: Series; weight: number }): WeeklySample {
  const a = weekEnds(first, cutoff)
  const b = second && weekEnds(second.series, cutoff)
  let wins = 0, losses = 0, gain = 0, loss = 0
  const weeks = [...a.keys()].slice(-156)
  for (const week of weeks) {
    const from = a.get(week - 1), to = a.get(week)!
    if (!from) continue
    let r = to.price / from.price - 1
    if (second && b) {
      const start = b.get(week - 1), end = b.get(week)
      if (start?.date !== from.date || end?.date !== to.date) throw new Error('合成仓位周线未对齐')
      r = r * (1 - second.weight) + (end.price / start.price - 1) * second.weight
    }
    if (r > 0) { wins++; gain += r }
    if (r < 0) { losses++; loss -= r }
  }
  if (!wins || !losses) throw new Error('无法同时估计平均盈利和平均亏损')
  return { wins, losses, gain: gain / wins, loss: loss / losses }
}

export type OwnerTier = 1 | 2 | 3 | 4 | 5
export const TIER_TARGET_PCT: Readonly<Record<OwnerTier, number>> = { 1: 15, 2: 10, 3: 7, 4: 4, 5: 3 }
export const SEAT_CAP_PCT = TIER_TARGET_PCT[1]
const CAP_TOLERANCE = 0.05
export const exceedsSeatCap = (actual: number) => actual > SEAT_CAP_PCT + CAP_TOLERANCE
export const SEAT_CAP_NOTE = `目标上限是 ${SEAT_CAP_PCT}%，高出的部分超过 ${CAP_TOLERANCE} 个百分点才提醒。`
type Input = WeeklySample & { manualTier?: number }

// 保留原有分档区间。半凯利只决定档位，预算由整仓的档位统一确定。
function resolveTier(halfKelly: number, manualTier?: number): OwnerTier | null {
  if (manualTier != null) {
    if (!Number.isInteger(manualTier) || !(manualTier in TIER_TARGET_PCT)) throw new Error('无效的指定档位')
    return manualTier as OwnerTier
  }
  if (halfKelly <= 0) return null
  const pct = halfKelly * 100 + 1e-8
  return pct >= 12 ? 1 : pct >= 8 ? 2 : pct >= 5 ? 3 : pct >= 4 ? 4 : 5
}

export function allocateTargets(inputs: readonly Input[]) {
  const result = inputs.map(s => {
    const p = s.wins / (s.wins + s.losses)
    const odds = s.gain / s.loss
    const k = kellyFraction(p, odds)
    if (k === null || !s.wins || !s.losses) throw new Error('无效的凯利样本')
    const halfKelly = k / 2
    const tier = resolveTier(halfKelly, s.manualTier)
    return { p, odds, halfKelly, tier, target: tier == null ? 0 : TIER_TARGET_PCT[tier] }
  })
  if (result.reduce((sum, r) => sum + r.target, 0) > 100) throw new Error('组合超出可用本金')
  return result
}
