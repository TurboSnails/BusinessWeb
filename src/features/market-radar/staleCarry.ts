import type { RadarFrequency, RadarIndicator, RadarStatus } from './types'

/** 与 scripts/lib/market-radar/indicators.mjs `STALE_BY_FREQ` 同口径；仅展示 / 巡检，不改计分 */
export const STALE_BY_FREQ: Record<RadarFrequency, number> = {
  daily: 10,
  weekly: 21,
  monthly: 75,
  quarterly: 200,
  irregular: 60,
}

/** 与 DEFINITIONS 里显式 staleDays 对齐的计分项覆盖值 */
const STALE_LIMIT_BY_ID: Record<string, number> = {
  finraDebtYoy: 75,
  breadth: 100,
  epsYoy: 200,
}

export function staleLimitDays(
  id: string | null | undefined,
  frequency: string | null | undefined,
): number {
  if (id && STALE_LIMIT_BY_ID[id] != null) return STALE_LIMIT_BY_ID[id]
  if (frequency && frequency in STALE_BY_FREQ) {
    return STALE_BY_FREQ[frequency as RadarFrequency]
  }
  return 45
}

/** 综合策略 inputs 没有 id 时，按频率 + 标签推断最长沿用期 */
export function staleLimitForInput(row: {
  id?: string | null
  label?: string | null
  frequency?: string | null
}): number {
  if (row.id) return staleLimitDays(row.id, row.frequency)
  const label = row.label ?? ''
  if (/宽度/.test(label)) return 100
  if (/盈利同比|每股盈利/.test(label)) return 200
  return staleLimitDays(null, row.frequency)
}

/**
 * 计分项超过最长沿用期时的页面短文案（L-118：计分仍沿用旧值）。
 * N = 读数年龄，X = staleDays 上限。
 */
export function staleCarryText(opts: {
  inScore: boolean
  status: RadarStatus | string | null | undefined
  ageDays: number | null | undefined
  id?: string | null
  label?: string | null
  frequency?: string | null
  staleLimitDays?: number | null
}): string | null {
  if (!opts.inScore || opts.status !== 'stale') return null
  const age = opts.ageDays
  if (age == null || !Number.isFinite(age)) return null
  const limit = opts.staleLimitDays ?? staleLimitForInput(opts)
  return `已过期仍沿用 ${age} 天（最长沿用 ${limit} 天）`
}

/** 指标行 / 总览用的状态标记：计分超期用沿用文案，其余沿用原 statusLabel */
export function indicatorStatusMark(
  item: Pick<RadarIndicator, 'inScore' | 'status' | 'ageDays' | 'id' | 'frequency'> & {
    staleLimitDays?: number | null
  },
  fallback: (status: RadarStatus, ageDays: number | null) => string | null,
): string | null {
  return staleCarryText(item) ?? fallback(item.status, item.ageDays)
}
