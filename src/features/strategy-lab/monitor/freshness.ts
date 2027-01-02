// 监控页的「更新是否滞后」判断：复用数据新鲜度巡检（scripts/data-freshness-check.mjs）的阈值与交易日口径。
// 巡检只有「正常 / 过期」两档；这里把过期再分成「滞后」（超过阈值）与「中断」（超过两倍阈值或读不到），
// 好让读者分清「排程晚了一点」和「任务可能停了」。阈值数值由测试逐项核对与巡检一致。
import {
  daysBetween, latestReadySession, marketDate, tradingDaysBetween, type Market,
} from '../../../../scripts/lib/trading-calendar.mjs'

export type Threshold = { unit: 'trading' | 'days'; max: number }

/** 与巡检 THRESHOLDS 同名同值：日频行情超过 3 个交易日、月末观测超过 45 个自然日算过期 */
export const FRESHNESS: { dailyQuote: Threshold; monthly: Threshold } = {
  dailyQuote: { unit: 'trading', max: 3 },
  monthly: { unit: 'days', max: 45 },
}

export type MonitorStatus = 'ok' | 'lagging' | 'broken' | 'pending' | 'none'

export const STATUS_TEXT: Record<MonitorStatus, string> = {
  ok: '正常更新',
  lagging: '滞后',
  broken: '中断',
  pending: '未开始',
  none: '未建立',
}

export type LagJudgement = { lag: number | null; expected: string; stale: boolean; error?: string }

function isoDate(s: string | undefined): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const date = new Date(`${s}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s
}

const isoMonth = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s)
export const todayOf = (now: Date): string => now.toISOString().slice(0, 10)

/** 滞后天数沿用巡检口径。前推观测日不得晚于市场当地今天（交易日）或 UTC 今天（自然日）。 */
export function judgeLag(observed: string, threshold: Threshold, now: Date, market: Market = 'us'): LagJudgement {
  const expected = threshold.unit === 'trading' ? latestReadySession(market, now) : todayOf(now)
  if (!isoDate(observed)) return { lag: null, expected, stale: true, error: '没有读到有效日期' }
  if (threshold.unit === 'trading') {
    if (observed > marketDate(market, now)) return { lag: null, expected, stale: true, error: '日期晚于市场当地今天' }
    const lag = tradingDaysBetween(market, observed, expected)
    return { lag, expected, stale: lag > threshold.max }
  }
  if (observed > expected) return { lag: null, expected, stale: true, error: '日期在未来' }
  const lag = daysBetween(observed, expected)
  return { lag, expected, stale: lag > threshold.max }
}

export type StatusResult = { status: MonitorStatus; lag: number | null; detail: string }

const unitText = (t: Threshold): string => (t.unit === 'trading' ? '个交易日' : '天')

/**
 * 单个读数的状态。
 * - 没有读数：在 notBefore（第一笔记录应到的日期）之前算「未开始」，之后算「中断」；
 * - 滞后不超过阈值：正常；超过阈值、不超过两倍：滞后；超过两倍或日期异常：中断。
 */
export function readingStatus({ observed, threshold, now, market = 'us', notBefore }: {
  observed: string | null
  threshold: Threshold
  now: Date
  market?: Market
  notBefore?: string
}): StatusResult {
  if (observed === null) {
    const today = threshold.unit === 'trading' ? marketDate(market, now) : todayOf(now)
    if (isoDate(notBefore) && today <= notBefore) return { status: 'pending', lag: null, detail: `第一笔记录应在 ${notBefore} 前后出现` }
    return { status: 'broken', lag: null, detail: '没有读到有效日期' }
  }
  const j = judgeLag(observed, threshold, now, market)
  if (j.error) return { status: 'broken', lag: null, detail: j.error }
  const lag = j.lag ?? 0
  const base = `最新读数 ${observed}，落后 ${lag} ${unitText(threshold)}（超过 ${threshold.max} ${unitText(threshold)}算滞后）`
  if (lag <= threshold.max) return { status: 'ok', lag, detail: base }
  if (lag <= threshold.max * 2) return { status: 'lagging', lag, detail: base }
  return { status: 'broken', lag, detail: `${base}，已超过两倍` }
}

export const monthEnd = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

export const monthAfter = (ym: string, n: number): string => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/** 两个年月之间相差的月数（b − a） */
export const monthsBetween = (a: string, b: string): number => {
  const [ya, ma] = a.split('-').map(Number)
  const [yb, mb] = b.split('-').map(Number)
  return (yb - ya) * 12 + (mb - ma)
}

/**
 * 按月冻结的记录：把「最近冻结月的月末」当作月末观测，按巡检的月度口径（默认 45 天）判断；
 * 与生产脚本一致，只接受已结束的 UTC 月份。还没有冻结行时，宽限从起始月的上一个月末算起。
 * graceDays 可按记录自己写定的冻结等待期放宽（例如「超过 3 个月仍缺则带缺项冻结」）。
 */
export function frozenStatus({ lastFrozen, since, until, now, graceDays = FRESHNESS.monthly.max }: {
  lastFrozen: string | null
  since: string
  /** 记录期最后一个月；冻结到这个月就不再期待新行 */
  until?: string
  now: Date
  graceDays?: number
}): StatusResult {
  if (!isoMonth(since) || (until !== undefined && (!isoMonth(until) || until < since))) {
    return { status: 'broken', lag: null, detail: '冻结起止月份无效' }
  }
  const today = todayOf(now)
  const currentMonth = today.slice(0, 7)
  if (lastFrozen !== null) {
    if (!isoMonth(lastFrozen) || lastFrozen < since || (until && lastFrozen > until)) {
      return { status: 'broken', lag: null, detail: '最近冻结月无效或超出记录期' }
    }
    if (lastFrozen >= currentMonth) return { status: 'broken', lag: null, detail: `冻结月 ${lastFrozen} 尚未结束` }
    if (lastFrozen === until) return { status: 'ok', lag: null, detail: `记录期已满（最后一个月 ${until}）` }
  }
  if (lastFrozen === null && since >= currentMonth) {
    return { status: 'pending', lag: null, detail: `第一个冻结月是 ${since}，月末后才会写入` }
  }
  const anchor = monthEnd(lastFrozen ?? monthAfter(since, -1))
  const lag = daysBetween(anchor, today)
  const detail = lastFrozen
    ? `最近冻结 ${lastFrozen}；下一行 ${monthAfter(lastFrozen, 1)} 在该月结束后写入（距上一冻结月末超过 ${graceDays} 天仍未写算滞后）`
    : `${since} 是第一个冻结月，尚未写入（月末后 ${graceDays} 天内应写入）`
  if (lag <= graceDays) return { status: 'ok', lag, detail }
  if (lag <= graceDays * 2) return { status: 'lagging', lag, detail }
  return { status: 'broken', lag, detail }
}

const SEVERITY: Record<MonitorStatus, number> = { none: -1, pending: 0, ok: 1, lagging: 2, broken: 3 }

/** 多个检查合在一起取最差；全部「未开始」才算未开始 */
export function worstStatus(list: MonitorStatus[]): MonitorStatus {
  if (!list.length) return 'none'
  return list.reduce((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a))
}
