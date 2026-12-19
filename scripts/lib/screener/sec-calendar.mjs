// SEC 营业日（EDGAR 每日索引只在营业日生成）：周一至周五，扣联邦假日（周六的假日在周五补休、周日的在周一补休）
// 与临时闭馆日。与 NYSE 交易日不同：哥伦布日、退伍军人节 SEC 闭馆而交易所开市，耶稣受难日相反。
// 临时闭馆（国丧日等）事先无法推算：写进 EXTRA_CLOSURES；漏写时由 edgar-state 用季度目录核对（见 isClosedByListing）。

const DAY = 864e5
export const EXTRA_CLOSURES = Object.freeze([
  '2018-12-05', // 老布什国丧日
  '2025-01-09', // 卡特国丧日
])

const iso = t => new Date(t).toISOString().slice(0, 10)
const utc = (y, m, d) => Date.UTC(y, m - 1, d)
const nthWeekday = (y, m, weekday, n) => {
  const first = new Date(utc(y, m, 1)).getUTCDay()
  return utc(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7)
}
const lastWeekday = (y, m, weekday) => {
  const lastDay = new Date(utc(y, m + 1, 0))
  return lastDay.getTime() - ((lastDay.getUTCDay() - weekday + 7) % 7) * DAY
}
const observed = t => {
  const wd = new Date(t).getUTCDay()
  return wd === 6 ? t - DAY : wd === 0 ? t + DAY : t
}

const cache = new Map()
export function federalHolidays(year) {
  if (cache.has(year)) return cache.get(year)
  const days = [
    observed(utc(year, 1, 1)), nthWeekday(year, 1, 1, 3), nthWeekday(year, 2, 1, 3), lastWeekday(year, 5, 1),
    ...(year >= 2021 ? [observed(utc(year, 6, 19))] : []), observed(utc(year, 7, 4)), nthWeekday(year, 9, 1, 1),
    nthWeekday(year, 10, 1, 2), observed(utc(year, 11, 11)), nthWeekday(year, 11, 4, 4), observed(utc(year, 12, 25)),
    // 次年元旦落在周六时，在本年 12-31 补休
    observed(utc(year + 1, 1, 1)),
  ].map(iso).filter(d => d.startsWith(String(year)))
  const set = new Set(days)
  cache.set(year, set)
  return set
}

export function isSecBusinessDay(day) {
  const t = Date.parse(`${day}T00:00:00Z`)
  const wd = new Date(t).getUTCDay()
  if (wd === 0 || wd === 6) return false
  if (EXTRA_CLOSURES.includes(day)) return false
  return !federalHolidays(Number(day.slice(0, 4))).has(day)
}

export const addDays = (day, n) => iso(Date.parse(`${day}T00:00:00Z`) + n * DAY)

/** 第 n 个营业日（n > 0 向后，n < 0 向前；不含 day 本身） */
export function shiftBusinessDays(day, n) {
  let d = day
  const step = n > 0 ? 1 : -1
  for (let left = Math.abs(n); left > 0;) { d = addDays(d, step); if (isSecBusinessDay(d)) left-- }
  return d
}

/** from（含）到 to（含）之间的营业日 */
export function businessDaysBetween(from, to) {
  const out = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (isSecBusinessDay(d)) out.push(d)
  return out
}

/** 纽约时间相对 UTC 的小时偏移（美国夏令时：三月第二个周日 2:00 至十一月第一个周日 2:00） */
export function newYorkOffsetHours(day) {
  const y = Number(day.slice(0, 4))
  const start = iso(nthWeekday(y, 3, 0, 2)), end = iso(nthWeekday(y, 11, 0, 1))
  return day >= start && day < end ? -4 : -5
}

/** 营业日 D 的索引最早算「已落地」的时刻：D 次日纽约时间 4:00（UTC 毫秒） */
export function landingTime(day) {
  const next = addDays(day, 1)
  return Date.parse(`${next}T00:00:00Z`) + (4 - newYorkOffsetHours(next)) * 3600e3
}

/** 截至 nowMs 时间上可能已落地的最近营业日 */
export function latestLandableDay(nowMs) {
  let d = iso(nowMs)
  for (let i = 0; i < 15; i++, d = addDays(d, -1)) if (isSecBusinessDay(d) && landingTime(d) < nowMs) return d
  throw new Error('15 天内找不到营业日')
}
