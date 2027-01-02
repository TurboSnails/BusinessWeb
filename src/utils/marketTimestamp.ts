const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

// 信号与结算账本须能定位到真实的收盘时刻。Date.parse 会把 2 月 30 日自动顺延。
const zonedTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/
export function isMarketTimestamp(value: unknown): value is string {
  return typeof value === 'string' && zonedTime.test(value) && isCalendarDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value))
}
