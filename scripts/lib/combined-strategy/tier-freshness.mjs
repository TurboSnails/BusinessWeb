// 月末定档的三天宽限按北京时间计算，页面、工作流和每日巡检共用。
export const GRACE_DAYS = 3

export function previousMonth(ym) {
  const [y, m] = ym.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

export function beijingToday(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export function checkFreshness(officialMonth, today) {
  const expected = previousMonth(today.slice(0, 7))
  const day = Number(today.slice(8, 10))
  if (day <= GRACE_DAYS) return { stale: false, expected }
  return { stale: !officialMonth || officialMonth < expected, expected }
}

export function checkPublishedTier(official, today) {
  return checkFreshness(official?.tier ? official.month : null, today)
}
