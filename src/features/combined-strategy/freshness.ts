import { isMarketTimestamp } from '../../utils/datasetEnvelope'
import { latestReadySession, marketDate, usCloseTime } from '../../../scripts/lib/trading-calendar.mjs'
import { lastUsSession } from '../../../scripts/lib/macro-posture/calendar.mjs'

import { beijingToday, previousMonth } from '../../../scripts/lib/combined-strategy/tier-freshness.mjs'
export { beijingToday, checkFreshness as officialFreshness, GRACE_DAYS } from '../../../scripts/lib/combined-strategy/tier-freshness.mjs'

export function monthText(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${y} 年 ${m} 月`
}

type Official = { month: string; tier: string | null } | null | undefined

function latestClosedMonth(now: Date) {
  const day = latestReadySession('us', now, usCloseTime(marketDate('us', now)))
  const month = day.slice(0, 7)
  const last = lastUsSession(month)
  return last && day >= last ? month : previousMonth(month)
}

/** 实时调用按纽约月末收盘时间认档。仅提供日期时保留按日回看的口径。 */
export function confirmedOfficialMonth(official: Official, today: string | Date, generatedAt?: string): string | null {
  if (!official?.tier) return null
  if (generatedAt !== undefined) {
    if (!isMarketTimestamp(generatedAt)) return null
    const generated = new Date(generatedAt)
    if ((today instanceof Date && generated > today) ||
        official.month > latestClosedMonth(generated)) return null
  }
  const month = (typeof today === 'string' ? today : marketDate('us', today)).slice(0, 7)
  if (official.month === previousMonth(month)) return official.month
  if (today instanceof Date) return official.month === latestClosedMonth(today) ? official.month : null
  const lastDay = lastUsSession(month)
  return official.month === month && lastDay && today >= lastDay ? month : null
}

/** 某月底定档最晚哪天能在页面上看到（北京时间）：见 GRACE_DAYS 的说明。任务早上 7 点前后跑完，上线再留几小时 */
export function tierReadyDay(month: string): { iso: string; text: string } {
  const [y, m] = month.split('-').map(Number)
  const weekday = new Date(Date.UTC(y, m, 1)).getUTCDay()
  const day = weekday === 6 ? 1 : weekday === 0 ? 3 : 2
  const iso = new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10)
  // 1 日是周六时靠北京时间下午那一轮
  return { iso, text: `${Number(iso.slice(5, 7))} 月 ${day} 日${weekday === 6 ? '晚上' : '中午'}` }
}
export const tierReadyText = (month: string): string => tierReadyDay(month).text

/**
 * 月底收盘后到结果上线之间，正在等哪个月的定档；不在等、或过了该出来的日子还没出来（那是真的出问题）返回 null。
 * 用最近已收盘的美股交易日决定等哪期，用北京日期判断是否到期。
 */
export function awaitingOfficial(official: Official, now = new Date(), generatedAt?: string): { month: string; ready: string } | null {
  const due = latestClosedMonth(now)
  if (official?.month === due && confirmedOfficialMonth(official, now, generatedAt)) return null
  const { iso, text } = tierReadyDay(due)
  return beijingToday(now) <= iso ? { month: due, ready: text } : null
}

/** 跨月夜，采集端可能已经返回正在定档的新月份；等待提示应指向这份记录。 */
export function pendingOfficialMonth(official: Official, today: string | Date, generatedAt?: string): string | null {
  if (confirmedOfficialMonth(official, today, generatedAt)) return null
  if (today instanceof Date) {
    const month = marketDate('us', today).slice(0, 7)
    return official?.month === month ? month : latestClosedMonth(today)
  }
  return official?.month === today.slice(0, 7) && !official.tier ? official.month : previousMonth(today.slice(0, 7))
}
