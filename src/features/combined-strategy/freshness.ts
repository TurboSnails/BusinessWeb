import { lastUsSession } from '../../../scripts/lib/macro-posture/calendar.mjs'

/**
 * 月末定档是否已更新。正式定档在 UTC 日期进入本月后的第一次运行中生成：本月 1 日是周日时，
 * 要到北京时间 3 日约 6:00 才出来。所以留三天余量：北京时间本月 4 日起，若正式定档还停在更早的月份，视为过期。
 * 与 scripts/check-strategy-freshness.mjs 规则相同。
 */
export const GRACE_DAYS = 3

function previousMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** today 为调用方要核对的市场日期 YYYY-MM-DD。 */
export function officialFreshness(officialMonth: string | null | undefined, today: string): {
  stale: boolean
  expected: string
} {
  const expected = previousMonth(today.slice(0, 7))
  const day = Number(today.slice(8, 10))
  if (day <= GRACE_DAYS) return { stale: false, expected }
  return { stale: !officialMonth || officialMonth < expected, expected }
}

/** 当前北京时间的日期 YYYY-MM-DD */
export function beijingToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export function monthText(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${y} 年 ${m} 月`
}

type Official = { month: string; tier: string | null } | null | undefined

/**
 * 现在有效的正式档位是哪个月底定的，没有就返回 null。平时是上月底；定档按 UTC 日期进入新月份后就会冻结，
 * 这时纽约可能还在月末当晚，本月这份已经算数。
 */
export function confirmedOfficialMonth(official: Official, today: string): string | null {
  if (!official?.tier) return null
  const month = today.slice(0, 7)
  if (official.month === previousMonth(month)) return official.month
  const lastDay = lastUsSession(month)
  return official.month === month && lastDay && today >= lastDay ? month : null
}

/** 跨月夜，采集端可能已经返回正在定档的新月份；等待提示应指向这份记录。 */
export function pendingOfficialMonth(official: Official, today: string): string | null {
  if (confirmedOfficialMonth(official, today)) return null
  return official?.month === today.slice(0, 7) && !official.tier ? official.month : previousMonth(today.slice(0, 7))
}
