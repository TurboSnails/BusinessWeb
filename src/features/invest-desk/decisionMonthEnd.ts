import { MONTHLY_SHARE } from '../investment-plan/ownerPlan'
// 月底会不会换档：是否触发、降到哪一档都以综合策略的 tacticalWatch 为准，这里只负责对照正式档位、
// 判断数据能不能用，并把条件写成一句话。月中结果只作提示，不改正式档位。
import { latestReadySession } from '../../../scripts/lib/trading-calendar.mjs'
import { datasetFreshness, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { confirmedOfficialMonth } from '../combined-strategy/freshness'
import { TIER_EQUITY_SHARE, TIER_LABEL } from '../combined-strategy/labels'
import type { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { dayDiff, nyClock } from '../combined-strategy/qqqRisk'
import { tacticalWatch, waitingForMonthEndClose } from '../combined-strategy/watch'
import { TIER_ORDER_DEFENSE_LEFT } from '../macro-posture/composite/labels'
import type { CompositeFile, TierId } from '../macro-posture/composite/types'

export type LoadedStrategy = Awaited<ReturnType<typeof loadCombinedStrategyDataset>>

/** 月内标普收盘距今超过这么多自然日就不下结论（够跨过长周末） */
const MAX_CLOSE_AGE = 5

/** 均线条件的触发线：看剩余交易日的均价，不是单日收盘 */
export type TriggerLine = { close: number; threshold: number; remaining: number }

/** 涨多少（相对最新收盘）、剩余几天以内算「很可能触发」：SPY 2007 年以来约 5,000 个交易日里，
 *  之后 10 天均价比当天高出 5% 以上的约占 1.2%，6 天的约 0.7%。只用来定措辞，不参与定档。 */
const LIKELY_GAP = 0.05
const LIKELY_DAYS = 10

export type MonthEnd =
  | { status: 'unknown'; reason: string }
  /** 月初还没有首个收盘，属正常情况 */
  | { status: 'pending' }
  | { status: 'closed'; asOf: string }
  /** offset：宏观预估与均线条件一升一降正好抵消时的说明 */
  | { status: 'steady'; asOf: string; remaining: number; offset: string | null; line?: TriggerLine | null }
  | { status: 'change'; direction: 'down' | 'up'; from: TierId; to: TierId; asOf: string; remaining: number; condition: string; line?: TriggerLine | null; likely?: boolean }

const shift = (tier: TierId, by: 1 | -1): TierId => TIER_ORDER_DEFENSE_LEFT[TIER_ORDER_DEFENSE_LEFT.indexOf(tier) + by] ?? tier
const rank = (tier: TierId) => TIER_ORDER_DEFENSE_LEFT.indexOf(tier)
const points = (n: number) => Math.round(n).toLocaleString('en-US')

/** 综合策略里当前有效的正式档位；过期、缺失或不是上月底定的返回 null */
export function officialTier(strategy: LoadedStrategy | null | undefined, today: string | Date = new Date()): TierId | null {
  if (!strategy || strategy.freshness?.stale !== false || strategy.freshness.partial) return null
  const { official } = strategy.data.current
  return confirmedOfficialMonth(official, today, strategy.data.generatedAt) ? official?.tier ?? null : null
}

export function monthEndOutlook(file: CompositeFile | null | undefined, official: TierId | null, now = new Date()): MonthEnd {
  if (!file) return { status: 'unknown', reason: '宏观读数缺失' }
  if (!official) return { status: 'unknown', reason: '正式档位缺失或过期' }
  const meta = parseDatasetMeta(file)
  if (!meta.success || Date.parse(meta.data.generatedAt) > now.getTime()) return { status: 'unknown', reason: '宏观读数时间无法核对' }
  const freshness = datasetFreshness(meta.data, now)
  if (freshness.partial) return { status: 'unknown', reason: '宏观读数不完整' }
  if (freshness.stale) return { status: 'unknown', reason: '宏观读数已过期' }
  const { tactical, final, driver } = file.current
  const mtd = tactical?.mtd
  const today = nyClock(now).date
  if (!final?.tier) return { status: 'unknown', reason: '宏观预估档位缺失' }
  const month = today.slice(0, 7)
  const waiting = waitingForMonthEndClose(file, month, now)
  if (waiting) return { status: 'unknown', reason: waiting }
  const lastClosed = latestReadySession('us', now, '16:00')
  const hasFirstClose = lastClosed.slice(0, 7) === month && mtd?.lastClose.date === lastClosed
  if (!hasFirstClose && latestReadySession('us', now).slice(0, 7) < month) return { status: 'pending' }
  if (!mtd || tactical.below === null) return { status: 'unknown', reason: '本月均线读数缺失' }
  const age = dayDiff(mtd.lastClose.date, today)
  if (mtd.month !== today.slice(0, 7) || !(age >= 0 && age <= MAX_CLOSE_AGE)) return { status: 'unknown', reason: `标普的收盘价停在 ${mtd.lastClose.date}` }
  const asOf = mtd.lastClose.date
  const { remaining } = mtd
  if (!(remaining > 0)) return { status: 'closed', asOf }

  // 换档可能来自两处：宏观预估档已不同于正式档；均线条件让预估档再动一档。分开写清楚。
  const estimate = final.tier
  const watch = tacticalWatch(file)
  const below = mtd.tiers ? mtd.tiers.below : shift(estimate, -1)
  const above = mtd.tiers ? mtd.tiers.above : shift(estimate, 1)
  if (!above || !below) return { status: 'unknown', reason: '月底档位读数缺失' }
  const recovering = tactical.below && !mtd.below && (mtd.tiers ? above !== estimate : driver === 'tactical')
  const to = watch?.close ? below : recovering ? above : estimate
  const verb = (a: TierId, b: TierId) => (rank(b) < rank(a) ? '降到' : '升到') + TIER_LABEL[b]
  const macro = estimate === official ? '' : `宏观预估已从${TIER_LABEL[official]}${verb(official, estimate)}，这部分不取决于均线。`

  const gap = mtd.threshold ? mtd.threshold / mtd.lastClose.value - 1 : 0
  const line = mtd.threshold
    ? `剩余 ${remaining} 个交易日标普均价低于 ${points(mtd.threshold)} 点就会触发，最新收盘 ${points(mtd.lastClose.value)} 点`
      + (gap > 0.001 ? `，平均要再涨约 ${(gap * 100).toFixed(1)}% 才能避免。` : '。') : ''
  // 只有文字里写了触发点位时才给位置图
  const trigger = watch?.close && mtd.threshold ? { close: mtd.lastClose.value, threshold: mtd.threshold, remaining } : null
  let average = ''
  if (watch?.close) {
    average = (mtd.below ? '本月至今标普均价已低于 10 个月均线。' : '标普均价接近 10 个月均线。') + line
    if (macro) average = `均线条件若触发，${rank(estimate) < rank(official) ? '再' : '会'}降${shift(estimate, -1) === to ? '一档' : ''}到${TIER_LABEL[to]}。${average}若月底均价回到均线上方，则按宏观预估定为${TIER_LABEL[estimate]}。`
  } else if (recovering) {
    average = `${mtd.tiers ? '上月标普均价低于 10 个月均线' : '上月因跌破 10 个月均线下调了一档'}，本月至今均价已回到均线上方。剩余 ${remaining} 个交易日能守住，月底才可能恢复${macro && `到${TIER_LABEL[to]}`}。`
    if (macro) average += `若再次跌破，则为${TIER_LABEL[estimate]}。`
  } else average = `剩余 ${remaining} 个交易日内还可能变化。`

  if (to === official) return { status: 'steady', asOf, remaining, offset: macro ? `${macro}${average}两项抵消时，月底仍为${TIER_LABEL[official]}。` : null, line: trigger }
  return { status: 'change', direction: rank(to) < rank(official) ? 'down' : 'up', from: official, to, asOf, remaining, condition: macro + average, line: trigger,
    likely: !macro && !!trigger && gap >= LIKELY_GAP && remaining <= LIKELY_DAYS }
}

/** 提醒只针对按月调整的那部分策略资金；离触发线不远时只说「可能」。cap 为自设美股上限（%） */
export function monthEndHeadline({ from, to, likely, direction }: Extract<MonthEnd, { status: 'change' }>, cap = 100): string {
  const pct = (tier: TierId) => Math.round(cap * TIER_EQUITY_SHARE[tier]) + '%'
  return `按月调整的那 ${MONTHLY_SHARE}%，股票月底${likely ? '很可能' : '可能'}从 ${pct(from)} ${direction === 'down' ? '降' : '升'}到 ${pct(to)}`
}

export const MID_MONTH_NOTE = '月中观察不改变正式档位，以月底定档为准。'
export const OFFSET_TITLE = '宏观与均线方向相反，月底可能不变'
export const PENDING_TEXT = '本月还没有收盘读数，等首个收盘后再看月底是否换档。'
