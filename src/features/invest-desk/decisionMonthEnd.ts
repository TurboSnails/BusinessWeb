// 月底会不会换档：是否触发、降到哪一档都以综合策略的 tacticalWatch 为准，这里只负责对照正式档位、
// 判断数据能不能用，并把条件写成一句话。月中结果只作提示，不改正式档位。
import { datasetFreshness, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { beijingToday, officialFreshness } from '../combined-strategy/freshness'
import { TIER_EQUITY_SHARE, TIER_LABEL } from '../combined-strategy/labels'
import type { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { dayDiff, nyClock } from '../combined-strategy/qqqRisk'
import { tacticalWatch } from '../combined-strategy/watch'
import { TIER_ORDER_DEFENSE_LEFT } from '../macro-posture/composite/labels'
import type { CompositeFile, TierId } from '../macro-posture/composite/types'

export type LoadedStrategy = Awaited<ReturnType<typeof loadCombinedStrategyDataset>>

/** 月内标普收盘距今超过这么多自然日就不下结论（够跨过长周末） */
const MAX_CLOSE_AGE = 5

export type MonthEnd =
  | { status: 'unknown'; reason: string }
  | { status: 'closed'; asOf: string }
  | { status: 'steady'; asOf: string; remaining: number; note: string | null }
  | { status: 'change'; direction: 'down' | 'up'; from: TierId; to: TierId; asOf: string; remaining: number; condition: string }

const shift = (tier: TierId, by: 1 | -1): TierId => TIER_ORDER_DEFENSE_LEFT[TIER_ORDER_DEFENSE_LEFT.indexOf(tier) + by] ?? tier
const points = (n: number) => Math.round(n).toLocaleString('en-US')

/** 综合策略里当前有效的正式档位；过期、缺失或不是上月底定的返回 null */
export function officialTier(strategy: LoadedStrategy | null | undefined, today = beijingToday()): TierId | null {
  if (!strategy || strategy.freshness?.stale !== false || strategy.freshness.partial) return null
  const { official } = strategy.data.current
  return official?.tier && official.month === officialFreshness(official.month, today).expected ? official.tier : null
}

export function monthEndOutlook(file: CompositeFile | null | undefined, official: TierId | null, now = new Date()): MonthEnd {
  if (!file) return { status: 'unknown', reason: '宏观读数缺失' }
  if (!official) return { status: 'unknown', reason: '正式档位缺失或过期' }
  const meta = parseDatasetMeta(file)
  if (!meta.success || datasetFreshness(meta.data, now).stale) return { status: 'unknown', reason: '宏观读数已过期' }
  const { tactical, final, driver } = file.current
  const mtd = tactical?.mtd
  const today = nyClock(now).date
  if (!mtd || !final?.tier || tactical.below === null) return { status: 'unknown', reason: '本月均线读数缺失' }
  const age = dayDiff(mtd.lastClose.date, today)
  if (mtd.month !== today.slice(0, 7) || !(age >= 0 && age <= MAX_CLOSE_AGE)) return { status: 'unknown', reason: '本月均线读数已过期' }
  const asOf = mtd.lastClose.date
  const { remaining } = mtd
  if (!(remaining > 0)) return { status: 'closed', asOf }

  const watch = tacticalWatch(file)
  const recovering = driver === 'tactical' && tactical.below && !mtd.below
  const to = watch?.close ? shift(final.tier, -1) : recovering ? shift(final.tier, 1) : final.tier
  if (to === official) return { status: 'steady', asOf, remaining, note: watch?.text ?? null }

  const line = mtd.threshold
    ? `剩余 ${remaining} 个交易日标普均价低于 ${points(mtd.threshold)} 点就会触发，最新收盘 ${points(mtd.lastClose.value)} 点。` : ''
  const condition = watch?.close ? (mtd.below ? '本月至今标普均价已低于 10 个月均线。' : '标普均价接近 10 个月均线。') + line
    : recovering ? `上月因跌破 10 个月均线下调了一档，本月至今均价已回到均线上方。剩余 ${remaining} 个交易日能守住，月底才可能恢复。`
      : `按目前读数预估为${TIER_LABEL[to]}档，剩余 ${remaining} 个交易日内还可能变化。`
  const rank = (tier: TierId) => TIER_ORDER_DEFENSE_LEFT.indexOf(tier)
  return { status: 'change', direction: rank(to) < rank(official) ? 'down' : 'up', from: official, to, asOf, remaining, condition }
}

/** 「月底可能从 85% 调到 70%」；cap 为自设美股上限（%） */
export function monthEndHeadline({ from, to }: Extract<MonthEnd, { status: 'change' }>, cap = 100): string {
  const pct = (tier: TierId) => Math.round(cap * TIER_EQUITY_SHARE[tier]) + '%'
  return `月底可能从 ${pct(from)} 调到 ${pct(to)}`
}

export const MID_MONTH_NOTE = '月中观察不改变正式档位，以月底定档为准。'
