const DAY = 86_400_000
const utc = (year, month, day) => new Date(Date.UTC(year, month, day))
const iso = date => date.toISOString().slice(0, 10)

function nthWeekday(year, month, weekday, occurrence) {
  const first = utc(year, month, 1)
  const offset = (weekday - first.getUTCDay() + 7) % 7
  return utc(year, month, 1 + offset + (occurrence - 1) * 7)
}

function observed(year, month, day) {
  const value = utc(year, month, day)
  if (value.getUTCDay() === 6) return new Date(+value - DAY)
  if (value.getUTCDay() === 0) return new Date(+value + DAY)
  return value
}

export function usFederalHolidays(year) {
  const mayEnd = utc(year, 5, 0)
  const memorialDay = new Date(+mayEnd - ((mayEnd.getUTCDay() + 6) % 7) * DAY)
  const holidays = [
    observed(year, 0, 1),
    observed(year + 1, 0, 1), // Next New Year's Day can be observed on Dec 31.
    nthWeekday(year, 0, 1, 3),
    nthWeekday(year, 1, 1, 3),
    memorialDay,
    observed(year, 6, 4),
    nthWeekday(year, 8, 1, 1),
    nthWeekday(year, 9, 1, 2),
    observed(year, 10, 11),
    nthWeekday(year, 10, 4, 4),
    observed(year, 11, 25),
  ]
  if (year >= 2021) holidays.push(observed(year, 5, 19))
  return new Set(holidays.filter(date => date.getUTCFullYear() === year).map(iso))
}

export function nextPeriodEnd(period) {
  const date = new Date(period)
  return iso(utc(date.getUTCFullYear(), date.getUTCMonth() + 4, 0))
}

export function filingDeadline(period) {
  let date = new Date(Date.parse(period) + 45 * DAY)
  const holidays = usFederalHolidays(date.getUTCFullYear())
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6 || holidays.has(iso(date))) {
    date = new Date(+date + DAY)
  }
  return iso(date)
}

export function isScheduledRefreshDate(date) {
  const month = date.getUTCMonth()
  if (![1, 4, 7, 10].includes(month)) return false
  const period = iso(utc(date.getUTCFullYear(), month - 1, 0))
  const deadline = Date.parse(filingDeadline(period))
  return [2, 7].some(days => iso(new Date(deadline + days * DAY)) === iso(date))
}
