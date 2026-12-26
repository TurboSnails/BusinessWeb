// 投资首页：候选池未来 7 天（含今天、按交易所当地日）有财报的家数。
// 复用候选池财报日历与 earningsSoon；空候选不请求；加载中 / 失败 / 过期返回 count:null，不报 0。
import { earningsSoon } from '../candidates/earningsSoon'
import type { CandidateItem } from '../candidates/validation'
import { useEarningsCalendar } from '../earnings/loadCalendar'
import { staleDays } from '../earnings/model'

export interface UpcomingState {
  count: number | null
  loading: boolean
}

/** 首页 hook：空候选不请求；成功时 count 为 7 日内家数（可为 0）；失败或日历过期为 null。 */
export function useUpcoming(items: CandidateItem[], ready = true): UpcomingState {
  const enabled = items.length > 0
  const { cal, loading } = useEarningsCalendar(enabled && ready)
  const now = new Date()

  if (!enabled) return { count: 0, loading: false }
  if (!ready || loading) return { count: null, loading: true }
  if (!cal || !Number.isFinite(Date.parse(cal.generatedAt)) || staleDays(cal.generatedAt, now) != null) return { count: null, loading: false }
  return { count: earningsSoon(items, cal.items, now, 7).length, loading: false }
}
